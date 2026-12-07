import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  DOC_ID,
  LEADERSHIP_ROLES,
  anonymous,
  asUser,
  author,
  chairman,
  deputySpeaker,
  db,
  electoralChairman,
  judicialChairman,
  leadership,
  member,
  noRole,
  seed,
  seedDocument,
  speaker,
  useRulesEnv,
  type TestUser,
} from './helpers';

describe('documents/*/history, settings/* and amendmentRequests/*', () => {
  const getEnv = useRulesEnv();
  const as = (user: TestUser | undefined) => db(user ? asUser(getEnv(), user) : anonymous(getEnv()));

  describe('documents/{id}/history/{versionId}: written only by the history trigger (Admin SDK)', () => {
    const HISTORY = `documents/${DOC_ID}/history/v1`;

    async function seedHistory() {
      await seedDocument(getEnv());
      await seed(getEnv(), HISTORY, { editedAt: 1, title: 'old title' });
    }

    const everyone: Array<[string, TestUser | undefined]> = [
      ['the Chairman', chairman],
      ['the Speaker', speaker],
      ["the document's author", author],
      ['an ordinary member', member],
      ['an account with no roles', noRole],
      ['a signed-out visitor', undefined],
    ];

    it.each(everyone)('denies %s every read, get and list alike', async (_label, user) => {
      await seedHistory();
      await assertFails(getDoc(doc(as(user), HISTORY)));
      await assertFails(getDocs(collection(as(user), `documents/${DOC_ID}/history`)));
    });

    it.each(everyone)('denies %s every write: create, update and delete', async (_label, user) => {
      await seedHistory();
      await assertFails(setDoc(doc(as(user), `documents/${DOC_ID}/history/v2`), { title: 'forged entry' }));
      await assertFails(updateDoc(doc(as(user), HISTORY), { title: 'rewritten' }));
      await assertFails(deleteDoc(doc(as(user), HISTORY)));
    });

    it("is not opened by the parent document's rules, even for someone who can read and edit the parent", async () => {
      await seedHistory();
      await assertSucceeds(getDoc(doc(as(author), `documents/${DOC_ID}`)));
      await assertSucceeds(updateDoc(doc(as(author), `documents/${DOC_ID}`), { title: 'edited' }));
      await assertFails(getDoc(doc(as(author), HISTORY)));
    });

    it('leaves the history alone when its parent document is deleted (the audit trail)', async () => {
      await seedHistory();
      await assertSucceeds(deleteDoc(doc(as(author), `documents/${DOC_ID}`)));
      await getEnv().withSecurityRulesDisabled(async (ctx) => {
        expect((await getDoc(doc(db(ctx), HISTORY))).exists()).toBe(true);
      });
    });
  });

  describe('default deny', () => {
    it('denies reading and writing a collection no rule mentions, even to the Chairman', async () => {
      await seed(getEnv(), 'unlisted/thing', { a: 1 });
      await assertFails(getDoc(doc(as(chairman), 'unlisted/thing')));
      await assertFails(setDoc(doc(as(chairman), 'unlisted/other'), { a: 1 }));
      await assertFails(getDoc(doc(as(undefined), 'unlisted/thing')));
    });

    it('denies a subcollection of documents other than history', async () => {
      await seedDocument(getEnv());
      await seed(getEnv(), `documents/${DOC_ID}/notes/n1`, { a: 1 });
      await assertFails(getDoc(doc(as(author), `documents/${DOC_ID}/notes/n1`)));
      await assertFails(setDoc(doc(as(author), `documents/${DOC_ID}/notes/n2`), { a: 1 }));
    });
  });

  describe('settings/mailingList', () => {
    const MAILING_LIST = 'settings/mailingList';

    it.each(LEADERSHIP_ROLES)('can be read by the %s', async (role) => {
      await seed(getEnv(), MAILING_LIST, { entries: [] });
      await assertSucceeds(getDoc(doc(as(leadership[role]), MAILING_LIST)));
    });

    it.each<[string, TestUser | undefined]>([
      ['the ElectoralCommitteeChairman', electoralChairman],
      ['an ordinary member', member],
      ['an account with no roles', noRole],
      ['a signed-out visitor', undefined],
    ])('cannot be read by %s', async (_label, user) => {
      await seed(getEnv(), MAILING_LIST, { entries: [] });
      await assertFails(getDoc(doc(as(user), MAILING_LIST)));
    });

    // The four roles that may read the list may also save it. The JudicialCommitteeChairman used to be able to open the page and not save it.
    it.each(LEADERSHIP_ROLES)('can be written by the %s (create, update and delete)', async (role) => {
      const user = leadership[role];
      await assertSucceeds(setDoc(doc(as(user), MAILING_LIST), { entries: [] }));
      await assertSucceeds(updateDoc(doc(as(user), MAILING_LIST), { entries: ['a@example.com'] }));
      await assertSucceeds(deleteDoc(doc(as(user), MAILING_LIST)));
    });

    it.each<[string, TestUser | undefined]>([
      ['the ElectoralCommitteeChairman', electoralChairman],
      ['an ordinary member', member],
      ['an account with no roles claim', noRole],
      ['a signed-out visitor', undefined],
    ])('cannot be written by %s', async (_label, user) => {
      await seed(getEnv(), MAILING_LIST, { entries: [] });
      await assertFails(setDoc(doc(as(user), MAILING_LIST), { entries: ['a@example.com'] }));
      await assertFails(updateDoc(doc(as(user), MAILING_LIST), { entries: ['a@example.com'] }));
      await assertFails(deleteDoc(doc(as(user), MAILING_LIST)));
    });
  });

  describe('every other settings document (settings/cache, the sitemap ID cache)', () => {
    const CACHE = 'settings/cache';

    it('is unreadable by every client, the Chairman included (Cloud Functions read it through the Admin SDK)', async () => {
      await seed(getEnv(), CACHE, { ids: [] });
      for (const user of [chairman, speaker, deputySpeaker, judicialChairman, electoralChairman, member, noRole, undefined]) {
        await assertFails(getDoc(doc(as(user), CACHE)));
      }
    });

    it.each<[string, TestUser]>([
      ['the Chairman', chairman],
      ['the Speaker', speaker],
      ['the DeputySpeaker', deputySpeaker],
    ])('can be written by %s (create, update and delete)', async (_label, user) => {
      await assertSucceeds(setDoc(doc(as(user), CACHE), { ids: [] }));
      await assertSucceeds(updateDoc(doc(as(user), CACHE), { ids: ['x'] }));
      await assertSucceeds(deleteDoc(doc(as(user), CACHE)));
    });

    it('can be written by those three at any depth below settings/', async () => {
      await assertSucceeds(setDoc(doc(as(chairman), 'settings/deeper/nested/doc'), { a: 1 }));
    });

    it.each<[string, TestUser | undefined]>([
      ['the JudicialCommitteeChairman', judicialChairman],
      ['the ElectoralCommitteeChairman', electoralChairman],
      ['an ordinary member', member],
      ['an account with no roles claim', noRole],
      ['a signed-out visitor', undefined],
    ])('cannot be written by %s', async (_label, user) => {
      await seed(getEnv(), CACHE, { ids: [] });
      await assertFails(setDoc(doc(as(user), 'settings/other'), { a: 1 }));
      await assertFails(updateDoc(doc(as(user), CACHE), { ids: ['x'] }));
      await assertFails(deleteDoc(doc(as(user), CACHE)));
    });
  });

  describe('amendmentRequests/{id}', () => {
    const REQUEST = 'amendmentRequests/req-1';
    const REVIEW_STATE = { draft: { title: 'work in progress' }, notes: 'looks fine' };

    const seedRequest = (categoryId: string | undefined) =>
      seed(getEnv(), REQUEST, {
        ...(categoryId === undefined ? {} : { categoryId }),
        petitionerEmail: 'petitioner@example.com',
        status: 'pending',
        reviewState: { draft: { title: 'before' } },
      });

    const REVIEWERS: Array<[string, TestUser]> = [
      ['Chairman', chairman],
      ['Speaker', speaker],
      ['DeputySpeaker', deputySpeaker],
      ['JudicialCommitteeChairman', judicialChairman],
      ['ElectoralCommitteeChairman', electoralChairman],
    ];

    describe('read', () => {
      it.each(REVIEWERS)('can be read by the %s', async (_label, user) => {
        await seedRequest('StudentCouncilOrder');
        await assertSucceeds(getDoc(doc(as(user), REQUEST)));
        await assertSucceeds(getDocs(collection(as(user), 'amendmentRequests')));
      });

      it.each<[string, TestUser | undefined]>([
        ['an ordinary member', member],
        ['an account with no roles claim', noRole],
        ['a signed-out visitor', undefined],
      ])("cannot be read by %s (it holds the petitioner's name, email and uid)", async (_label, user) => {
        await seedRequest('StudentCouncilOrder');
        await assertFails(getDoc(doc(as(user), REQUEST)));
        await assertFails(getDocs(collection(as(user), 'amendmentRequests')));
      });
    });

    describe('create and delete', () => {
      it.each<[string, TestUser | undefined]>([...REVIEWERS, ['an ordinary member', member], ['a signed-out visitor', undefined]])(
        'are denied to %s (only Cloud Functions create or delete a request)',
        async (_label, user) => {
          await seedRequest('StudentCouncilOrder');
          await assertFails(setDoc(doc(as(user), 'amendmentRequests/req-new'), { categoryId: 'StudentCouncilOrder', reviewState: {} }));
          await assertFails(deleteDoc(doc(as(user), REQUEST)));
        },
      );
    });

    describe("update: only the category's approver may save reviewState", () => {
      // category -> the one role that may write it (mirrors getApproverRoleForCategory in functions/src/amendments.ts).
      const APPROVERS: Array<[string | undefined, string]> = [
        ['StudentCouncilOrder', 'Speaker'],
        ['JudicialCommitteeOrder', 'JudicialCommitteeChairman'],
        ['VotingCommitteeOrder', 'ElectoralCommitteeChairman'],
        // Everything else falls to the Chairman: the other LegislationCategory keys, an unknown key and a missing categoryId.
        ['Constitution', 'Chairman'],
        ['Chairman', 'Chairman'],
        ['ExecutiveDepartment', 'Chairman'],
        ['StudentCouncil', 'Chairman'],
        ['JudicialCommittee', 'Chairman'],
        ['ExecutiveOrder', 'Chairman'],
        ['NoSuchCategory', 'Chairman'],
        [undefined, 'Chairman'],
      ];

      it.each(APPROVERS)('for category %s, exactly the %s may write reviewState, and no other reviewer may', async (category, approver) => {
        for (const [role, user] of REVIEWERS) {
          await getEnv().clearFirestore();
          await seedRequest(category);
          const write = updateDoc(doc(as(user), REQUEST), { reviewState: REVIEW_STATE });
          await (role === approver ? assertSucceeds(write) : assertFails(write));
        }
      });

      it('never lets the DeputySpeaker write a request, whatever its category', async () => {
        for (const [category] of APPROVERS) {
          await getEnv().clearFirestore();
          await seedRequest(category);
          await assertFails(updateDoc(doc(as(deputySpeaker), REQUEST), { reviewState: REVIEW_STATE }));
        }
      });

      it('denies an ordinary member, an account with no roles, and a signed-out visitor', async () => {
        await seedRequest('Constitution');
        await assertFails(updateDoc(doc(as(member), REQUEST), { reviewState: REVIEW_STATE }));
        await assertFails(updateDoc(doc(as(noRole), REQUEST), { reviewState: REVIEW_STATE }));
        await assertFails(updateDoc(doc(as(undefined), REQUEST), { reviewState: REVIEW_STATE }));
      });

      it('lets the approver replace reviewState wholesale, including the draft document it carries', async () => {
        await seedRequest('StudentCouncilOrder');
        await assertSucceeds(setDoc(doc(as(speaker), REQUEST), { reviewState: REVIEW_STATE }, { merge: true }));
        await assertSucceeds(updateDoc(doc(as(speaker), REQUEST), { 'reviewState.notes': 'edited' }));
      });

      it.each<[string, Record<string, unknown>]>([
        ['status', { status: 'approved' }],
        ['categoryId (the field the approver is judged by)', { categoryId: 'Constitution' }],
        ['petitionerEmail', { petitionerEmail: 'someone-else@example.com' }],
        ['a brand-new field', { extra: true }],
        ['reviewState together with status', { reviewState: REVIEW_STATE, status: 'approved' }],
        ['reviewState together with a new field', { reviewState: REVIEW_STATE, extra: true }],
      ])('denies the approver changing %s', async (_label, changes) => {
        await seedRequest('StudentCouncilOrder');
        await assertFails(updateDoc(doc(as(speaker), REQUEST), changes));
      });

      it('denies the approver removing a key other than reviewState', async () => {
        await seedRequest('StudentCouncilOrder');
        await assertFails(setDoc(doc(as(speaker), REQUEST), { categoryId: 'StudentCouncilOrder', reviewState: REVIEW_STATE, status: 'pending' }));
      });
    });
  });
});
