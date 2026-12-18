import { FieldValue } from 'firebase-admin/firestore';
import type { DocumentData } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/https';
import { isDeepStrictEqual } from 'util';
import * as logger from 'firebase-functions/logger';
import { checkRole } from './auth';
import { db } from './firebase';
import { globalFunctionOptions } from './options';
import { onCall } from './sentry';
import { JUDICIAL_COMMITTEE_ONLY_TYPES, JUDICIAL_COMMITTEE_SHARE_ROLE } from '../../src/ts/models';

// A document of a Judicial Committee type is shared, with edit permission, to accounts holding JUDICIAL_COMMITTEE_SHARE_ROLE by stamping it
// into editorRoles (firestore.rules grants editors read and update access; nothing in the rules had to change). DocumentDialog does it, with
// the same write as the rest of the dialog, through a checkbox ticked on a new document; backfillJudicialShare does it for the documents
// that predate that checkbox.

const MAX_EXCLUDED = 500;

// When a document was created, in ms, or null when it has no readable createdAt (a Timestamp as stored; a Date in the tests' fakes).
function createdMillis(data: DocumentData): number | null {
  const value: unknown = data.createdAt;
  if (value instanceof Date) return value.getTime();
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') return (value as { toMillis: () => number }).toMillis();
  return null;
}

const isShared = (data: DocumentData | undefined) => Array.isArray(data?.editorRoles) && data.editorRoles.includes(JUDICIAL_COMMITTEE_SHARE_ROLE);

// True when a write changed nothing but adding the share role to editorRoles: bookkeeping by the backfill, not an edit of the document.
// recordDocumentHistory's history and ID-cache jobs use it to skip the write, as they do for lawsuitRoot.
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
// Deploy the functions first, so recordDocumentHistory's history and ID-cache jobs already ignore this write (otherwise they archive a spurious
// version and ping IndexNow), then call this. It only reads unless called with { dryRun: false }, and only writes documents that lack the
// role, so repeating it with the same excludeIds is safe.
//
// { excludeIds: [...] } leaves the named documents alone (their IDs, e.g. 政判字第N號), for those whose author chose not to share them. The
// list is not remembered: pass it again on every run, or the next one shares them. The result's `excluded` counts the documents it skipped,
// and `excludeNotMatched` lists names that matched no Judicial Committee document, which is how a typo shows up.
//
// { createdBefore: '<ISO time>' } (the time the checkbox went live) limits it to documents created before then, as 第二項 of the
// committee's consensus asks: a later one went through the checkbox, so a missing role there is its author's choice. Documents it skips
// for that, and those with no createdAt, are all listed in `skippedByTime` ({ id, type, createdAt }, createdAt null when missing). The
// filter runs in memory rather than as a query, so it needs no new composite index.
export const backfillJudicialShare = onCall({ ...globalFunctionOptions, timeoutSeconds: 540 }, async (request) => {
  await checkRole(request, ['Chairman', 'JudicialCommittee']);
  const dryRun = request.data?.dryRun !== false;
  const raw = request.data?.excludeIds;
  if (raw !== undefined && (!Array.isArray(raw) || raw.length > MAX_EXCLUDED || raw.some((id) => typeof id !== 'string'))) {
    throw new HttpsError('invalid-argument', `excludeIds must be an array of at most ${MAX_EXCLUDED} document IDs.`);
  }
  const excludeIds = new Set<string>(raw ?? []);
  const rawBefore = request.data?.createdBefore;
  const before = rawBefore === undefined ? null : typeof rawBefore === 'string' ? Date.parse(rawBefore) : NaN;
  if (before !== null && Number.isNaN(before)) {
    throw new HttpsError('invalid-argument', 'createdBefore must be an ISO 8601 date-time string.');
  }
  // `in` takes up to 30 values, and there are fewer types than that.
  const snapshot = await db.collection('documents').where('type', 'in', JUDICIAL_COMMITTEE_ONLY_TYPES).select('type', 'editorRoles', 'createdAt').get();
  const seen = new Set(snapshot.docs.map((d) => d.id));
  const missing = snapshot.docs.filter((d) => !isShared(d.data()));
  const wanted = missing.filter((d) => !excludeIds.has(d.id));
  const excluded = missing.length - wanted.length;
  const tooRecent = (d: (typeof wanted)[number]) => {
    if (before === null) return false;
    const created = createdMillis(d.data());
    return created === null || created >= before;
  };
  const changes = wanted.filter((d) => !tooRecent(d));
  const skippedByTime = wanted.filter(tooRecent).map((d) => {
    const created = createdMillis(d.data());
    return { id: d.id, type: d.data().type, createdAt: created === null ? null : new Date(created).toISOString() };
  });
  const excludeNotMatched = [...excludeIds].filter((id) => !seen.has(id));
  if (!dryRun) {
    // Small batches, because every write fires the history, ID-cache and threading triggers.
    for (let i = 0; i < changes.length; i += 20) {
      const batch = db.batch();
      for (const d of changes.slice(i, i + 20)) batch.update(d.ref, { editorRoles: FieldValue.arrayUnion(JUDICIAL_COMMITTEE_SHARE_ROLE) });
      await batch.commit();
    }
  }
  logger.info('backfillJudicialShare', { dryRun, scanned: snapshot.size, changed: changes.length, excluded, skippedByTime: skippedByTime.length });
  return {
    dryRun,
    scanned: snapshot.size,
    changed: changes.length,
    updated: dryRun ? 0 : changes.length,
    excluded,
    excludeNotMatched,
    createdBefore: before === null ? null : new Date(before).toISOString(),
    skippedByTimeCount: skippedByTime.length,
    // All of them, not a sample: there are only a few hundred Judicial Committee documents.
    skippedByTime,
    // Enough to check by eye before writing.
    changes: changes.slice(0, 200).map((d) => ({ id: d.id, type: d.data().type })),
  };
});
