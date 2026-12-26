/**
 * The Firebase Auth UID of the root account, which passes every role check in the Cloud Functions (`checkRole`, functions/src/auth.ts) whatever
 * custom claims it carries. The header menu mirrors that (it shows this account every entry) so the account is not locked out of the pages it
 * can in fact use. Beyond role checks, the data layer knows this account in exactly one place: it is a manager of every 公文 that is published and
 * Public (`isRootSteward()` in firestore.rules, `documentAccess()` in functions/src/access.ts, `documentPermissions()` in document-permissions.ts —
 * keep the three, and the UID spelled in firestore.rules, in step). Everywhere else, notably legislation and unpublished or Confidential 公文,
 * it is an ordinary user holding whatever roles its claims name.
 */
export const ROOT_ACCOUNT_UID = '5MK7Kr4O9GVg76lHCsy6ex45kP03';

/**
 * The role (a DocumentSpecificIdentity key) that reviews an amendment to a law of this category: the three orders that have their own head, and the
 * Chairman, who promulgates everything else. The Functions enforce it and firestore.rules repeats it (isCategoryApprover); the pages say it.
 */
export function approverRoleForCategory(categoryId: string | undefined) {
  switch (categoryId) {
    case 'StudentCouncilOrder':
      return 'Speaker';
    case 'JudicialCommitteeOrder':
      return 'JudicialCommitteeChairman';
    case 'VotingCommitteeOrder':
      return 'ElectoralCommitteeChairman';
    default:
      return 'Chairman';
  }
}

export function randomChars(length: number) {
  let result = '';
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const charactersLength = characters.length;
  let counter = 0;
  while (counter < length) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
    counter += 1;
  }
  return result;
}

export function getReign(date: Date) {
  let year: number;
  if (date.getMonth() < 7) {
    // jan ~ july
    year = date.getFullYear() - 1945 - 1;
  } else {
    year = date.getFullYear() - 1945;
  }
  if (date.getMonth() > 6 || date.getMonth() == 0) {
    // aug ~ jan
    return `${year}-1`;
  }
  return `${year}-2`;
}

export function getCurrentReign() {
  return getReign(new Date());
}

export function convertToChineseDay(day: number) {
  return ['日', '一', '二', '三', '四', '五', '六', '日'][day];
}

// An own property only. A key from a URL or a stored record such as `constructor` would otherwise resolve through the prototype chain to a
// built-in. (Object.hasOwn would do, but the browser target still includes Safari 14, which lacks it.)
export function hasOwn(obj: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

// Longest `prosecutionId` / `lawsuitRoot` that is followed. Real keys are a 公文字號 or a case number, a dozen characters; the cap only turns
// away garbage before it becomes a document ID or a query value.
const MAX_LAWSUIT_KEY_LENGTH = 200;

// `prosecutionId` is whatever its author wrote, and a lawsuit URL is whatever its visitor typed, so both are checked before use.
export function isLawsuitKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_LAWSUIT_KEY_LENGTH;
}

// Whether Firestore could hold a document under `key`. It answers invalid-argument for `.`, `..` and anything matching `__…__`, and doc()
// reads a `/` as a path separator, so none of those names a document: they are looked up as nothing rather than sent.
export function canNameDocument(key: string): boolean {
  return !key.includes('/') && key !== '.' && key !== '..' && !/^__[\s\S]*__$/.test(key);
}

// The fields of a 公文 that change without anyone having edited it: who has read it, who saved it last, and the triggers' own markers. The history
// trigger (functions/src/history.ts) records no version for a write that changes only these, and the history viewer lists none of them as a change.
export const HISTORY_IGNORED_FIELDS: readonly string[] = ['read', 'lastEditedAt', 'lastEditedBy', 'revertSource', 'lawsuitRoot'];

// What reverting to an earlier version leaves as it is now: who owns the 公文, who may do what with it, who has read it, and its number (a version
// from before a change of 公文字號 carries the old one, and the document stays stored under the new). revertDocument keeps them, so the history
// viewer does not count them among what a revert would change.
export const REVERT_KEPT_FIELDS: readonly string[] = [
  'authorEmail',
  'viewers',
  'viewerEmails',
  'editorRoles',
  'editorEmails',
  'managerRoles',
  'managerEmails',
  'read',
  'idPrefix',
  'idNumber',
  'renamedFrom',
];

// Where the list of laws on `/` and `/legislation` records when it last changed. The ID-cache trigger writes it (Admin SDK); the SSR server reads it
// with no credentials, to know whether the search result it kept is still the list (src/ts/search-state-cache.ts).
//
// It sits under `legislation/` because `match /legislation/{legislation=**}` already lets anyone read, so it needs no rule of its own. Its
// parent, `_listing`, is never created as a document, and a query of the collection returns documents, not the paths above them, so nothing
// that lists the laws (the app, the MCP server) can mistake it for one. Do not give `_listing` a document of its own.
export const LEGISLATION_LISTING_STAMP = { path: 'legislation/_listing/state/version', field: 'at' } as const;

// Where all public content records when it last changed: any write to a law, and any write that adds, changes or removes a public 公文. The
// MCP server keeps its snapshot of every law and every public 公文 (some 1,400 reads to rebuild) until this moves, instead of rebuilding it
// on a timer. Same place and same reasons as the stamp above: public to read through the existing rule, and not a law.
export const PUBLIC_CONTENT_STAMP = { path: 'legislation/_listing/state/content', field: 'at' } as const;

// Whether a write to a law changes what the list shows: the law appearing or disappearing, or a different name or category. Editing its
// articles does not. `before` / `after` are the stored data, undefined where the law did not exist (or no longer does).
export function listingChanged(before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined): boolean {
  if (!before || !after) return before !== after;
  return before.name !== after.name || before.category !== after.category;
}

// A 公文's full ID, which is also its Firestore document key: the prefix (e.g. 建班主公字), 第, the number, 號.
export function formatDocumentId(prefix: string, number: string | number): string {
  return `${prefix}第${number}號`;
}

// The YYYYMMDD (UTC+8, Taiwan time) every history ID of that day starts with: both the clause snapshots of a law
// (legislation/{id}/historyContent/{contentId}) and the versions of a 公文 (documents/{id}/history/{versionId}) are keyed this way.
export function historyDatePrefix(refDate: Date): string {
  const utc8 = new Date(refDate.getTime() + 8 * 60 * 60 * 1000);
  const year = utc8.getUTCFullYear().toString();
  const month = (utc8.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = utc8.getUTCDate().toString().padStart(2, '0');
  return year + month + day;
}

// YYYYMMDD{counter}: the first counter, from 1, that `existingIds` (those of the same day are enough) does not hold.
export function generateHistoryContentId(refDate: Date, existingIds: string[]): string {
  const dateStr = historyDatePrefix(refDate);
  let counter = 1;
  while (existingIds.includes(dateStr + counter)) counter++;
  return dateStr + counter;
}
