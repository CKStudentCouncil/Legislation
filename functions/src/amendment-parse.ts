/* eslint-disable @typescript-eslint/no-explicit-any */
// What an amendment request may say, and what it is allowed to turn into. A petition (at submit) and a stored request (at approval) are
// untrusted data, rebuilt here from the only fields they may carry; the callable functions in ./amendments do the reading, writing and
// mailing around it. Pure apart from the HttpsError it throws, so it can be imported (and tested) without initialising the Admin SDK.
import { HttpsError } from 'firebase-functions/https';
import { ContentType, DocumentSpecificIdentity } from '../../src/ts/models';
import { hasOwn } from '../../src/ts/shared-utils';

export function getApproverRoleForCategory(categoryId: string): string {
  // Mapping based on models.ts LegislationCategory and user requirements
  switch (categoryId) {
  case 'StudentCouncilOrder':
    return DocumentSpecificIdentity.Speaker.firebase;
  case 'JudicialCommitteeOrder':
    return DocumentSpecificIdentity.JudicialCommitteeChairman.firebase;
  case 'VotingCommitteeOrder':
    return DocumentSpecificIdentity.ElectoralCommitteeChairman.firebase;
  case 'Constitution':
  case 'Chairman':
  case 'ExecutiveDepartment':
  case 'StudentCouncil':
  case 'JudicialCommittee':
  case 'ExecutiveOrder':
  default:
    return DocumentSpecificIdentity.Chairman.firebase;
  }
}

export function toFirebaseContent(c: any, index: number): any {
  const isFrontendFormat = typeof c.type === 'object' && c.type !== null;
  const content: any = {
    title: c.title || '',
    subtitle: c.subtitle || '',
    type: isFrontendFormat ? c.type.firebase : c.type,
    index,
  };
  if (c.content) content.content = c.content;
  if (c.deleted) content.deleted = c.deleted;
  if (c.frozenBy) content.frozenBy = c.frozenBy;
  if (c.resolutionUrls) content.resolutionUrls = c.resolutionUrls;
  return content;
}

const SCRIPT_URL_SCHEMES = ['javascript', 'vbscript', 'data'];

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A stored request that stops passing is not the approver's mistake, so it is a failed-precondition rather than an invalid-argument.
function amendmentError(stored: boolean, message: string): HttpsError {
  return new HttpsError(stored ? 'failed-precondition' : 'invalid-argument', message);
}

// A clause type arrives either as a ContentType-shaped object or as its key; only an own key of ContentType.VALUES is accepted.
function contentTypeKey(type: unknown): string | undefined {
  const key = isRecord(type) ? type.firebase : type;
  return typeof key === 'string' && hasOwn(ContentType.VALUES, key) ? key : undefined;
}

// The plain-object form of a ContentType: what the review UI reads (`type.firebase`) and what Firestore accepts (it rejects class instances).
function plainContentType(key: string) {
  const type = (ContentType.VALUES as Record<string, ContentType>)[key];
  return { firebase: type.firebase, translation: type.translation, arabicOrdinal: type.arabicOrdinal };
}

// Reads the scheme the way the WHATWG URL parser does: leading C0 controls and spaces are skipped, and tab/CR/LF are ignored anywhere.
export function hasScriptScheme(value: string): boolean {
  let start = 0;
  while (start < value.length && value.charCodeAt(start) <= 0x20) start++;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value.slice(start).replace(/[\t\n\r]/g, ''));
  return scheme !== null && SCRIPT_URL_SCHEMES.includes(scheme[1].toLowerCase());
}

// The frozenBy/resolutionUrls of a full amendment pass through as sent, minus what can only be an attack: values that are not strings,
// malformed entries, and script-capable URL schemes.
function cleanMarkers(raw: Record<string, any>): any {
  const markers: any = {};
  if (typeof raw.frozenBy === 'string' && !hasScriptScheme(raw.frozenBy)) markers.frozenBy = raw.frozenBy;
  if (Array.isArray(raw.resolutionUrls)) {
    markers.resolutionUrls = raw.resolutionUrls
      .filter((r: any) => isRecord(r) && typeof r.title === 'string' && typeof r.url === 'string' && !hasScriptScheme(r.url))
      .map((r: any) => ({ title: r.title, url: r.url }));
  }
  return markers;
}

// Rebuilds a petitioner-supplied clause from the only fields a petition may carry; everything else (index, editor extras, ...) is dropped.
// Returns undefined when a field is present with the wrong type. Absent (or null) fields stay absent, so a modified clause keeps the live value.
function cleanClause(raw: unknown, withMarkers: boolean): any {
  if (!isRecord(raw)) return undefined;
  const clause: any = {};
  if (raw.type != null) {
    const key = contentTypeKey(raw.type);
    if (key === undefined) return undefined;
    clause.type = plainContentType(key);
  }
  for (const field of ['title', 'subtitle', 'content']) {
    if (raw[field] == null) continue;
    if (typeof raw[field] !== 'string') return undefined;
    clause[field] = raw[field];
  }
  if (raw.deleted != null) {
    if (typeof raw.deleted !== 'boolean') return undefined;
    clause.deleted = raw.deleted;
  }
  if (withMarkers) Object.assign(clause, cleanMarkers(raw));
  return clause;
}

