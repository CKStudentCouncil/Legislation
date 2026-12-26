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
  /** For an earlier ID, the createdAt of the renamed document, which the copy took with it. Undefined for the document as it is now. */
  createdAt?: number;
}

// Entries read per query, so that neither the whole history nor much of it is ever in memory at once.
const QUERY_LIMIT = 10;
// A 公文 is renamed once or twice to correct its number.
const MAX_RENAMES = 20;
// An edit made just before a rename can be recorded just after it, because each write is recorded by its own run of the trigger.
const LATE_ENTRY_MS = 30_000;

const historyOf = (docId: string) => db.collection('documents').doc(docId).collection('history');
const millis = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : 0);

async function* entriesOf(transaction: Transaction, stretch: Stretch, after?: DocumentSnapshot) {
  let cursor = after;
  for (;;) {
    const page = await transaction.get((cursor ? stretch.query.startAfter(cursor) : stretch.query).limit(QUERY_LIMIT));
    for (const d of page.docs) {
      if (stretch.createdAt === undefined) yield d;
      else {
        if (millis(d.data().snapshot?.createdAt) === stretch.createdAt) yield d;
        // Where the renamed document began. Anything older under this ID belongs to another document.
        if (d.data().changeType === 'create') return;
      }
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

  const history = historyOf(oldId);
  const late = Timestamp.fromMillis(entry.editedAt.toMillis() + LATE_ENTRY_MS);
  // The old ID may have been taken again by then, and that document's creation is where to stop looking.
  const since = await transaction.get(
    history.where('editedAt', '>=', entry.editedAt).where('editedAt', '<', late).orderBy('editedAt', 'asc').limit(QUERY_LIMIT),
  );
  const until: Timestamp = since.docs.find((d) => d.data().changeType === 'create')?.data().editedAt ?? late;
  const stretch: Stretch = {
    docId: oldId,
    prefix: `${oldId}/`,
    createdAt: millis(entry.snapshot?.createdAt),
    query: history.where('editedAt', '<', until).orderBy('editedAt', 'desc'),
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
    if (!created && stretch.createdAt === undefined) {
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
