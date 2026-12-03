import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { DocumentData } from 'firebase-admin/firestore';
import { isDeepStrictEqual } from 'util';
import * as logger from 'firebase-functions/logger';
import { checkRole } from './auth';
import { onCall } from './sentry';
import { JUDICIAL_COMMITTEE_ONLY_TYPES, JUDICIAL_COMMITTEE_SHARE_ROLE } from '../../src/ts/models';

// A document of a Judicial Committee type is shared, with edit permission, to accounts holding JUDICIAL_COMMITTEE_SHARE_ROLE by stamping it
// into editorRoles (firestore.rules grants editors read and update access; nothing in the rules had to change). DocumentDialog does it, with
// the same write as the rest of the dialog, through a checkbox ticked on a new document; backfillJudicialShare does it for the documents
// that predate that checkbox.

const globalFunctionOptions = { region: 'asia-east1' };
const db = admin.firestore();

const isShared = (data: DocumentData | undefined) => Array.isArray(data?.editorRoles) && data.editorRoles.includes(JUDICIAL_COMMITTEE_SHARE_ROLE);

// True when a write changed nothing but adding the share role to editorRoles: bookkeeping by the backfill, not an edit of the document.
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

// Shares the documents written before DocumentDialog offered to.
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