// What a reviewer reads in a clause, used to tell whether the live clause is still the one a request was written against.
function clauseText(clause: Record<string, any>): string {
  return JSON.stringify([contentTypeKey(clause.type) ?? null, clause.title ?? '', clause.subtitle ?? '', clause.content ?? '']);
}

// The live clause a modified/deleted change targets: the approval has always looked it up by originalContent.index.
function targetClauseIndex(change: Record<string, any>): number | undefined {
  const index = isRecord(change.originalContent) && change.originalContent.index != null ? change.originalContent.index : change.originalIndex;
  return Number.isInteger(index) ? index : undefined;
}

function liveClauseView(live: Record<string, any>, typeKey: string): any {
  const view: any = { type: plainContentType(typeKey), title: live.title ?? '', subtitle: live.subtitle ?? '', deleted: !!live.deleted };
  if (typeof live.content === 'string') view.content = live.content;
  return view;
}

// Rebuilds one partial change for storage. What the reviewer sees as 現行條文 (and for a deleted clause, everything but the comment) comes from
// the live law, never from the petitioner, and a modified clause keeps the live frozenBy/resolutionUrls because they are never read from it.
function toReviewChange(raw: Record<string, any>, position: number, liveContent: any[], stored: boolean): any {
  const where = `change ${position + 1}`;
  const change: any = {
    id: typeof raw.id === 'string' ? raw.id : String(position),
    status: raw.status,
    comment: typeof raw.comment === 'string' ? raw.comment : '',
  };
  const current = cleanClause(raw.current, false);

  if (raw.status === 'added') {
    if (current?.type === undefined) throw amendmentError(stored, `Invalid clause in ${where}.`);
    change.current = { ...current, title: current.title ?? '', subtitle: current.subtitle ?? '' };
    return change;
  }

  const target = targetClauseIndex(raw);
  const live = target === undefined ? undefined : liveContent.find((c: any) => c.index === target);
  if (live === undefined) throw amendmentError(stored, `The clause targeted by ${where} does not exist in the legislation.`);
  const liveType = contentTypeKey(live.type);
  if (liveType === undefined) throw amendmentError(stored, `The clause targeted by ${where} has an unknown type.`);
  if (stored && (!isRecord(raw.originalContent) || clauseText(raw.originalContent) !== clauseText(live))) {
    throw amendmentError(stored, `The clause targeted by ${where} has changed since the request was written. Reject it and ask for a new draft.`);
  }

  change.originalIndex = live.index;
  change.originalContent = { index: live.index, ...liveClauseView(live, liveType) };
  if (raw.status === 'modified') {
    if (current === undefined) throw amendmentError(stored, `Invalid clause in ${where}.`);
    change.current = { ...liveClauseView(live, liveType), ...current };
  } else {
    change.current = liveClauseView(live, liveType);
  }
  return change;
}

type ParsedAmendment =
  | { amendmentType: 'full'; partialContent: null; fullContent: any[] }
  | { amendmentType: 'partial'; partialContent: any[]; fullContent: null };

// Validates a petition (at submit) or a stored request (at approval, where it also has to still match the live law) and rebuilds it from the
// fields it may carry. `data` is untrusted either way: a request stored before this check existed is only as good as its submitter.
export function parseAmendmentContent(data: any, liveContent: any[], stored: boolean): ParsedAmendment {
  if (data.amendmentType === 'full') {
    if (!Array.isArray(data.fullContent)) throw amendmentError(stored, 'A full amendment needs fullContent.');
    const fullContent = data.fullContent.map((raw: unknown, i: number) => {
      const clause = cleanClause(raw, true);
      if (clause?.type === undefined) throw amendmentError(stored, `Invalid clause at position ${i + 1}.`);
      return { ...clause, title: clause.title ?? '', subtitle: clause.subtitle ?? '', index: i };
    });
    return { amendmentType: 'full', partialContent: null, fullContent };
  }

  if (data.amendmentType !== 'partial' || !Array.isArray(data.partialContent)) {
    throw amendmentError(stored, 'The amendment type must be partial or full, with the matching content.');
  }
  const partialContent: any[] = [];
  data.partialContent.forEach((raw: unknown, i: number) => {
    if (!isRecord(raw)) throw amendmentError(stored, `Invalid change ${i + 1}.`);
    // The real UI never sends 'unchanged' rows; one in a stored request is skipped rather than acted on.
    if (stored && raw.status === 'unchanged') return;
    if (raw.status !== 'added' && raw.status !== 'modified' && raw.status !== 'deleted') {
      throw amendmentError(stored, `Change ${i + 1} has an unsupported status.`);
    }
    partialContent.push(toReviewChange(raw, i, liveContent, stored));
  });
  return { amendmentType: 'partial', partialContent, fullContent: null };
}
