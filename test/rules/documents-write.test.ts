import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  DOC_ID,
  DOC_NUMBER,
  DOC_PREFIX,
  FUTURE,
  LEADERSHIP_ROLES,
  PAST,
  anonymous,
  asUser,
  author,
  chairman,
  db,
  docData,
  electoralChairman,
  leadership,
  member,
  noRole,
  root,
  seed,
  seedDocument,
  stranger,
  useRulesEnv,
  userWithRoles,
  type DocData,
  type TestUser,
} from './helpers';

const PATH = `documents/${DOC_ID}`;

/** The six collaborator lists a non-owner may not change (a manager may). */
const COLLABORATOR_LISTS = ['viewers', 'viewerEmails', 'editorRoles', 'editorEmails', 'managerRoles', 'managerEmails'] as const;

// Three ways a user can be a collaborator on a document: named by email, or through one of their roles.
const collaborator: TestUser = stranger; // the user the GRANT_* lists below name
const GRANT_EDITOR_EMAIL: DocData = { editorEmails: [stranger.email] };
const GRANT_EDITOR_ROLE: DocData = { editorRoles: ['FinancialCommittee'] };
const GRANT_MANAGER_EMAIL: DocData = { managerEmails: [stranger.email] };
const GRANT_MANAGER_ROLE: DocData = { managerRoles: ['FinancialCommittee'] };

