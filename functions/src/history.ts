/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from './firebase';
import { DocumentReference, FieldPath, FieldValue, GeoPoint, Timestamp } from 'firebase-admin/firestore';
import type { DocumentData, DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/https';
import { callerOf, documentAccess, isLegacySteward } from './access';
import { onCall } from './sentry';
import { globalFunctionOptions } from './options';
import type { WriteEvent } from './write-event';
import { HISTORY_IGNORED_FIELDS, REVERT_KEPT_FIELDS, canNameDocument, generateHistoryContentId, historyDatePrefix } from '../../src/ts/shared-utils';
import * as logger from 'firebase-functions/logger';
import { onlyJudicialShareChanged } from './judicial-share';
import { trail } from './history-trail';

// gRPC ALREADY_EXISTS, which create() answers when another run took the ID first.
const ALREADY_EXISTS = 6;

// Fields that, when changed alone, should NOT create a new history version. lawsuitRoot is the threadLawsuit trigger's bookkeeping
// (functions/src/lawsuits.ts), rewritten whenever another document of the thread moves, so it is never an edit of this one.
const IGNORED_FIELDS = new Set(HISTORY_IGNORED_FIELDS);

// publishedAt is stored as an explicit null on a document without a publish time, because Firestore leaves a document that lacks a field out of
// an orderBy on it. Documents written before that lack it (a one-off backfill has since given each of them the null, and a browser on an old bundle still
// stores drafts without it), and a field going from absent to null is no edit, so no version.
const NULL_WHEN_ABSENT = new Set(['publishedAt']);

export function meaningfulChange(before: any, after: any): boolean {
  if (!before) return true;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) {
    if (IGNORED_FIELDS.has(k)) continue;
    const [b, a] = NULL_WHEN_ABSENT.has(k) ? [before[k] ?? null, after[k] ?? null] : [before[k], after[k]];
    if (JSON.stringify(b) !== JSON.stringify(a)) return true;
  }
  return false;
}

// Server-side, tamper-proof edit history. Archives the committed document snapshot on every
// meaningful write. Editor identity comes from the rules-validated lastEditedBy field.
// (Run by the recordDocumentHistory trigger in index.ts, alongside the ID cache and the lawsuit threading.)
export async function recordHistory(event: WriteEvent): Promise<void> {
  const after = event.data?.after;
  if (!after?.exists) return; // deletion — nothing to archive
  const before = event.data?.before;
  const afterData = after.data()!;
  const beforeData = before?.exists ? before.data()! : null;
  if (!meaningfulChange(beforeData, afterData)) return;
  // The share prompt adding the Judicial Committee to editorRoles (ManageSingleDocumentPage's ?askShare) is bookkeeping, not an edit.
  if (onlyJudicialShareChanged(beforeData ?? undefined, afterData)) return;

  // NOTE: event.params values are URL-encoded in v2 Firestore triggers, so a Chinese doc ID
  // (建班…字第…號) arrives percent-encoded. Rebuilding the path from it via db.collection(...).doc(docId)
  // points at a different, non-existent document and writes history under the wrong ID. Use the
  // written snapshot's own ref — it is the actual, correctly-decoded DocumentReference.
  const docRef = after.ref;
  const docId = docRef.id;
  const historyCol = docRef.collection('history');
  // Only two things are needed of the existing history, and neither is the history: the newest entry (the parent), and which IDs today
  // already uses. This used to read every entry, snapshots and all, so the cost of an edit grew with each one before it. select() with no
  // field names returns the IDs alone.
  const now = new Date();
  const today = historyDatePrefix(now);
  const [newest, sameDay] = await Promise.all([
    historyCol.orderBy('editedAt', 'desc').limit(1).select().get(),
    historyCol.where(FieldPath.documentId(), '>=', today).where(FieldPath.documentId(), '<', today + '\uf8ff').select().get(),
  ]);
  const parentVersionId = newest.docs[0]?.id;
  const existingIds = sameDay.docs.map((d) => d.id);
  const changeType = !beforeData ? 'create' : afterData.revertSource ? 'revert' : 'update';

  // create(), not set(): two runs for the same document at once (a write racing the trigger it fired) would otherwise pick the same ID and
  // the second would overwrite the first's version. The loser takes the next counter.
  let versionId: string;
  for (let attempt = 0; ; attempt++) {
    versionId = generateHistoryContentId(now, existingIds);
    const entry: any = {
      versionId,
      snapshot: afterData,
      editedAt: FieldValue.serverTimestamp(),
      editedBy: afterData.lastEditedBy ?? { email: null, uid: null, name: null },
      changeType,
    };
    if (parentVersionId) entry.parentVersionId = parentVersionId;
    try {
      await historyCol.doc(versionId).create(entry);
      break;
    } catch (e) {
      if ((e as { code?: unknown }).code !== ALREADY_EXISTS || attempt >= 5) throw e;
      existingIds.push(versionId);
    }
  }
  logger.info('Recorded document history', { docId, versionId, changeType });

  // Clear the revertSource marker so subsequent normal edits aren't mislabeled. This write only
  // touches an ignored field, so the re-triggered run returns early without a spurious version.
  if (changeType === 'revert' && afterData.revertSource) {
    await after.ref.update({ revertSource: FieldValue.delete() });
  }
}

