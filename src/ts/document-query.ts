// The Firestore query behind the 公文 list (DocumentsPage): which filters the reader chose, who they are, and what the rules will let them
// list, turned into where() / orderBy() constraints. Moved out of the page unchanged; the comments below are the reasons it is shaped so.
import { and, or, orderBy, query, where } from 'firebase/firestore';
import type { QueryFilterConstraint, QueryOrderByConstraint } from 'firebase/firestore';
import type { DocumentType } from './models.ts';
import { DocumentConfidentiality, DocumentGeneralIdentity, DocumentSpecificIdentity } from './models.ts';
import { documentsCollection } from './model-converters.ts';
import { parseDateInput } from './checks.ts';

/** What the manage list may be scoped to; the first four are `manageScope` values, in the order the selector offers them. */
export const MANAGE_SCOPES = ['公開公文', '我起草的公文', '分享給我的密件', '所有我能檢視的公文'];
export const DEFAULT_MANAGE_SCOPE = '我起草的公文';

/** What the reader has chosen to filter by. `docId` is whatever they typed into the 字號 box. */
export interface DocumentFilters {
  docId: string | null;
  reign: string | null;
  before: string | null;
  after: string | null;
  type: DocumentType | null;
  fromGeneric: DocumentGeneralIdentity | null;
  fromSpecific: DocumentSpecificIdentity[];
  toGeneric: DocumentGeneralIdentity | null;
  toSpecific: DocumentSpecificIdentity[];
  published: boolean | null;
}

/** Who is listing, and from which page. */
export interface DocumentQueryContext {
  /** The manage pages list what the reader may edit or has been shown; the public index lists published, Public documents only. */
  manage: boolean;
  manageScope: string;
  /** A type the page is fixed to (the judicial pages), which the type filter cannot override. */
  filterType: string | null;
  /** The signed-in reader's address, if any. */
  email: string | null | undefined;
  /** The signed-in reader's roles. */
  roles: readonly string[];
}

export function specificIdentitiesOf(generic: DocumentGeneralIdentity | null | undefined) {
  return Object.values(DocumentSpecificIdentity.VALUES).filter((i) => i.generic.firebase === generic?.firebase);
}

// A department filter is expanded into the `in` / `array-contains-any` list of its senders, and
// Firestore rejects an empty list with "A non-empty array is required" — killing the whole page.
// SpecialCommittee is exactly that case: it is still a DocumentGeneralIdentity, but every one of its
// DocumentSpecificIdentity members is retired from VALUES (see models.ts), so it expands to nothing. Departments
// with no usable senders are therefore never offered, and are ignored when they arrive via the URL.
export const filterableGenerics = Object.values(DocumentGeneralIdentity.VALUES).filter((g) => specificIdentitiesOf(g).length > 0);

// Every document whose `field` begins with `start`: from `start` up to, not including, `start` with its last character moved on by
// one. Firestore has no substring or LIKE operator, so the beginning of a 字號 is as much of it as a query can match.
export function startsWith(field: string, start: string) {
  const end = start.slice(0, -1) + String.fromCharCode(start.charCodeAt(start.length - 1) + 1);
  return [where(field, '>=', start), where(field, '<', end)];
}

