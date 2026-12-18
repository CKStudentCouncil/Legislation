import type { DocumentData } from 'firebase-admin/firestore';
import { isDeepStrictEqual } from 'util';
import { JUDICIAL_COMMITTEE_SHARE_ROLE } from '../../src/ts/models';

// A document of a Judicial Committee type is shared, with edit permission, to accounts holding JUDICIAL_COMMITTEE_SHARE_ROLE by stamping it
// into editorRoles (firestore.rules grants editors read and update access; nothing in the rules had to change). DocumentDialog does it, with
// the same write as the rest of the dialog, through a checkbox ticked on a new document. The documents that predate the checkbox were shared
// once, by a script run locally with the Admin SDK; nothing of it is deployed.

const isShared = (data: DocumentData | undefined) => Array.isArray(data?.editorRoles) && data.editorRoles.includes(JUDICIAL_COMMITTEE_SHARE_ROLE);

// True when a write changed nothing but adding the share role to editorRoles: the share prompt that follows creating a document from a
// template (ManageSingleDocumentPage's ?askShare) writes exactly that, without stamp(), so it is bookkeeping and not an edit of the document.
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