// Non-destructive revert (git-revert semantics). Restores a historical snapshot's content/metadata
// while preserving the live ownership/permission fields; the trigger then records it as a new version.
export const revertDocument = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'Must be authenticated.');
  }
  const { docId, versionId } = request.data ?? {};
  if (!docId || !versionId) {
    throw new HttpsError('invalid-argument', 'Missing docId or versionId.');
  }
  if (typeof versionId !== 'string' || !isListingId(versionId)) {
    throw new HttpsError('invalid-argument', 'Invalid versionId.');
  }

  const caller = callerOf(request);

  await db.runTransaction(async (transaction) => {
    const docRef = db.collection('documents').doc(docId);
    const docSnap = await transaction.get(docRef);
    if (!docSnap.exists) throw new HttpsError('not-found', 'Document not found.');
    const live = docSnap.data()!;

    // Authorize: caller must be editor-or-above (author, manager, or editor) or a legacy steward on the LIVE doc.
    const access = documentAccess(live, caller);
    if (!(access.isAuthor || access.isEditor || isLegacySteward(live, caller.email, caller.roles))) {
      throw new HttpsError('permission-denied', 'You do not have permission to revert this document.');
    }

    let version: DocumentData | undefined;
    if (versionId.includes('/')) {
      // A version from before a change of 公文字號 counts only if the trail of this document leads to it.
      for await (const entry of trail(transaction, docSnap)) {
        if (entry.id !== versionId) continue;
        version = entry.data;
        break;
      }
    } else {
      // History outlives its parent, so only a version recorded after the LIVE document was created is restorable;
      // an older one belongs to an earlier document that had this ID. The answer is deliberately the same as for a
      // version that does not exist. (See listDocumentHistory for why createTime is the test.)
      const versionSnap = await transaction.get(docRef.collection('history').doc(versionId));
      const editedAt = versionSnap.exists ? versionSnap.data()!.editedAt : undefined;
      if (editedAt instanceof Timestamp && isAfter(editedAt, docSnap.createTime!)) version = versionSnap.data();
    }
    if (!version) throw new HttpsError('not-found', 'Version not found.');

    const snapshot = (version.snapshot as Record<string, any>) ?? {};

    // Full set of the snapshot, but keep the LIVE ownership/permission/read fields, and the number the document has now.
    const restored: Record<string, any> = { ...snapshot };
    for (const f of REVERT_KEPT_FIELDS) {
      if (f in live) restored[f] = live[f];
      else delete restored[f];
    }
    // A snapshot from before publishedAt was always stored has no such field, and a document without it drops out of the sorted list.
    if (restored.publishedAt === undefined) restored.publishedAt = null;
    restored.lastEditedBy = {
      email: caller.email,
      uid: request.auth?.uid ?? null,
      name: (request.auth?.token.name as string | undefined) ?? null,
    };
    restored.lastEditedAt = Timestamp.now();
    restored.revertSource = versionId;

    transaction.set(docRef, restored);
  });

  return { success: true };
});

// True iff a is strictly later than b, at the (microsecond) precision Firestore itself orders timestamps by.
function isAfter(a: Timestamp, b: Timestamp): boolean {
  return a.seconds > b.seconds || (a.seconds === b.seconds && a.nanoseconds > b.nanoseconds);
}

// Deeper than Firestore lets a document nest (20 levels), so no stored value gets near it.
const MAX_WIRE_DEPTH = 30;

