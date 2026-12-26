import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, updateDoc } from 'firebase/firestore';
import { describe, it } from 'vitest';
import { documentPermissions, isPublicPublished } from '../../src/ts/document-permissions';
import type { PermissionSubject } from '../../src/ts/document-permissions';
import {
  DOC_ID,
  anonymous,
  asUser,
  author,
  chairman,
  db,
  deputySpeaker,
  docData,
  member,
  noRole,
  root,
  seedDocument,
  speaker,
  stranger,
  useRulesEnv,
} from './helpers';
import type { DocData, TestUser } from './helpers';

/**
 * src/ts/document-permissions.ts decides which buttons the manage page shows; firestore.rules decide what actually works. This runs the same
 * grid of (document, person) through both and requires them to agree: a button shown for something the rules refuse, or hidden for something
 * they allow, fails here.
 */
const SUBJECTS: Record<string, DocData> = {
  'owned by the author': {},
  'with no author field': { authorEmail: undefined },
  'with a null author': { authorEmail: null },
  'marked legacy': { authorEmail: 'legacy' },
  'editor by email': { editorEmails: [stranger.email] },
  'editor by role': { editorRoles: ['FinancialCommittee'] },
  'manager by email': { managerEmails: [stranger.email] },
  'manager by role': { managerRoles: ['FinancialCommittee'] },
  'editor for someone else': { editorEmails: [member.email] },
  'unowned, editor by email': { authorEmail: undefined, editorEmails: [stranger.email] },
  // The root account manages exactly what is published and Public (isRootSteward()); these two are where it must stop.
  unpublished: { published: false },
  Confidential: { confidentiality: 'Confidential' },
  'unpublished and Confidential': { published: false, confidentiality: 'Confidential' },
};

const PEOPLE: Record<string, TestUser> = { author, stranger, member, chairman, speaker, deputySpeaker, noRole, root };

// What the page holds is the document as the converter rehydrates it, so the stored `confidentiality` string becomes an enum-like instance. The
// seeded defaults (published, Public) come from docData(), the very data the rules judge.
const subjectOf = (data: DocData): PermissionSubject => {
  const stored = docData(data) as { confidentiality?: unknown } & PermissionSubject;
  return { ...stored, confidentiality: typeof stored.confidentiality === 'string' ? { firebase: stored.confidentiality } : null };
};

const permissionsOf = (data: DocData, user: TestUser) =>
  documentPermissions(subjectOf(data), { uid: user.uid, email: user.email, roles: user.roles as string[] | undefined });

describe('documentPermissions agrees with firestore.rules', () => {
  const getEnv = useRulesEnv();
  const as = (user: TestUser) => db(asUser(getEnv(), user));
  const ref = (user: TestUser) => doc(as(user), `documents/${DOC_ID}`);

  for (const [subjectName, data] of Object.entries(SUBJECTS)) {
    for (const [personName, user] of Object.entries(PEOPLE)) {
      describe(`${personName} on a document ${subjectName}`, () => {
        const expected = () => permissionsOf(data, user);

        it('edits it exactly when canEdit', async () => {
          await seedDocument(getEnv(), data);
          const write = updateDoc(ref(user), { title: 'edited' });
          await (expected().canEdit ? assertSucceeds(write) : assertFails(write));
        });

        it('deletes it exactly when canDelete', async () => {
          await seedDocument(getEnv(), data);
          const write = deleteDoc(ref(user));
          await (expected().canDelete ? assertSucceeds(write) : assertFails(write));
        });

        it('changes who may edit it exactly when canManageCollaborators', async () => {
          await seedDocument(getEnv(), data);
          const write = updateDoc(ref(user), { editorEmails: ['someone-new@example.com'] });
          await (expected().canManageCollaborators ? assertSucceeds(write) : assertFails(write));
        });
      });
    }
  }

  // The manage page and the sign-out cache sweep use this to decide what may stay on screen once nobody is signed in.
  for (const [subjectName, data] of Object.entries(SUBJECTS)) {
    it(`lets a signed-out visitor read a document ${subjectName} exactly when isPublicPublished`, async () => {
      await seedDocument(getEnv(), data);
      const read = getDoc(doc(db(anonymous(getEnv())), `documents/${DOC_ID}`));
      await (isPublicPublished(subjectOf(data)) ? assertSucceeds(read) : assertFails(read));
    });
  }

  it('gives a visitor who is not signed in nothing, here and in the rules', async () => {
    await seedDocument(getEnv());
    const visitor = doc(db(anonymous(getEnv())), `documents/${DOC_ID}`);
    await assertFails(updateDoc(visitor, { title: 'edited' }));
    await assertFails(deleteDoc(visitor));
    const none = documentPermissions({ authorEmail: 'author@example.com' }, null);
    if (none.canEdit || none.canDelete || none.canManageCollaborators) throw new Error('a signed-out visitor was given a permission');
  });
});
