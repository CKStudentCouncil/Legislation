// A change of 公文字號 is a new document: the manage page copies the old one under the new ID and deletes it, and the old one's history stays under
// the old ID. This reads a document's history together with that of the IDs it had before.
import { Timestamp } from 'firebase-admin/firestore';
import type { DocumentData, DocumentSnapshot, Query, Transaction } from 'firebase-admin/firestore';
import { isLegacySteward } from './access';
import { auth, db } from './firebase';
import { canNameDocument } from '../../src/ts/shared-utils';

export interface TrailEntry {
  /** What names the entry in a listing: its own ID, or `{oldId}/{ID}` for one recorded under an earlier ID. */
  id: string;
  data: DocumentData;
  /** On the creation that a change of ID made: the ID before it, when the versions under that ID follow. */
  renamedFrom: string | null;
}

// The entries that one document recorded under one ID, newest first.
interface Stretch {
  docId: string;
  prefix: string;
  query: Query;
  /** For an earlier ID, what the renamed document left there. Undefined for the document as it is now. */
  left?: {
    /** The renamed document's createdAt, which the copy took with it. */
    createdAt: number;
    /** When the change of ID was saved, and when the creation it made was recorded. */
    savedAt: number;
    recordedAt: number;
  };
}

// Entries read per query, so that neither the whole history nor much of it is ever in memory at once.
const QUERY_LIMIT = 10;
// A 公文 is renamed once or twice to correct its number.
const MAX_RENAMES = 20;
// Each write is recorded by its own run of the trigger, so a write made just before a change of ID can be recorded well after it (18 seconds has
// been seen).
const LATE_ENTRY_MS = 60_000;

const historyOf = (docId: string) => db.collection('documents').doc(docId).collection('history');
const millis = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : 0);
// When the write an entry records was made, by the clock of whoever saved it. editedAt is when the trigger got to it, which need not be in the
// same order.
const savedAt = (data: DocumentData) => millis(data.snapshot?.lastEditedAt) || millis(data.editedAt);

async function* entriesOf(transaction: Transaction, stretch: Stretch, after?: DocumentSnapshot) {
  const { left } = stretch;
  let cursor = after;
  // For an earlier ID, when the creation met on the way back was saved.
  let began: number | undefined;
  for (;;) {
    const page = await transaction.get((cursor ? stretch.query.startAfter(cursor) : stretch.query).limit(QUERY_LIMIT));
    for (const d of page.docs) {
      if (!left) {
        yield d;
        continue;
      }
      const data = d.data();
      const saved = savedAt(data);
      const creation = data.changeType === 'create';
      // Saved after the document had gone: whatever has been under this ID since. A later creation can be recorded ahead of the change of ID.
      if (saved >= left.savedAt && (creation || millis(data.editedAt) >= left.recordedAt)) continue;
      // Saved before the document, or an earlier one, was created here: nothing from there back belongs to this one.
      if (began !== undefined && saved < began) return;
      if (millis(data.snapshot?.createdAt) === left.createdAt) yield d;
      if (creation) began = saved;
    }
    if (page.size < QUERY_LIMIT) return;
    cursor = page.docs[page.size - 1];
  }
}

// Renaming a 公文 creates it under the new ID as the caller's own and deletes the old one, so it is for the author, or for a legacy steward of an
// unowned one (canRename in src/ts/document-permissions.ts). Without this, anyone who can create a document could name another as the one it was
// renamed from and read that one's history.
async function mayHaveRenamed(renamer: { email?: string | null; uid?: string | null } | undefined, old: DocumentData): Promise<boolean> {
  const email = renamer?.email;
  if (!email) return false;
  if (old.authorEmail && old.authorEmail !== 'legacy') return old.authorEmail === email;
  const roles = renamer.uid
    ? await auth.getUser(renamer.uid).then(
        (user) => (Array.isArray(user.customClaims?.roles) ? (user.customClaims.roles as string[]) : []),
        () => [],
      )
    : [];
  return isLegacySteward(old, email, roles);
}

// Where the trail goes on from the creation of a document, or nowhere.
async function earlierStretch(transaction: Transaction, creation: DocumentSnapshot, docId: string): Promise<Stretch | undefined> {
  const entry = creation.data()!;
  // The field on the entry itself can only have been put there by an administrator (history is written with the Admin SDK alone), for a change of
  // ID made before documents recorded it. The one in the snapshot was written by whoever created the document, so it has to be borne out.
  const repaired: unknown = entry.renamedFrom;
  const oldId: unknown = repaired ?? entry.snapshot?.renamedFrom;
  if (typeof oldId !== 'string' || !oldId || oldId === docId || !canNameDocument(oldId) || !(entry.editedAt instanceof Timestamp)) return;

  const recordedAt = entry.editedAt.toMillis();
  const stretch: Stretch = {
    docId: oldId,
    prefix: `${oldId}/`,
    left: { createdAt: millis(entry.snapshot?.createdAt), savedAt: savedAt(entry), recordedAt },
    query: historyOf(oldId)
      .where('editedAt', '<', Timestamp.fromMillis(recordedAt + LATE_ENTRY_MS))
      .orderBy('editedAt', 'desc'),
  };
  const newest = await entriesOf(transaction, stretch).next();
  if (newest.done) return;
  if (repaired === undefined && !(await mayHaveRenamed(entry.editedBy, newest.value.data().snapshot ?? {}))) return;
  return stretch;
}

/**
 * The history of the live document, newest first, going on into the history under each ID it was renamed from. `after` is an entry under the
 * document's present ID to start after.
 */
export async function* trail(transaction: Transaction, live: DocumentSnapshot, after?: DocumentSnapshot): AsyncGenerator<TrailEntry> {
  // Only what was recorded since this document was created: see listDocumentHistory for why createTime is the test.
  const own = historyOf(live.id).where('editedAt', '>', live.createTime!);
  let stretch: Stretch = { docId: live.id, prefix: '', query: own.orderBy('editedAt', 'desc') };
  let cursor = after;
  for (let renames = 0; ; renames++) {
    const { docId, prefix } = stretch;
    const follow = async (creation: DocumentSnapshot) => (renames < MAX_RENAMES ? await earlierStretch(transaction, creation, docId) : undefined);
    let created = false;
    let earlier: Stretch | undefined;
    for await (const d of entriesOf(transaction, stretch, cursor)) {
      const data = d.data()!;
      const creation = data.changeType === 'create';
      if (creation) {
        created = true;
        earlier = await follow(d);
      }
      yield { id: prefix + d.id, data, renamedFrom: creation ? (earlier?.docId ?? null) : null };
    }
    if (!created && !stretch.left) {
      // The page before this one ended with the creation, so it was not read here.
      const oldest = await transaction.get(own.orderBy('editedAt', 'asc').limit(QUERY_LIMIT));
      const creation = oldest.docs.find((d) => d.data().changeType === 'create');
      if (creation) earlier = await follow(creation);
    }
    if (!earlier) return;
    stretch = earlier;
    cursor = undefined;
  }
}