describe('documents: writes', () => {
  const getEnv = useRulesEnv();

  const as = (user: TestUser | undefined) => db(user ? asUser(getEnv(), user) : anonymous(getEnv()));
  const create = (user: TestUser | undefined, data: DocData = docData(), id: string = DOC_ID) => setDoc(doc(as(user), `documents/${id}`), data);
  const update = (user: TestUser | undefined, data: DocData, path: string = PATH) => updateDoc(doc(as(user), path), data);
  const remove = (user: TestUser | undefined, path: string = PATH) => deleteDoc(doc(as(user), path));

  describe('create', () => {
    it('allows a provisioned member to create a document under their own email at the key its idPrefix and idNumber spell', async () => {
      await assertSucceeds(create(author));
      const snap = await assertSucceeds(getDoc(doc(as(author), PATH)));
      expect(snap.exists()).toBe(true);
    });

    it.each<[string, TestUser]>([
      ['a council member', member],
      ['the Chairman', chairman],
      ['the ElectoralCommitteeChairman', electoralChairman],
    ])('allows %s (any single role claim is enough)', async (_label, user) => {
      await assertSucceeds(create(user, docData({ authorEmail: user.email })));
    });

    it('allows a judicial-style ID such as 政判字第5號', async () => {
      await assertSucceeds(create(author, docData({ idPrefix: '政判字', idNumber: '5' }), '政判字第5號'));
    });

    it('allows a lastEditedBy that names the caller (email and uid)', async () => {
      await assertSucceeds(create(author, docData({ lastEditedBy: { email: author.email, uid: author.uid } })));
    });

    // NOTE (possible rules issue): create constrains neither `published` nor `confidentiality` nor the collaborator lists, so any
    // role holder can write a document that is born published, and Public, without going through the publishDocument function
    // (which is what sends the notification mail and the calendar entry). Pinned as it is today.
    it('NOTE: allows a role holder to create a document that is already published', async () => {
      await assertSucceeds(create(author, docData({ published: true, confidentiality: 'Public' })));
    });

    it('denies a signed-out visitor', async () => {
      await assertFails(create(undefined));
    });

    it('denies a signed-in account with no roles claim', async () => {
      await assertFails(create(noRole, docData({ authorEmail: noRole.email })));
    });

    it.each<[string, unknown]>([
      ['an empty roles list', []],
      ['a roles claim that is a string, not a list', 'Chairman'],
    ])('denies an account with %s', async (_label, roles) => {
      const user: TestUser = { uid: 'uid-odd', email: 'odd@example.com', roles };
      await assertFails(create(user, docData({ authorEmail: user.email })));
    });

    it('denies a token that carries roles but no email claim', async () => {
      const ctx = getEnv().authenticatedContext('uid-noemail', { roles: ['Chairman'] });
      await assertFails(setDoc(doc(db(ctx), PATH), docData({ authorEmail: 'author@example.com' })));
    });

    it("denies a spoofed authorEmail (not the caller's token email)", async () => {
      await assertFails(create(author, docData({ authorEmail: 'someone-else@example.com' })));
    });

    it('denies a document with no authorEmail, and one authored as null or as "legacy"', async () => {
      await assertFails(create(author, docData({ authorEmail: undefined })));
      await assertFails(create(author, docData({ authorEmail: null })));
      await assertFails(create(author, docData({ authorEmail: 'legacy' })));
    });

    it('denies a forged lastEditedBy (wrong email, wrong uid, or not a map)', async () => {
      await assertFails(create(author, docData({ lastEditedBy: { email: 'someone-else@example.com', uid: author.uid } })));
      await assertFails(create(author, docData({ lastEditedBy: { email: author.email, uid: 'uid-someone-else' } })));
      await assertFails(create(author, docData({ lastEditedBy: author.email })));
      await assertFails(create(author, docData({ lastEditedBy: { email: author.email } })));
    });

    it.each<[string, DocData]>([
      ['idPrefix differs from the key', { idPrefix: '建班財字' }],
      ['idNumber differs from the key', { idNumber: '002' }],
      ['idPrefix is missing', { idPrefix: undefined }],
      ['idNumber is missing', { idNumber: undefined }],
      ['idNumber is a number, not a string', { idNumber: 1 }],
      ['idPrefix is null', { idPrefix: null }],
    ])('denies a document whose key does not match its ID fields: %s', async (_label, overrides) => {
      await assertFails(create(author, docData(overrides)));
    });

    it('denies a document whose key is not idPrefix第idNumber號', async () => {
      await assertFails(create(author, docData(), '建班議字第002號'));
      await assertFails(create(author, docData(), 'free-form-id'));
    });

    it('does not let create overwrite a document that exists (that is an update, and the update rules apply)', async () => {
      await seedDocument(getEnv(), { authorEmail: 'someone-else@example.com' });
      await assertFails(create(author));
    });
  });

  describe('update', () => {
    describe('who may update', () => {
      it('allows the author', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(author, { title: 'edited' }));
      });

      it.each<[string, DocData]>([
        ['an editor named by email', GRANT_EDITOR_EMAIL],
        ['an editor named by role', GRANT_EDITOR_ROLE],
        ['a manager named by email', GRANT_MANAGER_EMAIL],
        ['a manager named by role', GRANT_MANAGER_ROLE],
      ])('allows %s', async (_label, grant) => {
        await seedDocument(getEnv(), grant);
        await assertSucceeds(update(collaborator, { title: 'edited' }));
      });

      it.each<[string, DocData]>([
        ['viewerEmails', { viewerEmails: [stranger.email] }],
        ['viewers (role)', { viewers: ['FinancialCommittee'] }],
        ['nothing at all', {}],
      ])('denies a user who is only granted %s', async (_label, grant) => {
        await seedDocument(getEnv(), grant);
        await assertFails(update(stranger, { title: 'edited' }));
      });

      it('denies a signed-out visitor, an account with no roles, and council leadership with no stake in the document', async () => {
        await seedDocument(getEnv());
        await assertFails(update(undefined, { title: 'edited' }));
        await assertFails(update(noRole, { title: 'edited' }));
        await assertFails(update(chairman, { title: 'edited' }));
      });

      it('denies an editor who is listed but whose token has no email claim (email grants need the claim)', async () => {
        await seedDocument(getEnv(), GRANT_EDITOR_EMAIL);
        const ctx = getEnv().authenticatedContext(stranger.uid, { roles: ['InfoTechDivision'] });
        await assertFails(updateDoc(doc(db(ctx), PATH), { title: 'edited' }));
      });
    });

    describe('ownership and the collaborator lists', () => {
      it('lets the author hand the document to someone else (authorEmail) and re-permission it', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(author, { authorEmail: 'new-owner@example.com' }));
        await seedDocument(getEnv());
        await assertSucceeds(update(author, { editorEmails: ['x@example.com'], viewers: ['Speaker'], managerRoles: ['Chairman'] }));
      });

      it.each<[string, DocData]>([
        ['an editor named by email', GRANT_EDITOR_EMAIL],
        ['an editor named by role', GRANT_EDITOR_ROLE],
        ['a manager named by email', GRANT_MANAGER_EMAIL],
        ['a manager named by role', GRANT_MANAGER_ROLE],
      ])('never lets %s change authorEmail', async (_label, grant) => {
        await seedDocument(getEnv(), grant);
        await assertFails(update(collaborator, { authorEmail: collaborator.email }));
      });

      it.each<[string, DocData]>([
        ['an editor named by email', GRANT_EDITOR_EMAIL],
        ['an editor named by role', GRANT_EDITOR_ROLE],
      ])('denies %s changing any collaborator list', async (_label, grant) => {
        for (const list of COLLABORATOR_LISTS) {
          await getEnv().clearFirestore();
          await seedDocument(getEnv(), grant);
          await assertFails(update(collaborator, { [list]: ['someone-new'] }));
        }
      });

      it('denies an editor removing a list, or adding one that was absent', async () => {
        await seedDocument(getEnv(), { ...GRANT_EDITOR_EMAIL, viewerEmails: ['v@example.com'] });
        await assertFails(update(collaborator, { viewerEmails: deleteField() }));
        await assertFails(update(collaborator, { managerEmails: ['m@example.com'] }));
      });

      it('lets an editor write a list back unchanged (an edit form that saves every field)', async () => {
        await seedDocument(getEnv(), { ...GRANT_EDITOR_EMAIL, viewerEmails: ['v@example.com'], viewers: ['Speaker'] });
        await assertSucceeds(update(collaborator, { title: 'edited', viewerEmails: ['v@example.com'], viewers: ['Speaker'] }));
      });

      it.each<[string, DocData]>([
        ['a manager named by email', GRANT_MANAGER_EMAIL],
        ['a manager named by role', GRANT_MANAGER_ROLE],
      ])('lets %s change every collaborator list', async (_label, grant) => {
        for (const list of COLLABORATOR_LISTS) {
          await getEnv().clearFirestore();
          await seedDocument(getEnv(), grant);
          await assertSucceeds(update(collaborator, { [list]: ['someone-new'] }));
        }
      });

      // NOTE (possible rules issue): an editor (who is not a manager) is free to change `published`, `confidentiality` and
      // `declassifyAt`. So an editor can publish a draft, flip a Confidential document to Public, or set declassifyAt in the past,
      // which opens it to every signed-in user, although only owners and managers may change who the lists name. Pinned as it is today.
      it('NOTE: lets a mere editor publish, make Public and declassify', async () => {
        await seedDocument(getEnv(), { ...GRANT_EDITOR_EMAIL, published: false, confidentiality: 'Confidential' });
        await assertSucceeds(update(collaborator, { published: true }));
        await assertSucceeds(update(collaborator, { declassifyAt: PAST }));
        await assertSucceeds(update(collaborator, { confidentiality: 'Public' }));
      });
    });

    describe('lastEditedBy', () => {
      it('accepts a lastEditedBy naming the caller, and an update that leaves it out', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(author, { lastEditedBy: { email: author.email, uid: author.uid } }));
        await assertSucceeds(update(author, { title: 'without it' }));
      });

      it('denies a forged lastEditedBy, even from the author', async () => {
        await seedDocument(getEnv());
        await assertFails(update(author, { lastEditedBy: { email: 'someone-else@example.com', uid: author.uid } }));
        await assertFails(update(author, { lastEditedBy: { email: author.email, uid: 'uid-someone-else' } }));
      });

      it('denies an update that leaves a forged lastEditedBy in place (the merged document is what is judged)', async () => {
        await seedDocument(getEnv(), { lastEditedBy: { email: 'someone-else@example.com', uid: 'uid-someone-else' } });
        await assertFails(update(author, { title: 'edited' }));
      });
    });

    describe('the ID fields and the key', () => {
      it('allows an update that leaves idPrefix and idNumber alone', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(author, { title: 'edited' }));
      });

      it('denies changing only the idNumber (the fields would no longer spell the key)', async () => {
        await seedDocument(getEnv());
        await assertFails(update(author, { idNumber: '002' }));
      });

      it('denies changing only the idPrefix', async () => {
        await seedDocument(getEnv());
        await assertFails(update(author, { idPrefix: '建班財字' }));
      });

      it('denies moving to another consistent-looking ID that is still not the key', async () => {
        await seedDocument(getEnv());
        await assertFails(update(author, { idPrefix: '政判字', idNumber: '5' }));
      });

      it('allows rewriting both fields to the very same values', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(author, { idPrefix: DOC_PREFIX, idNumber: DOC_NUMBER, title: 'edited' }));
      });

      it('denies removing idPrefix or idNumber', async () => {
        await seedDocument(getEnv());
        await assertFails(update(author, { idPrefix: deleteField() }));
        await assertFails(update(author, { idNumber: deleteField() }));
      });

      describe('a document stranded before the rule (its key and its fields disagree)', () => {
        const STRANDED = 'documents/釋字第二十號';
        const seedStranded = (overrides: DocData = {}) => seed(getEnv(), STRANDED, docData({ idPrefix: '釋字', idNumber: '20', ...overrides }));

        it('can still be updated while idPrefix and idNumber are untouched', async () => {
          await seedStranded();
          await assertSucceeds(update(author, { title: 'edited' }, STRANDED));
        });

        it('can still be updated by an editor', async () => {
          await seedStranded(GRANT_EDITOR_EMAIL);
          await assertSucceeds(update(collaborator, { title: 'edited' }, STRANDED));
        });

        it('cannot have its number changed to another value that still disagrees', async () => {
          await seedStranded();
          await assertFails(update(author, { idNumber: '21' }, STRANDED));
        });

        it('can be fixed by writing fields that spell the key', async () => {
          await seedStranded();
          await assertSucceeds(update(author, { idNumber: '二十' }, STRANDED));
        });

        it('cannot have a field removed', async () => {
          await seedStranded();
          await assertFails(update(author, { idPrefix: deleteField() }, STRANDED));
        });
      });

      it('allows updating a document that never had idPrefix or idNumber', async () => {
        await seed(getEnv(), PATH, docData({ idPrefix: undefined, idNumber: undefined }));
        await assertSucceeds(update(author, { title: 'edited' }));
      });
    });
  });

  describe('legacy steward (a document without an owner)', () => {
    // "No owner" has three spellings; hasNoAuthor() accepts all of them.
    const NO_OWNER: Array<[string, DocData]> = [
      ['no authorEmail field', { authorEmail: undefined }],
      ['authorEmail null', { authorEmail: null }],
      ["authorEmail 'legacy'", { authorEmail: 'legacy' }],
    ];
    // A pre-ownership document is a published one: that is what a steward can read, and so what a steward may maintain.
    const legacy = (overrides: DocData = {}) => seedDocument(getEnv(), { authorEmail: undefined, published: true, ...overrides });
    const legacyDraft = (overrides: DocData = {}) => legacy({ published: false, ...overrides });

    it.each(LEADERSHIP_ROLES)('lets the %s update a published Public legacy document', async (role) => {
      await legacy();
      await assertSucceeds(update(leadership[role], { title: 'maintained' }));
    });

    it.each(NO_OWNER)('lets council leadership update a published legacy document with %s', async (_label, spelling) => {
      await legacy(spelling);
      await assertSucceeds(update(chairman, { title: 'maintained' }));
    });

    it.each<[string, TestUser]>([
      ['an ordinary member', member],
      ["a member holding the author's role", author],
      ['the ElectoralCommitteeChairman', electoralChairman],
      ['the ViceChairman', userWithRoles('vice-chairman', 'ViceChairman')],
      ['an account with no roles claim', noRole],
    ])('denies %s', async (_label, user) => {
      await legacy();
      await assertFails(update(user, { title: 'maintained' }));
    });

    it('denies a signed-out visitor, although it can read the document', async () => {
      await legacy();
      await assertSucceeds(getDoc(doc(as(undefined), PATH)));
      await assertFails(update(undefined, { title: 'maintained' }));
    });

    it('does not let a steward touch a document that has an owner', async () => {
      await seedDocument(getEnv());
      await assertFails(update(chairman, { title: 'maintained' }));
    });

    it.each(NO_OWNER)('cannot claim ownership in place (%s)', async (_label, spelling) => {
      await legacy(spelling);
      await assertFails(update(chairman, { authorEmail: chairman.email }));
    });

    it('cannot re-permission the document in place (every collaborator list is guarded)', async () => {
      for (const list of COLLABORATOR_LISTS) {
        await getEnv().clearFirestore();
        await legacy();
        await assertFails(update(chairman, { [list]: ['someone-new'] }));
      }
    });

    it('may leave the lists as they are while editing', async () => {
      await legacy({ editorEmails: ['e@example.com'] });
      await assertSucceeds(update(chairman, { title: 'maintained', editorEmails: ['e@example.com'] }));
    });

    describe('only a document the steward can already read', () => {
      // Nobody can read an unpublished author-less document just for being Public any more, so a steward cannot maintain one either, unless the
      // document names them (viewerEmails) or lists them as an editor.
      it('denies an unpublished Public legacy draft (a steward cannot read it)', async () => {
        await legacyDraft();
        await assertFails(getDoc(doc(as(chairman), PATH)));
        await assertFails(update(chairman, { title: 'maintained' }));
        await assertFails(remove(chairman));
      });

      it('allows an unpublished legacy draft that names the steward by email', async () => {
        await legacyDraft({ viewerEmails: [chairman.email] });
        await assertSucceeds(update(chairman, { title: 'maintained', viewerEmails: [chairman.email] }));
      });

      it('denies a Confidential legacy draft (a steward cannot read it)', async () => {
        await legacyDraft({ confidentiality: 'Confidential' });
        await assertFails(getDoc(doc(as(chairman), PATH)));
        await assertFails(update(chairman, { title: 'maintained' }));
      });

      it("allows a published Confidential legacy document once the steward's role is in `viewers`", async () => {
        await legacy({ confidentiality: 'Confidential', viewers: ['Chairman'] });
        await assertSucceeds(update(chairman, { title: 'maintained' }));
      });

      it('does not let a `viewers` role open a Confidential legacy DRAFT', async () => {
        await legacyDraft({ confidentiality: 'Confidential', viewers: ['Chairman'] });
        await assertFails(getDoc(doc(as(chairman), PATH)));
        await assertFails(update(chairman, { title: 'maintained' }));
      });

      it('denies a published Confidential legacy document before declassifyAt, and allows it after', async () => {
        await seedDocument(getEnv(), { authorEmail: undefined, confidentiality: 'Confidential', declassifyAt: FUTURE });
        await assertFails(update(chairman, { title: 'maintained' }));
        await seedDocument(getEnv(), { authorEmail: undefined, confidentiality: 'Confidential', declassifyAt: PAST });
        await assertSucceeds(update(chairman, { title: 'maintained' }));
      });
    });

    describe('delete', () => {
      it.each(LEADERSHIP_ROLES)('lets the %s delete a published legacy document', async (role) => {
        await legacy();
        await assertSucceeds(remove(leadership[role]));
      });

      it('denies everyone else on a legacy document', async () => {
        await legacy();
        await assertFails(remove(member));
        await assertFails(remove(electoralChairman));
        await assertFails(remove(noRole));
        await assertFails(remove(undefined));
      });

      it('denies a steward on a Confidential legacy document it cannot read (isLegacySteward() carries the read condition into delete too)', async () => {
        await legacy({ confidentiality: 'Confidential' });
        await assertFails(remove(chairman));
      });

      it('denies a steward on a document that has an owner', async () => {
        await seedDocument(getEnv());
        await assertFails(remove(chairman));
      });
    });
  });

  describe('delete', () => {
    it('allows the author', async () => {
      await seedDocument(getEnv());
      await assertSucceeds(remove(author));
    });

    it('allows the author to delete a published Confidential document', async () => {
      await seedDocument(getEnv(), { published: true, confidentiality: 'Confidential' });
      await assertSucceeds(remove(author));
    });

    it.each<[string, DocData]>([
      ['a manager named by email', GRANT_MANAGER_EMAIL],
      ['a manager named by role', GRANT_MANAGER_ROLE],
    ])('allows %s', async (_label, grant) => {
      await seedDocument(getEnv(), grant);
      await assertSucceeds(remove(collaborator));
    });

    it.each<[string, DocData]>([
      ['an editor named by email', GRANT_EDITOR_EMAIL],
      ['an editor named by role', GRANT_EDITOR_ROLE],
      ['a viewer named by email', { viewerEmails: [stranger.email] }],
      ['a viewer named by role', { viewers: ['FinancialCommittee'] }],
    ])('denies %s', async (_label, grant) => {
      await seedDocument(getEnv(), grant);
      await assertFails(remove(collaborator));
    });

    it('denies a stranger, an account with no roles, council leadership and a signed-out visitor on an owned document', async () => {
      await seedDocument(getEnv());
      await assertFails(remove(stranger));
      await assertFails(remove(noRole));
      await assertFails(remove(chairman));
      await assertFails(remove(undefined));
      expect((await getDoc(doc(as(author), PATH))).exists()).toBe(true);
    });
  });

  // The root account (ROOT_ACCOUNT_UID) is a manager of every document that is published and Public, and of nothing else. `root` carries no roles
  // claim, so none of these can pass on a role; only its uid is what the rules know.
  describe('root account', () => {
    // Whether the document is stored, asked with the rules out of the way: a read through them of one that is gone (or that nobody here may read) is
    // an error, which says nothing about whether the write before it did anything.
    const stored = async () => {
      let exists = false;
      // withSecurityRulesDisabled resolves to nothing, so the answer is carried out in a variable.
      await getEnv().withSecurityRulesDisabled(async (ctx) => {
        exists = (await getDoc(doc(db(ctx), PATH))).exists();
      });
      return exists;
    };

    describe('on a published Public document it did not write and is not listed on', () => {
      it('may edit it', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(root, { title: 'edited by root' }));
      });

      it('may edit an unowned one, which no role-less account could otherwise', async () => {
        await seedDocument(getEnv(), { authorEmail: undefined });
        await assertSucceeds(update(root, { title: 'edited by root' }));
      });

      it('may change every collaborator list', async () => {
        for (const list of COLLABORATOR_LISTS) {
          await getEnv().clearFirestore();
          await seedDocument(getEnv());
          await assertSucceeds(update(root, { [list]: ['someone-new'] }));
        }
      });

      it('may delete it', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(remove(root));
        expect(await stored()).toBe(false);
      });

      it('may stamp a lastEditedBy naming itself, as every save from the manage page does', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(root, { title: 'edited by root', lastEditedBy: { email: root.email, uid: root.uid } }));
      });

      it('may not hand the document on: it is not the author, so authorEmail stays', async () => {
        await seedDocument(getEnv());
        await assertFails(update(root, { authorEmail: root.email }));
        await assertFails(update(root, { authorEmail: 'someone-else@example.com' }));
      });

      it('may not rename it: a rename creates the document anew, and a create must carry the caller’s own address as author', async () => {
        // Even a root that holds a role (so hasAnyRole() is no obstacle) cannot create under the author's address, which is what a rename would.
        const provisioned: TestUser = { ...root, roles: ['Chairman'] };
        await assertFails(create(provisioned, docData({ idNumber: '002' }), `${DOC_PREFIX}第002號`));
      });

      it('is still held to a truthful lastEditedBy and to the ID matching the key', async () => {
        await seedDocument(getEnv());
        await assertFails(update(root, { lastEditedBy: { email: 'someone-else@example.com', uid: root.uid } }));
        await assertFails(update(root, { lastEditedBy: { email: root.email, uid: 'uid-someone-else' } }));
        await assertFails(update(root, { idNumber: '999' }));
      });

      // NOTE (possible rules issue): like an editor, root may change `published` and `confidentiality`, and the rule judges the document as it
      // is stored. So root can retract a document or make it Confidential, and the draft it has just made is then one it has no hold on (the
      // author, and anyone the lists name, still do). Pinned as it is today; the manage page offers 撤回公文 to root all the same.
      it('NOTE: may retract the document, and then has no hold on the draft it made', async () => {
        await seedDocument(getEnv());
        await assertSucceeds(update(root, { published: false }));
        await assertFails(getDoc(doc(as(root), PATH)));
        await assertFails(update(root, { published: true }));
        await assertFails(remove(root));
      });
    });

    describe('has no hold on a document that is not published and Public', () => {
      it.each<[string, DocData]>([
        ['an unpublished draft', { published: false }],
        ['a draft that has no published field at all', { published: undefined }],
        ['a published Confidential document', { confidentiality: 'Confidential' }],
        ['a published Confidential document already past its declassifyAt', { confidentiality: 'Confidential', declassifyAt: PAST }],
        ['a published Confidential document that names root’s email as a viewer', { confidentiality: 'Confidential', viewerEmails: [root.email] }],
        ['an unpublished Confidential document', { published: false, confidentiality: 'Confidential' }],
        ['an unowned draft', { authorEmail: undefined, published: false }],
      ])('denies editing, re-permissioning and deleting %s', async (_label, data) => {
        await seedDocument(getEnv(), data);
        await assertFails(update(root, { title: 'edited by root' }));
        await assertFails(update(root, { editorEmails: ['someone-new'] }));
        await assertFails(remove(root));
        expect(await stored()).toBe(true);
      });

      it('cannot read a draft either', async () => {
        await seedDocument(getEnv(), { published: false });
        await assertFails(getDoc(doc(as(root), PATH)));
      });
    });

    it('is its uid and nothing else: the same address, every leadership role and every collaborator grant earn a stranger nothing', async () => {
      const lookalike: TestUser = { uid: 'uid-root-lookalike', email: root.email, roles: [...LEADERSHIP_ROLES] };
      await seedDocument(getEnv());
      await assertFails(update(lookalike, { title: 'edited' }));
      await assertFails(update(lookalike, { editorEmails: ['someone-new'] }));
      await assertFails(remove(lookalike));
    });

    it('gives nothing to a signed-out visitor', async () => {
      await seedDocument(getEnv());
      await assertFails(update(undefined, { title: 'edited' }));
      await assertFails(remove(undefined));
    });

    it('does not reach the rest of the project: legislation and settings are as closed to it as to any role-less account', async () => {
      await seed(getEnv(), 'legislation/CO001', { title: 'law' });
      await seed(getEnv(), 'settings/mailingList', { emails: [] });
      await assertFails(setDoc(doc(as(root), 'legislation/CO001'), { title: 'rewritten' }));
      await assertFails(getDoc(doc(as(root), 'settings/mailingList')));
    });
  });
});
