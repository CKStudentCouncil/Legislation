import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { describe, expect, it, vi } from 'vitest';
import { backfillJudicialShare } from '../src/judicial-share';
import { fakeCollection } from './helpers/fake-collection';

const ROOT_ACCOUNT_UID = '5MK7Kr4O9GVg76lHCsy6ex45kP03';
const ROLE = 'JudicialCommittee';

function useCollection(initial: Record<string, Record<string, unknown>>) {
  const fake = fakeCollection(initial);
  const db = getFirestore();
  vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
    if (name !== 'documents') throw new Error(`unexpected collection ${name}`);
    return fake.collection;
  }) as any);
  vi.spyOn(db, 'batch').mockImplementation((() => fake.batch()) as any);
  return fake;
}

const at = (iso: string) => Timestamp.fromDate(new Date(iso));
const corpus = () => ({
  政判字第1號: { type: 'CourtVerdict', createdAt: at('2026-09-01T00:00:00Z') },
  政判字第2號: { type: 'CourtVerdict', createdAt: at('2026-12-20T00:00:00Z') },
  政判字第3號: { type: 'CourtNotification' },
  政判字第4號: { type: 'CourtVerdict', createdAt: at('2026-09-02T00:00:00Z'), editorRoles: [ROLE] },
  建班主令字第1號: { type: 'Order', createdAt: at('2026-09-01T00:00:00Z') },
});
const run = (data: unknown) => (backfillJudicialShare as any).run({ auth: { uid: ROOT_ACCOUNT_UID, token: {} }, data });

describe('backfillJudicialShare', () => {
  it('without createdBefore, shares every unshared Judicial Committee document and skips none by time', async () => {
    useCollection(corpus());
    const out = await run({});
    expect(out).toMatchObject({ dryRun: true, scanned: 4, changed: 3, createdBefore: null, skippedByTimeCount: 0, skippedByTime: [] });
  });

  it('with createdBefore, writes only the earlier documents and lists the later and the undated ones it skipped', async () => {
    const fake = useCollection(corpus());
    const out = await run({ dryRun: false, createdBefore: '2026-12-10T00:00:00+08:00' });
    expect(out).toMatchObject({ dryRun: false, changed: 1, updated: 1, createdBefore: '2026-12-09T16:00:00.000Z', skippedByTimeCount: 2 });
    expect(out.changes).toEqual([{ id: '政判字第1號', type: 'CourtVerdict' }]);
    expect(out.skippedByTime).toEqual([
      { id: '政判字第2號', type: 'CourtVerdict', createdAt: '2026-12-20T00:00:00.000Z' },
      { id: '政判字第3號', type: 'CourtNotification', createdAt: null },
    ]);
    expect(fake.log.batches.flat().map((b) => b.id)).toEqual(['政判字第1號']);
  });

  it('does not list an excluded document as skipped by time', async () => {
    useCollection(corpus());
    const out = await run({ createdBefore: '2026-12-10T00:00:00Z', excludeIds: ['政判字第2號'] });
    expect(out).toMatchObject({ excluded: 1, skippedByTimeCount: 1 });
    expect(out.skippedByTime.map((d: { id: string }) => d.id)).toEqual(['政判字第3號']);
  });

  it('refuses a createdBefore that is not a date-time string', async () => {
    useCollection(corpus());
    for (const createdBefore of ['not a date', 123, null]) {
      await expect(run({ createdBefore })).rejects.toMatchObject({ code: 'invalid-argument' });
    }
  });
});
