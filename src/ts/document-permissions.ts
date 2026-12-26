// What a signed-in person may do to one 公文, worked out the way firestore.rules works it out, so the UI shows exactly the buttons the rules will
// let work. This is a mirror, not the authority: firestore.rules decide, and test/unit/document-permissions.test.ts keeps the two in step.
// Pure, so it is safe on the server and under test.
import { ROOT_ACCOUNT_UID } from './shared-utils.ts';

/** Only council leadership may maintain an unowned (legacy) document — `isLegacySteward()` in firestore.rules spells the same four roles. */
export const LEGACY_STEWARD_ROLES: readonly string[] = ['Chairman', 'Speaker', 'DeputySpeaker', 'JudicialCommitteeChairman'];

/** Who is asking. `null` is a visitor who is not signed in. */
export interface PermissionActor {
  /** The Firebase Auth UID. It, and not the address or the roles, is what makes the root account (ROOT_ACCOUNT_UID). */
  uid?: string | null | undefined;
  email?: string | null | undefined;
  roles?: readonly string[] | undefined;
}

/** The fields of a 公文 that decide access. */
export interface PermissionSubject {
  authorEmail?: string | null | undefined;
  /** With `confidentiality`: the root account manages a document only while it is published and Public. */
  published?: boolean | null | undefined;
  confidentiality?: { readonly firebase: string } | null | undefined;
  managerEmails?: readonly string[] | undefined;
  managerRoles?: readonly string[] | undefined;
  editorEmails?: readonly string[] | undefined;
  editorRoles?: readonly string[] | undefined;
}

export interface DocumentPermissions {
  isAuthor: boolean;
  /** The document is unowned (it predates per-document ownership), and the asker is signed in. */
  hasNoAuthor: boolean;
  isManager: boolean;
  /** Editor by email or role. Managers are editors too in the rules, but are reported separately here. */
  isEditorTier: boolean;
  isLegacySteward: boolean;
  /** The root account, on a document that is published and Public. It counts as a manager (`isManager`) there; this says why. */
  isRootSteward: boolean;
  canEdit: boolean;
  /** Owner and managers may change who else can see or edit the document. */
  canManageCollaborators: boolean;
  canDelete: boolean;
  /** Owner-only actions, such as handing the document to someone else. */
  canOwn: boolean;
  /** A rename creates the document under its new ID, owned by the caller, then deletes the old one. */
  canRename: boolean;
}

const NONE: DocumentPermissions = {
  isAuthor: false,
  hasNoAuthor: false,
  isManager: false,
  isEditorTier: false,
  isLegacySteward: false,
  isRootSteward: false,
  canEdit: false,
  canManageCollaborators: false,
  canDelete: false,
  canOwn: false,
  canRename: false,
};

/**
 * Whether firestore.rules let a visitor who is not signed in read the document: published and Public, the one branch of canReadDocument() that
 * needs no account. A confidentiality the enum no longer knows rehydrates to undefined, which counts as not public here and does not throw.
 */
export function isPublicPublished(doc: PermissionSubject): boolean {
  return doc.published === true && doc.confidentiality?.firebase === 'Public';
}

export function documentPermissions(doc: PermissionSubject | null | undefined, actor: PermissionActor | null | undefined): DocumentPermissions {
  if (!doc || !actor) return NONE;
  const email = actor.email || undefined;
  const roles = actor.roles ?? [];

  const isAuthor = !!doc.authorEmail && doc.authorEmail === email;
  const hasNoAuthor = !doc.authorEmail || doc.authorEmail === 'legacy';
  // isRootSteward() in firestore.rules. Matched on the UID alone, so a lookalike address or a full set of leadership roles earns nothing here.
  const isRootSteward = !!actor.uid && actor.uid === ROOT_ACCOUNT_UID && doc.published === true && doc.confidentiality?.firebase === 'Public';
  const isManager =
    (!!email && (doc.managerEmails ?? []).includes(email)) || (doc.managerRoles ?? []).some((role) => roles.includes(role)) || isRootSteward;
  const isEditorTier = (!!email && (doc.editorEmails ?? []).includes(email)) || (doc.editorRoles ?? []).some((role) => roles.includes(role));
  const isLegacySteward = hasNoAuthor && roles.some((role) => LEGACY_STEWARD_ROLES.includes(role));

  return {
    isAuthor,
    hasNoAuthor,
    isManager,
    isEditorTier,
    isLegacySteward,
    isRootSteward,
    canEdit: isAuthor || isLegacySteward || isManager || isEditorTier,
    canManageCollaborators: isAuthor || isManager,
    canDelete: isAuthor || isLegacySteward || isManager,
    canOwn: isAuthor,
    canRename: isAuthor || isLegacySteward,
  };
}
