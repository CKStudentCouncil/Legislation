import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { DocumentData } from 'firebase-admin/firestore';
import { isDeepStrictEqual } from 'util';
import * as logger from 'firebase-functions/logger';
import { checkRole } from './auth';
import { NOT_FOUND } from './lawsuits';
import { onCall, onDocumentWritten } from './sentry';
import { JUDICIAL_COMMITTEE_ONLY_TYPES, JUDICIAL_COMMITTEE_SHARE_ROLE } from '../../src/ts/models';

// Every document of a Judicial Committee type is shared, with edit permission, to accounts holding JUDICIAL_COMMITTEE_SHARE_ROLE, by
// stamping it into editorRoles (firestore.rules grants editors read and update access; nothing in the rules had to change).
// shareJudicialDocuments does it for every write path, including a later change of type; backfillJudicialShare for the documents that
// predate it. An author who removes the entry in the collaborators dialog finds it back on the next write: that is intended.

const globalFunctionOptions = { region: 'asia-east1' };
const db = admin.firestore();

const isShared = (data: DocumentData | undefined) => Array.isArray(data?.editorRoles) && data.editorRoles.includes(JUDICIAL_COMMITTEE_SHARE_ROLE);
const isJudicialCommitteeType = (data: DocumentData | undefined) => typeof data?.type === 'string' && JUDICIAL_COMMITTEE_ONLY_TYPES.includes(data.type);

// True when a write changed nothing but adding the share role to editorRoles: bookkeeping by the trigger, not an edit of the document.
// recordDocumentHistory and updateIdCache use it to skip the write, as they do for lawsuitRoot.
export function onlyJudicialShareChanged(before: DocumentData | undefined, after: DocumentData | undefined): boolean {
  if (!before || !after || isShared(before) || !isShared(after)) return false;
  const roles = (data: DocumentData) => (Array.isArray(data.editorRoles) ? (data.editorRoles as unknown[]) : []);
  const rest = (data: DocumentData) => {
    const copy = { ...data };
    delete copy.editorRoles;
    return copy;
  };
  return isDeepStrictEqual([...roles(before), JUDICIAL_COMMITTEE_SHARE_ROLE], roles(after)) && isDeepStrictEqual(rest(before), rest(after));
}

export const shareJudicialDocuments = onDocumentWritten({ ...globalFunctionOptions, document: 'documents/{docId}' }, async (event) => {
  const after = event.data?.after;
  if (!after?.exists) return;
  const data = after.data();
  if (!isJudicialCommitteeType(data) || isShared(data)) return; // also what stops the run fired by this function's own write
  // The snapshot's own ref, not event.params, which arrive percent-encoded (see recordDocumentHistory).
  try {
    await after.ref.update({ editorRoles: FieldValue.arrayUnion(JUDICIAL_COMMITTEE_SHARE_ROLE) });
    logger.info('shareJudicialDocuments', { docId: after.ref.id });
  } catch (e) {
    // Deleted since the event fired, so there is nothing left to share.
    if ((e as { code?: unknown }).code !== NOT_FOUND) throw e;
  }
});

// Shares the documents written before shareJudicialDocuments existed.
//
// Deploy the functions first, so recordDocumentHistory and updateIdCache already ignore this write (otherwise each one archives a spurious
// version and pings IndexNow), then call this. It only reads unless called with { dryRun: false }, and only writes documents that lack the
// role, so repeating it is safe.
export const backfillJudicialShare = onCall({ ...globalFunctionOptions, timeoutSeconds: 540 }, async (request) => {
  await checkRole(request, ['Chairman', 'JudicialCommittee']);
  const dryRun = request.data?.dryRun !== false;
  // `in` takes up to 30 values, and there are fewer types than that.
  const snapshot = await db.collection('documents').where('type', 'in', JUDICIAL_COMMITTEE_ONLY_TYPES).select('type', 'editorRoles').get();
  const changes = snapshot.docs.filter((d) => !isShared(d.data()));
  if (!dryRun) {
    // Small batches, because every write fires the history, ID-cache and threading triggers.
    for (let i = 0; i < changes.length; i += 20) {
      const batch = db.batch();
      for (const d of changes.slice(i, i + 20)) batch.update(d.ref, { editorRoles: FieldValue.arrayUnion(JUDICIAL_COMMITTEE_SHARE_ROLE) });
      await batch.commit();
    }
  }
  logger.info('backfillJudicialShare', { dryRun, scanned: snapshot.size, changed: changes.length });
  return {
    dryRun,
    scanned: snapshot.size,
    changed: changes.length,
    updated: dryRun ? 0 : changes.length,
    // Enough to check by eye before writing.
    changes: changes.slice(0, 200).map((d) => ({ id: d.id, type: d.data().type })),
  };
});