// Turns a value read from Firestore into one the callable encoding can carry. Timestamps do not survive that
// encoding (they arrive as { _seconds, _nanoseconds }), so they are sent as epoch milliseconds, which is what the
// history dialog turns them back into. Document fields are client-writable and unvalidated, and recordDocumentHistory
// copies every one of them into the entry, so this goes by whitelist: only strings, booleans, numbers, null, arrays
// and plain maps are walked or passed on. A bytes field (a Buffer, which would fan out to one key per byte) and any
// other class instance become null, a reference becomes its path and a GeoPoint its coordinates; a number the
// encoding cannot carry (NaN, Infinity) becomes null, as it would in JSON. Nothing else is ever iterated, so no
// value can fan out into more than it holds.
export function toWire(value: any, depth = 0): any {
  if (value === null || value === undefined || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'object') return null; // bigint, symbol, function
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof DocumentReference) return value.path;
  if (value instanceof GeoPoint) return { latitude: value.latitude, longitude: value.longitude };
  if (depth >= MAX_WIRE_DEPTH) return null;
  if (Array.isArray(value)) return value.map((v) => toWire(v, depth + 1));
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) out[k] = toWire(v, depth + 1);
  return out;
}

// The most one listDocumentHistory response carries, in bytes of JSON. It bounds a PAGE of the listing, not the listing:
// older entries are fetched with the cursor (see nextBefore below), so however much history there is, all of it can be
// reached. The response is that JSON escaped once more inside another string, at worst twice its size, so a page stays
// far below the ~32 MiB a Cloud Run response may be. A document's history holds a full snapshot per edit and document
// fields are client-writable, so without a bound on a page anyone who can write a document could make a response as
// large as they like.
const HISTORY_PAGE_BUDGET_BYTES = 4 * 1024 * 1024;
// An entry is stored in at most 1 MiB (the size limit of a document) and JSON spends at most 6 bytes on a stored byte
// (a control character such as U+0001 becomes \u0001), so no real entry gets near this. It is the backstop that stops an
// entry that somehow did from making its page undeliverable, and with it every older page: such an entry is listed
// without its snapshot.
const HISTORY_ENTRY_MAX_BYTES = 8 * 1024 * 1024;

// Whether id could be the ID of a history entry: what Firestore accepts as a document ID (not '.', '..' or __name__, no
// '/') and no longer than any generated one. Anything else is turned away before it reaches a reference.
export function isEntryId(id: string): boolean {
  return id.length > 0 && id.length <= 128 && !id.includes('/') && id !== '.' && id !== '..' && !/^__.*__$/.test(id);
}

// Whether id could name an entry of a listing: an entry's ID, behind the earlier document ID for one recorded under that (see history-trail.ts).
export function isListingId(id: string): boolean {
  const cut = id.indexOf('/');
  return cut < 0 ? isEntryId(id) : cut > 0 && canNameDocument(id.slice(0, cut)) && isEntryId(id.slice(cut + 1));
}

