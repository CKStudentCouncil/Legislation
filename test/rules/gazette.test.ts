import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { describe, it } from 'vitest';
import { anonymous, asUser, chairman, db, member, seed, useRulesEnv, type TestUser } from './helpers';

describe('the gazette', () => {
  const getEnv = useRulesEnv();
  const as = (user: TestUser | undefined) => db(user ? asUser(getEnv(), user) : anonymous(getEnv()));

  const everyone: Array<[string, TestUser | undefined]> = [
    ['the Chairman', chairman],
    ['a member', member],
    ['a signed-out visitor', undefined],
  ];

  it.each(everyone)('lets %s read an issue and the archive, and write neither', async (_label, user) => {
    await seed(getEnv(), 'gazettes/2026-11', { period: '2026-11', laws: [], documents: [] });

    await assertSucceeds(getDoc(doc(as(user), 'gazettes/2026-11')));
    await assertSucceeds(getDocs(collection(as(user), 'gazettes')));
    await assertFails(setDoc(doc(as(user), 'gazettes/2026-12'), { period: '2026-12' }));
    await assertFails(updateDoc(doc(as(user), 'gazettes/2026-11'), { documents: [] }));
    await assertFails(deleteDoc(doc(as(user), 'gazettes/2026-11')));
  });

  it.each(everyone)('keeps the list, the mailing and the switches from %s', async (_label, user) => {
    for (const path of ['gazetteSubscribers/s1', 'gazetteDeliveries/2026-12', 'gazetteMeta/config']) {
      await seed(getEnv(), path, { email: 'reader@example.test', token: 't' });

      await assertFails(getDoc(doc(as(user), path)));
      await assertFails(getDocs(collection(as(user), path.split('/')[0]!)));
      await assertFails(setDoc(doc(as(user), path), { paused: true }));
      await assertFails(deleteDoc(doc(as(user), path)));
    }
  });
});