/** The constraints of the list query, before they are attached to the collection. Pure apart from building constraint objects. */
export function documentQueryParts(
  f: DocumentFilters,
  ctx: DocumentQueryContext,
): { filters: QueryFilterConstraint[]; orderBys: QueryOrderByConstraint[] } {
  const { manage, manageScope } = ctx;
  // "所有我能檢視的公文" — each OR disjunct must be provably readable under firestore.rules' list-query
  // static analysis, or Firestore rejects the whole query (permission-denied / 403). authorEmail=='legacy'
  // was REMOVED: closing the confidential-legacy read leak (hasNoAuthor now also requires isPublic) made a
  // bare legacy branch able to match an unreadable confidential legacy doc. Legacy public docs still show
  // via the public-published branch. Built up-front so we never hand a single-element list to or() (needs ≥2).
  const viewableBranches =
    manage && manageScope === '所有我能檢視的公文'
      ? [
          ...(ctx.email ? [where('authorEmail', '==', ctx.email)] : []),
          and(where('published', '==', true), where('confidentiality', '==', DocumentConfidentiality.Public.firebase)),
          ...(ctx.roles.length > 0
            ? [
                and(
                  where('published', '==', true),
                  where('confidentiality', '==', DocumentConfidentiality.Confidential.firebase),
                  where('viewers', 'array-contains-any', ctx.roles),
                ),
              ]
            : []),
        ]
      : [];
  const beforeDate = parseDateInput(f.before);
  const afterDate = parseDateInput(f.after, true);
  // Picking senders explicitly overrides the department, which otherwise stands for all of its
  // senders. Both lists are left out of the query when empty — see filterableGenerics.
  const fromSenders = f.fromSpecific.length > 0 ? f.fromSpecific : specificIdentitiesOf(f.fromGeneric);
  const toRecipients = f.toSpecific.length > 0 ? f.toSpecific : specificIdentitiesOf(f.toGeneric);
  const filters = [
    f.reign ? where('reign', '==', f.reign) : null,
    fromSenders.length > 0
      ? where(
          'fromSpecific',
          'in',
          fromSenders.map((i) => i.firebase),
        )
      : null,
    toRecipients.length > 0
      ? where(
          'toSpecific',
          'array-contains-any',
          toRecipients.map((i) => i.firebase),
        )
      : null,
    // Both values are free text — typed through `mask="date"` a keystroke at a time, and rehydrated
    // straight from the URL query — so they are only a date once parseDateInput says so. An Invalid
    // Date here throws RangeError out of this computed and takes the whole page down.
    beforeDate ? where('publishedAt', '<=', beforeDate) : null,
    afterDate ? where('publishedAt', '>=', afterDate) : null,
    f.type || ctx.filterType ? where('type', '==', f.type?.firebase ?? ctx.filterType) : null,
    f.published === null ? null : where('published', '==', f.published),

    ...(manage && manageScope === '公開公文'
      ? [where('published', '==', true), where('confidentiality', '==', DocumentConfidentiality.Public.firebase)]
      : []),

    ...(manage && manageScope === '我起草的公文'
      ? ctx.email
        ? [where('authorEmail', '==', ctx.email)]
        : [
            where('authorEmail', '==', '___NONE___'),
            where('published', '==', true),
            where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
          ]
      : []),

    ...(manage && manageScope === '分享給我的密件'
      ? ctx.roles.length > 0
        ? [
            where('published', '==', true),
            where('confidentiality', '==', DocumentConfidentiality.Confidential.firebase),
            where('viewers', 'array-contains-any', ctx.roles),
          ]
        : [
            where('authorEmail', '==', '___NONE___'),
            where('published', '==', true),
            where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
          ]
      : []),

    ...(viewableBranches.length > 0 ? [viewableBranches.length > 1 ? or(...viewableBranches) : viewableBranches[0]] : []),

    !manage ? where('published', '==', true) : null,
    !manage ? where('confidentiality', '==', DocumentConfidentiality.Public.firebase) : null,
  ].filter((i) => !!i) as QueryFilterConstraint[];

  // Drafts first (published=false), then by when each was published, newest first. A draft has no publish time (it is stored as null, see
  // documentConverter.toFirestore), so among drafts every publishedAt ties and createdAt orders them. The before/after range filters above
  // are on publishedAt too, so one composite index serves the list with and without a date range.
  let orderBys = [orderBy('published', 'asc'), orderBy('publishedAt', 'desc'), orderBy('createdAt', 'desc')];

  if (f.docId?.trim()) {
    const start = f.docId.trim();
    if (start.includes('第')) {
      // A whole 公文字號. Deliberately NOT where('__name__', '==', start): the document ID *is*
      // the full ID, so Firestore runs that as a single-document get and firestore.rules
      // evaluates canReadDocument() against a `resource` that is null whenever the ID does not
      // exist — which denies. A mistyped 字號 therefore came back as "Missing or insufficient
      // permissions" rather than as no results, red-toasted the reader and filed an issue
      // (LEGISLATION-7). idPrefix and idNumber hold the same two halves as ordinary fields, so
      // matching on those keeps this a list query, where a miss is simply an empty result.
      const at = start.indexOf('第');
      const prefix = start.slice(0, at);
      const idNumber = start.slice(at + 1).replace(/號+$/, '');
      if (prefix) filters.push(where('idPrefix', '==', prefix));
      if (idNumber) filters.push(where('idNumber', '==', idNumber));
      // Both halves pin a single document, and equality-only queries need no composite index.
      orderBys = idNumber ? [] : [orderBy('idNumber', 'asc')];
    } else if (/^\d+$/.test(start)) {
      // Only a number, or the start of one (08112000011, 0811): that number under every prefix.
      filters.push(...startsWith('idNumber', start));
      orderBys = [orderBy('idNumber', 'asc')];
    } else {
      // The start of a prefix, whole or not (建班立議錄字, 建班主, 政): every prefix that begins with it. This used to need the whole
      // prefix up to its 字, and anything shorter fell through to the number search above and matched nothing. Ordering on idPrefix
      // first is what Firestore requires of a range on it, and the indexes the old equality match used (…, idPrefix, idNumber) serve it.
      filters.push(...startsWith('idPrefix', start));
      orderBys = [orderBy('idPrefix', 'asc'), orderBy('idNumber', 'asc')];
    }
  }

  return { filters, orderBys };
}

/** The list query itself. Needs Firebase initialised (it reads the `documents` collection), so call it from setup or a computed. */
export function buildDocumentQuery(f: DocumentFilters, ctx: DocumentQueryContext) {
  const { filters, orderBys } = documentQueryParts(f, ctx);
  if (filters.length > 0) {
    return query(documentsCollection(), and(...filters), ...orderBys);
  } else {
    return query(documentsCollection(), ...orderBys);
  }
}
