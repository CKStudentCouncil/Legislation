import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  LEADERSHIP_ROLES,
  anonymous,
  asUser,
  db,
  electoralChairman,
  leadership,
  member,
  noRole,
  seed,
  useRulesEnv,
  userWithRoles,
  type TestUser,
} from './helpers';

const LAW = 'legislation/law-1';
const STAMP_VERSION = 'legislation/_listing/state/version';
const STAMP_CONTENT = 'legislation/_listing/state/content';
const LAW_HISTORY = 'legislation/law-1/historyContent/clause-1';

describe('legislation/** rules', () => {
  const getEnv = useRulesEnv();

  async function seedLaw() {
    const env = getEnv();
    await seed(env, LAW, { title: 'a law', category: 'Constitution', content: [] });
    await seed(env, STAMP_VERSION, { version: 1 });
    await seed(env, STAMP_CONTENT, { version: 1 });
    await seed(env, LAW_HISTORY, { text: 'old clause' });
  }

  describe('reading', () => {
    it('lets a signed-out visitor get and list laws (SSR, search snapshots and the MCP server rely on it)', async () => {
      await seedLaw();
      const ctx = anonymous(getEnv());
      const snap = await assertSucceeds(getDoc(doc(db(ctx), LAW)));
      expect(snap.exists()).toBe(true);
      const list = await assertSucceeds(getDocs(collection(db(ctx), 'legislation')));
      expect(list.docs.map((d) => d.id)).toContain('law-1');
    });

    it('lets a signed-out visitor read the listing and content stamps under legislation/_listing/state', async () => {
      await seedLaw();
      const ctx = anonymous(getEnv());
      await assertSucceeds(getDoc(doc(db(ctx), STAMP_VERSION)));
      await assertSucceeds(getDoc(doc(db(ctx), STAMP_CONTENT)));
    });

    it("lets a signed-out visitor read a law's historyContent subcollection", async () => {
      await seedLaw();
      await assertSucceeds(getDoc(doc(db(anonymous(getEnv())), LAW_HISTORY)));
    });

    it('answers a get of a law that does not exist (a missing stamp means "never changed")', async () => {
      const snap = await assertSucceeds(getDoc(doc(db(anonymous(getEnv())), STAMP_VERSION)));
      expect(snap.exists()).toBe(false);
    });
  });

  describe('writing without leadership', () => {
    it('denies a signed-out visitor every write, including the stamps', async () => {
      await seedLaw();
      const ctx = anonymous(getEnv());
      await assertFails(setDoc(doc(db(ctx), 'legislation/new-law'), { title: 'x' }));
      await assertFails(updateDoc(doc(db(ctx), LAW), { title: 'changed' }));
      await assertFails(deleteDoc(doc(db(ctx), LAW)));
      await assertFails(setDoc(doc(db(ctx), STAMP_VERSION), { version: 2 }));
      await assertFails(setDoc(doc(db(ctx), STAMP_CONTENT), { version: 2 }));
    });

    const others: Array<[string, TestUser]> = [
      ['an ordinary council member', member],
      ['an account with no roles claim', noRole],
      ['the ElectoralCommitteeChairman', electoralChairman],
      ['the ViceChairman', userWithRoles('vice-chairman', 'ViceChairman')],
      ['a user with an empty roles list', { uid: 'uid-empty', email: 'empty@example.com', roles: [] }],
      // `'Chairman' in 'Chairman'` is a type error in rules, which evaluates to deny.
      ['a user whose roles claim is a string, not a list', { uid: 'uid-string', email: 'string@example.com', roles: 'Chairman' }],
    ];
    it.each(others)('denies create, update and delete to %s', async (_label, user) => {
      await seedLaw();
      const ctx = asUser(getEnv(), user);
      await assertFails(setDoc(doc(db(ctx), 'legislation/new-law'), { title: 'x' }));
      await assertFails(updateDoc(doc(db(ctx), LAW), { title: 'changed' }));
      await assertFails(deleteDoc(doc(db(ctx), LAW)));
      await assertFails(setDoc(doc(db(ctx), STAMP_VERSION), { version: 2 }));
    });

    it('still lets them read', async () => {
      await seedLaw();
      await assertSucceeds(getDoc(doc(db(asUser(getEnv(), electoralChairman)), LAW)));
    });
  });

  describe('writing with leadership', () => {
    it('covers exactly the four leadership roles', () => {
      expect([...LEADERSHIP_ROLES].sort()).toEqual(['Chairman', 'DeputySpeaker', 'JudicialCommitteeChairman', 'Speaker']);
    });

    it.each(LEADERSHIP_ROLES)('lets the %s create, update and delete a law', async (role) => {
      await seedLaw();
      const ctx = asUser(getEnv(), leadership[role]);
      await assertSucceeds(setDoc(doc(db(ctx), 'legislation/new-law'), { title: 'x' }));
      await assertSucceeds(updateDoc(doc(db(ctx), LAW), { title: 'changed' }));
      await assertSucceeds(deleteDoc(doc(db(ctx), LAW)));
    });

    it.each(LEADERSHIP_ROLES)('lets the %s write the historyContent subcollection and the stamps (the rule is recursive)', async (role) => {
      await seedLaw();
      const ctx = asUser(getEnv(), leadership[role]);
      await assertSucceeds(setDoc(doc(db(ctx), 'legislation/law-1/historyContent/clause-2'), { text: 'x' }));
      await assertSucceeds(setDoc(doc(db(ctx), STAMP_VERSION), { version: 2 }));
    });

    it('accepts a leader who holds several roles, one of them a leadership role', async () => {
      await seedLaw();
      const ctx = asUser(getEnv(), userWithRoles('many', 'InfoTechDivision', 'Speaker', 'FinancialCommittee'));
      await assertSucceeds(updateDoc(doc(db(ctx), LAW), { title: 'changed' }));
    });
  });
});
