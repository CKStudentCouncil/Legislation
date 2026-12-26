// An issue is a record of its month, but it must not go on showing a 公文 that has since been withdrawn. So a write to a document is followed
// into the issue of its month: withdrawn or deleted, it leaves; corrected, or filed under a new ID, it is brought up to date. What is first
// published after the issue was collected is not added.
import { isPublicDocument } from '../access';
import { db } from '../firebase';
import type { WriteEvent } from '../write-event';
import { byDate, documentEntry, toMillis } from './assemble';
import { issues } from './store';
import { periodOf } from '../../../src/ts/gazette';
import type { GazetteIssue } from '../../../src/ts/gazette';

type Data = Record<string, unknown> | undefined;

// The entry an issue would list for this version of the document, or null when it would list none.
function listed(id: string, data: Data) {
  return isPublicDocument(data) && toMillis(data!.publishedAt) !== null ? documentEntry(id, data!) : null;
}

export async function syncGazette(event: WriteEvent) {
  const before = event.data?.before;
  const after = event.data?.after;
  const id = after?.ref.id ?? before?.ref.id;
  if (!id) return;
  const was = listed(id, before?.data());
  const is = listed(id, after?.data());
  // Every save of a draft, and every write that changes nothing an issue shows, ends here without a read.
  if (JSON.stringify(was) === JSON.stringify(is)) return;

  const months = new Set([was, is].flatMap((entry) => (entry ? [periodOf(entry.date)] : [])));
  for (const month of months) {
    const ref = issues().doc(month);
    await db.runTransaction(async (tx) => {
      const issue = (await tx.get(ref)).data() as GazetteIssue | undefined;
      if (!issue) return;
      const documents = issue.documents.filter((entry) => entry.id !== id);
      if (is && periodOf(is.date) === month && is.date <= issue.assembledAt) documents.push(is);
      documents.sort(byDate);
      if (JSON.stringify(documents) !== JSON.stringify(issue.documents)) tx.update(ref, { documents });
    });
  }
}