// Lists the edit history of the document as it exists now, newest first. Clients may not read
// documents/{docId}/history directly (see firestore.rules): history is deliberately kept when its parent is deleted or
// renamed, and a rule that judged access from whatever document currently sits at that ID would hand an earlier
// document's history to whoever re-creates the ID. Rules cannot read a document's createTime; this can. createTime
// survives updates and overwrites (revertDocument's set included) and changes only when a document is deleted and
// created again, and recordDocumentHistory writes every entry after its parent exists, so the entries of the document
// as it is now are exactly those with editedAt later than its createTime. Access is what the history read rule used to
// grant: the author, or a listed editor/manager (by email or role), of the LIVE document; nobody else, unowned
// documents included.
//
// A document that changed its 公文字號 goes on into the history under its earlier ID (history-trail.ts). Those entries are named `{oldId}/{ID}`, and
// the creation that the change made carries renamedFrom.
//
// The request is { docId, before? } and the result is { versions, nextBefore }. versions is one page of the list as ONE
// JSON STRING, not an array of maps, because the callable codec cannot be trusted with the entries: the client's decoder
// throws on any map that has a truthy "@type" key (or its own "hasOwnProperty" key), an entry carries the document's
// client-writable, unvalidated fields, and one such key anywhere in it would make the listing undecodable for every
// viewer for good. A string crosses both ends' codecs untouched.
//
// A page holds entries newest first while they fit HISTORY_PAGE_BUDGET_BYTES of JSON, and always at least one, so every
// page makes progress. nextBefore is the ID of the last (oldest) entry on the page when older entries remain, and null
// when the page ends the history. Sending it back as `before` returns the entries older than that one, so no version is
// ever out of reach, whatever the entries above it cost. `before` only counts if it names an entry of the document as it
// is now, that is one that exists and was recorded after the document's createTime; a cursor from an earlier document
// with this ID, or one that names nothing, is refused as an invalid cursor, both alike, so it cannot be used to read
// the earlier document's entries or to find out whether they exist.
export const listDocumentHistory = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'Must be authenticated.');
  }
  const { docId, before } = request.data ?? {};
  if (typeof docId !== 'string' || !docId || docId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Missing docId.');
  }
  if (before != null && (typeof before !== 'string' || !isListingId(before))) {
    throw new HttpsError('invalid-argument', 'Invalid cursor.');
  }

  const caller = callerOf(request);

  // One read-only transaction, so the document that is authorized against, the createTime that is compared with,
  // the cursor that is checked and the entries that are returned are all the same instance of the document.
  return await db.runTransaction(
    async (transaction) => {
      const docSnap = await transaction.get(db.collection('documents').doc(docId));
      const parent = docSnap.data();
      // A missing document gets the same answer as an unauthorized caller, as it did from the rules.
      const access = parent ? documentAccess(parent, caller) : undefined;
      if (!docSnap.exists || !access || !(access.isAuthor || access.isEditor)) {
        throw new HttpsError('permission-denied', 'You do not have permission to view the history of this document.');
      }

      let after: DocumentSnapshot | undefined;
      // A cursor into an earlier ID's entries is found by following the trail again: looking it up would not show that it is on it.
      let skipPast: string | undefined;
      if (before != null && before.includes('/')) skipPast = before;
      else if (before != null) {
        // Only after the caller is authorized, so that the answer says nothing to anyone who is not.
        const cursor = await transaction.get(docSnap.ref.collection('history').doc(before));
        const cursorAt = cursor.exists ? cursor.get('editedAt') : undefined;
        if (!(cursorAt instanceof Timestamp) || !isAfter(cursorAt, docSnap.createTime!)) {
          throw new HttpsError('invalid-argument', 'Invalid cursor.');
        }
        after = cursor;
      }

      const listed: string[] = []; // each entry as JSON, sized once here and never serialized again
      let bytes = 2; // the brackets around the list
      let lastListedId: string | null = null;
      let nextBefore: string | null = null;
      // The trail keeps the query's own order, which breaks a tie in editedAt by the entry's ID, so entries recorded at the same instant are
      // neither skipped nor listed twice at a page boundary.
      for await (const { id, data, renamedFrom } of trail(transaction, docSnap, after)) {
        if (skipPast !== undefined) {
          if (id === skipPast) skipPast = undefined;
          continue;
        }
        const version = {
          versionId: id.includes('/') ? id : (data.versionId ?? id),
          snapshot: data.snapshot ?? {},
          editedAt: data.editedAt,
          editedBy: data.editedBy ?? null,
          changeType: data.changeType ?? 'update',
          parentVersionId: data.parentVersionId ?? null,
          renamedFrom,
        };
        let json: string;
        try {
          json = JSON.stringify(toWire(version));
        } catch (e) {
          // toWire is meant not to throw; if it ever does, one entry must not take the whole listing down with it.
          // (Only the two fields that carry document content are given up; the rest is written by the trigger.)
          logger.warn('History entry could not be converted; listing it without its content', { docId, versionId: id, error: String(e) });
          json = JSON.stringify(toWire({ ...version, snapshot: {}, editedBy: null }));
        }
        if (Buffer.byteLength(json) > HISTORY_ENTRY_MAX_BYTES) json = JSON.stringify(toWire({ ...version, snapshot: {} }));
        const size = Buffer.byteLength(json) + (listed.length > 0 ? 1 : 0); // and the comma before it
        // The first entry of a page is listed however large it is (see HISTORY_ENTRY_MAX_BYTES). One that does not fit
        // after it starts the next page, and the cursor is the way to that page.
        if (listed.length > 0 && bytes + size > HISTORY_PAGE_BUDGET_BYTES) {
          nextBefore = lastListedId;
          break;
        }
        listed.push(json);
        bytes += size;
        lastListedId = id;
      }
      if (skipPast !== undefined) throw new HttpsError('invalid-argument', 'Invalid cursor.');
      return { versions: `[${listed.join(',')}]`, nextBefore };
    },
    { readOnly: true },
  );
});
