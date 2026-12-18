/* eslint-disable @typescript-eslint/no-explicit-any */
// Who may do what to a document, as the Cloud Functions that act on a caller's behalf must decide it. firestore.rules is the authority for what a
// client may do directly; the Functions use the Admin SDK, which skips the rules, so each one that writes or sends on someone's behalf repeats the
// relevant tier here. This is that one copy: author, manager, editor tier, and the legacy steward of an unowned document.
import type { DocumentData } from 'firebase-admin/firestore';
import type { CallableRequest } from 'firebase-functions/https';
import { ROOT_ACCOUNT_UID } from '../../src/ts/shared-utils';

/** Who made a call, for the log line that records what they did. */
export function getActorInfo(request: CallableRequest) {
  return {
    uid: request.auth?.uid ?? null,
    email: (request.auth?.token.email as string | undefined) ?? null,
    name: (request.auth?.token.name as string | undefined) ?? null,
  };
}

/** What the sitemap lists and the public site shows: published and Public. */
export function isPublicDocument(data: DocumentData | undefined): boolean {
  return !!data && !!data.published && data.confidentiality === 'Public';
}

/** The caller of a function, as the rules see them: the Auth UID, the verified email and the `roles` custom claim. */
export interface Caller {
  /** What names the root account (ROOT_ACCOUNT_UID). Left out by a caller that is not a signed-in one, which is the same as `null`. */
  uid?: string | null;
  email: string | null;
  roles: string[];
}

/** The caller of a callable function (`request.auth`), or nobody. A `roles` claim that is not a list counts as no roles. */
export function callerOf(request: { auth?: { uid?: string; token: Record<string, unknown> } | undefined }): Caller {
  const token = request.auth?.token;
  const claimRoles = token?.roles as unknown;
  return {
    uid: request.auth?.uid ?? null,
    email: (token?.email as string | undefined) ?? null,
    roles: Array.isArray(claimRoles) ? claimRoles : [],
  };
}

export interface DocumentAccess {
  /** Wrote the document (`authorEmail` is the caller's address). */
  isAuthor: boolean;
  /** Listed as a manager by address or by role, or the root account on a published, Public document. */
  isManager: boolean;
  /** Manager, or listed as an editor by address or by role: the tier that may edit the document. */
  isEditor: boolean;
}

/** Which tiers of `doc` the caller holds. The legacy steward is separate (`isLegacySteward`): not every action admits one. */
export function documentAccess(doc: DocumentData, caller: Caller): DocumentAccess {
  const inList = (list: unknown) => Array.isArray(list) && caller.email != null && list.includes(caller.email);
  const hasRole = (list: unknown) => Array.isArray(list) && list.some((role: string) => caller.roles.includes(role));
  const isAuthor = !!doc.authorEmail && doc.authorEmail === caller.email;
  // Mirrors isRootSteward() in firestore.rules, which is as strict as this: `published` must be true itself, not merely truthy.
  const isRootSteward = !!caller.uid && caller.uid === ROOT_ACCOUNT_UID && doc.published === true && doc.confidentiality === 'Public';
  const isManager = inList(doc.managerEmails) || hasRole(doc.managerRoles) || isRootSteward;
  const isEditor = isManager || inList(doc.editorEmails) || hasRole(doc.editorRoles);
  return { isAuthor, isManager, isEditor };
}

// Mirrors isLegacySteward() in firestore.rules: only council leadership may maintain an unowned (legacy)
// document, and only one they can already read. Callers check the author/editor/manager tiers themselves,
// so the read check here only needs the paths that don't go through those tiers: a PUBLISHED document that is
// Public, declassified, or open to one of their roles through `viewers`, or a `viewerEmails` grant (which also opens a draft).
const LEGACY_STEWARD_ROLES = ['Chairman', 'Speaker', 'DeputySpeaker', 'JudicialCommitteeChairman'];
export function isLegacySteward(doc: Record<string, any>, email: string | null | undefined, roles: string[]): boolean {
  const hasNoAuthor = doc.authorEmail == null || doc.authorEmail === 'legacy';
  if (!hasNoAuthor || !roles.some((r) => LEGACY_STEWARD_ROLES.includes(r))) return false;
  const isPublished = doc.published === true;
  const isDeclassified = isPublished && doc.declassifyAt != null && doc.declassifyAt.toMillis() <= Date.now();
  return (
    (isPublished && doc.confidentiality === 'Public') ||
    isDeclassified ||
    (isPublished && Array.isArray(doc.viewers) && doc.viewers.some((r: string) => roles.includes(r))) ||
    (Array.isArray(doc.viewerEmails) && email != null && doc.viewerEmails.includes(email))
  );
}
