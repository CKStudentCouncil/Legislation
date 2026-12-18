import { getFirestore } from 'firebase-admin/firestore';
import { describe, expect, it, vi } from 'vitest';
import { backfillLawsuitRoots, onlyLawsuitRootChanged, resolve, rootOf, threadDocument } from '../src/lawsuits';
import { walk, type PublicDocument } from '../src/mcp/data';
import { DELETED, fakeCollection, writeEvent } from './helpers/fake-collection';

vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn(), write: vi.fn() }));

const ROOT_ACCOUNT_UID = '5MK7Kr4O9GVg76lHCsy6ex45kP03';

interface TestNode {
  prosecutionId?: unknown;
  type?: unknown;
  lawsuitRoot?: unknown;
}

/** A Graph over plain objects; `followed` is derived from them unless given. Counts the reads. */
function graphOf(nodes: Record<string, TestNode>, followed?: Set<string>) {
  const reads: string[] = [];
  const pointedAt = followed ?? new Set(Object.values(nodes).map((n) => n.prosecutionId as string));
  return {
    reads,
    node: async (id: string) => {
      reads.push(id);
      return Object.prototype.hasOwnProperty.call(nodes, id) ? nodes[id] : null;
    },
    followed: async (id: string) => pointedAt.has(id),
  };
}

describe('resolve', () => {
  it('is the key itself when it names no document', async () => {
    expect(await resolve(graphOf({}), '確字第1號')).toBe('確字第1號');
  });

  it('is the key of a document that points nowhere', async () => {
    expect(await resolve(graphOf({ 政字第3號: {} }), '政字第3號')).toBe('政字第3號');
    expect(await resolve(graphOf({ 政字第3號: { prosecutionId: '' } }), '政字第3號')).toBe('政字第3號');
  });

  it('follows a chain through all three kinds of key: verdict -> 上字 -> 啟字 -> first-instance case number', async () => {
    const graph = graphOf({
      政判字第9號: { prosecutionId: '上字第2號', type: 'CourtVerdict' },
      上字第2號: { prosecutionId: '政字第3號', type: 'CourtAppeals' },
      政字第3號: { prosecutionId: '確字第1號', type: 'CourtProsecutions' },
    });
    for (const key of ['政判字第9號', '上字第2號', '政字第3號', '確字第1號']) expect(await resolve(graph, key)).toBe('確字第1號');
  });

  it('follows through a 上字 that points at another 上字', async () => {
    const graph = graphOf({
      上字第3號: { prosecutionId: '上字第2號' },
      上字第2號: { prosecutionId: '政字第1號' },
      政字第1號: { prosecutionId: '確字第1號' },
    });
    expect(await resolve(graph, '上字第3號')).toBe('確字第1號');
  });

  it('ends a cycle at its least key, from every member and from a document leading into it', async () => {
    const graph = graphOf({ b: { prosecutionId: 'c' }, c: { prosecutionId: 'a' }, a: { prosecutionId: 'b' }, entry: { prosecutionId: 'c' } });
    for (const key of ['a', 'b', 'c', 'entry']) expect(await resolve(graph, key)).toBe('a');
  });

  it('a document pointing at itself is its own root', async () => {
    expect(await resolve(graphOf({ x: { prosecutionId: 'x' } }), 'x')).toBe('x');
  });

  it('gives up after MAX_CHAIN (32) hops, answering the 33rd key, and reads at most 32 documents', async () => {
    const nodes: Record<string, TestNode> = {};
    for (let i = 0; i < 100; i++) nodes[`k${i}`] = { prosecutionId: `k${i + 1}` };
    const graph = graphOf(nodes);
    expect(await resolve(graph, 'k0')).toBe('k32');
    expect(graph.reads).toHaveLength(32);
  });

  it('follows a chain of exactly 32 documents to its true end', async () => {
    const nodes: Record<string, TestNode> = {};
    for (let i = 0; i < 31; i++) nodes[`k${i}`] = { prosecutionId: `k${i + 1}` };
    expect(await resolve(graphOf(nodes), 'k0')).toBe('k31');
  });

  it('does not read the graph for a key Firestore could not store (a slash, `.`, `..`, __x__)', async () => {
    for (const key of ['a/b', '.', '..', '__x__', '____']) {
      const graph = graphOf({});
      expect(await resolve(graph, key)).toBe(key);
      expect(graph.reads).toEqual([]);
    }
  });

  it('stops at a pointer that is not a usable key: not a string, empty, or longer than 200 characters', async () => {
    for (const prosecutionId of [5, null, undefined, {}, [], '', 'x'.repeat(201)]) {
      expect(await resolve(graphOf({ a: { prosecutionId } }), 'a')).toBe('a');
    }
    expect(await resolve(graphOf({ a: { prosecutionId: 'x'.repeat(200) } }), 'a')).toBe('x'.repeat(200));
  });

  it('stops at a pointer to a key that cannot name a document, answering that key', async () => {
    expect(await resolve(graphOf({ a: { prosecutionId: 'b/c' } }), 'a')).toBe('b/c');
  });
});

describe('rootOf', () => {
  it('is the end of the chain for a document that points on', async () => {
    const graph = graphOf({ 政判字第9號: { prosecutionId: '上字第2號' }, 上字第2號: { prosecutionId: '確字第1號' } });
    expect(await rootOf(graph, '政判字第9號')).toBe('確字第1號');
  });

  it('is the end of the chain even when that key is no document at all (the case number)', async () => {
    expect(await rootOf(graphOf({ 政字第3號: { prosecutionId: '確字第1號' } }), '政字第3號')).toBe('確字第1號');
  });

  it('is its own key for a 啟字 or 上字 that points nowhere and that nothing points at yet', async () => {
    const lonely = new Set<string>();
    expect(await rootOf(graphOf({ a: { type: 'CourtProsecutions' } }, lonely), 'a')).toBe('a');
    expect(await rootOf(graphOf({ a: { type: 'CourtAppeals' } }, lonely), 'a')).toBe('a');
  });

  it('is its own key for any other document, but only once something points at it', async () => {
    expect(await rootOf(graphOf({ a: { type: 'CourtVerdict' } }, new Set(['a'])), 'a')).toBe('a');
    expect(await rootOf(graphOf({ a: { type: 'Order' } }, new Set(['a'])), 'a')).toBe('a');
    expect(await rootOf(graphOf({ a: { type: 'CourtVerdict' } }, new Set()), 'a')).toBeNull();
    expect(await rootOf(graphOf({ a: { type: 'Order' } }, new Set()), 'a')).toBeNull();
  });

  it('is null for a document that does not exist', async () => {
    expect(await rootOf(graphOf({}), 'gone')).toBeNull();
  });

  it('only a string type counts as a head type', async () => {
    expect(await rootOf(graphOf({ a: { type: 5 } }, new Set()), 'a')).toBeNull();
    expect(await rootOf(graphOf({ a: {} }, new Set()), 'a')).toBeNull();
  });

  it('a 啟字 does not even ask whether anything points at it', async () => {
    const graph = { node: async () => ({ type: 'CourtProsecutions' }), followed: vi.fn(async () => false) };
    expect(await rootOf(graph, 'a')).toBe('a');
    expect(graph.followed).not.toHaveBeenCalled();
  });

  it('is the least key of a cycle for every member, because each is followed by another', async () => {
    const graph = graphOf({ b: { prosecutionId: 'c' }, c: { prosecutionId: 'a' }, a: { prosecutionId: 'b' } });
    for (const key of ['a', 'b', 'c']) expect(await rootOf(graph, key)).toBe('a');
  });
});

describe('onlyLawsuitRootChanged', () => {
  it('is true when lawsuitRoot is the only field that differs', () => {
    expect(onlyLawsuitRootChanged({ a: 1, lawsuitRoot: 'x' }, { a: 1, lawsuitRoot: 'y' })).toBe(true);
  });

  it('is true when lawsuitRoot is added or removed and nothing else changed', () => {
    expect(onlyLawsuitRootChanged({ a: 1 }, { a: 1, lawsuitRoot: 'y' })).toBe(true);
    expect(onlyLawsuitRootChanged({ a: 1, lawsuitRoot: 'y' }, { a: 1 })).toBe(true);
  });

  it('is false when anything else changed too', () => {
    expect(onlyLawsuitRootChanged({ a: 1, lawsuitRoot: 'x' }, { a: 2, lawsuitRoot: 'y' })).toBe(false);
    expect(onlyLawsuitRootChanged({ a: 1 }, { a: 1, b: 2, lawsuitRoot: 'y' })).toBe(false);
    expect(onlyLawsuitRootChanged({ a: 1, b: 2, lawsuitRoot: 'x' }, { a: 1, lawsuitRoot: 'y' })).toBe(false);
  });

  it('is false when lawsuitRoot did not change (including when there is no change at all)', () => {
    expect(onlyLawsuitRootChanged({ a: 1, lawsuitRoot: 'x' }, { a: 1, lawsuitRoot: 'x' })).toBe(false);
    expect(onlyLawsuitRootChanged({ a: 1 }, { a: 1 })).toBe(false);
    expect(onlyLawsuitRootChanged({ a: 1 }, { a: 2 })).toBe(false);
  });

  it('is false for a creation or a deletion', () => {
    expect(onlyLawsuitRootChanged(undefined, { lawsuitRoot: 'x' })).toBe(false);
    expect(onlyLawsuitRootChanged({ lawsuitRoot: 'x' }, undefined)).toBe(false);
    expect(onlyLawsuitRootChanged(undefined, undefined)).toBe(false);
  });

  it('compares nested values deeply and arrays in order', () => {
    expect(onlyLawsuitRootChanged({ n: { a: [1, 2] }, lawsuitRoot: 'x' }, { n: { a: [1, 2] }, lawsuitRoot: 'y' })).toBe(true);
    expect(onlyLawsuitRootChanged({ n: { a: [1, 2] }, lawsuitRoot: 'x' }, { n: { a: [2, 1] }, lawsuitRoot: 'y' })).toBe(false);
  });

  it('ignores key order', () => {
    expect(onlyLawsuitRootChanged({ a: 1, b: 2, lawsuitRoot: 'x' }, { b: 2, a: 1, lawsuitRoot: 'y' })).toBe(true);
  });
});

describe('resolve() (write-time threading) and walk() (the MCP server) are one walk', () => {
  // functions/src/lawsuit-chain.ts is the walk: lawsuits.ts runs it over the live collection (it fills lawsuitRoot at write time), mcp/data.ts over the
  // public snapshot (its fallback for a document with no lawsuitRoot). They used to be two copies, kept alike by this test; it stays as the net
  // under the sharing, and for what the two callers hand the walk.
  const links: Record<string, string> = {
    // a thread of the three kinds of key
    政判字第9號: '上字第2號',
    上字第2號: '政字第3號',
    政字第3號: '確字第1號',
    // an appeal of an appeal
    上字第5號: '上字第4號',
    上字第4號: '政字第7號',
    政字第7號: '確字第2號',
    // a cycle, and a document leading into it
    b: 'c',
    c: 'a',
    a: 'b',
    entry: 'c',
    // a document pointing at itself
    s: 's',
    // bad pointers
    e1: '',
    e2: 'x'.repeat(201),
    e3: 'x'.repeat(200),
    // dangling
    d: '不存在',
    // a pointer Firestore could not hold
    p: 'a/b',
    q: '__r__',
    w: '..',
    // no pointer at all
    none: '',
  };
  for (let i = 0; i < 40; i++) links[`k${i}`] = `k${i + 1}`;

  const byId = new Map(Object.entries(links).map(([id, prosecutionId]) => [id, { id, prosecutionId } as PublicDocument]));
  const graph = graphOf(Object.fromEntries(Object.entries(links).map(([id, prosecutionId]) => [id, { prosecutionId }])));
  const keys = [...Object.keys(links), '確字第1號', '確字第2號', '不存在', 'x'.repeat(201), 'a/b', '..', '__r__', '.', '', 'zzz', 'k40', 'k41'];

  it('answer alike for every key of the corpus and for keys that name nothing', async () => {
    for (const key of keys) {
      expect(await resolve(graph, key), `resolve vs walk for ${JSON.stringify(key)}`).toBe(await walk(byId, key));
    }
  });

  it('spot checks of what they agree on', async () => {
    for (const impl of [(k: string) => resolve(graph, k), async (k: string) => walk(byId, k)]) {
      expect(await impl('政判字第9號')).toBe('確字第1號');
      expect(await impl('上字第5號')).toBe('確字第2號');
      expect(await impl('entry')).toBe('a');
      expect(await impl('s')).toBe('s');
      expect(await impl('e2')).toBe('e2');
      expect(await impl('d')).toBe('不存在');
      expect(await impl('k0')).toBe('k32');
      expect(await impl('k9')).toBe('k40');
    }
  });

  it('a key Firestore cannot store ends the walk in both, even over a corpus that holds a document under it', async () => {
    // canNameDocument() refuses such a key, so it is never looked up: a corpus that has one (Firestore cannot) gets the same answer from both.
    // This used to be a divergence between the two copies; they are one now.
    const odd = new Map([
      ['a/b', { id: 'a/b', prosecutionId: '確字第1號' } as PublicDocument],
      ['x', { id: 'x', prosecutionId: 'a/b' } as PublicDocument],
    ]);
    const oddGraph = graphOf({ 'a/b': { prosecutionId: '確字第1號' }, x: { prosecutionId: 'a/b' } });
    for (const key of ['a/b', 'x']) {
      expect(await resolve(oddGraph, key)).toBe('a/b');
      expect(await walk(odd, key)).toBe('a/b');
    }
  });

  it('DIVERGENCE by design: rootOf() files an ordinary document with no thread under no key; the MCP server files it under its own ID', async () => {
    // lawsuits.ts rootOf() answers null for a document that is not a 啟字/上字 and that nothing points at, so threadDocument stores no
    // lawsuitRoot for it. The MCP findLawsuit() has no such notion (see test/mcp/data.test.ts), so walk() gives its own ID.
    const isolated = graphOf({ 建班主令字第1號: { type: 'Order' } }, new Set());
    expect(await rootOf(isolated, '建班主令字第1號')).toBeNull();
    expect(await walk(new Map([['建班主令字第1號', { id: '建班主令字第1號', prosecutionId: '' } as PublicDocument]]), '建班主令字第1號')).toBe(
      '建班主令字第1號',
    );
  });
});

/* ---------- threadDocument and backfillLawsuitRoots over an in-memory collection ---------- */

function useCollection(initial: Record<string, Record<string, unknown>>, failUpdates: Record<string, number> = {}) {
  const fake = fakeCollection(initial, failUpdates);
  const db = getFirestore();
  vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
    if (name !== 'documents') throw new Error(`unexpected collection ${name}`);
    return fake.collection;
  }) as any);
  vi.spyOn(db, 'batch').mockImplementation((() => fake.batch()) as any);
  return fake;
}

describe('threadDocument', () => {
  it('returns without touching Firestore for an ordinary 公文 that is in no thread', async () => {
    const fake = useCollection({});
    await threadDocument(writeEvent('建班主令字第1號', null, { type: 'Order', subject: 'a' }));
    await threadDocument(writeEvent('建班主令字第1號', { type: 'Order', subject: 'a' }, { type: 'Order', subject: 'b' }));
    await threadDocument(writeEvent('建班主令字第1號', { type: 'Order', subject: 'a' }, null));
    expect(fake.log.gets).toEqual([]);
    expect(fake.log.queries).toEqual([]);
    expect(fake.log.updates).toEqual([]);
  });

  it('returns for an edit of a threaded document that changes neither its pointer, type nor root', async () => {
    const fake = useCollection({});
    const before = { type: 'CourtVerdict', prosecutionId: '上字第2號', lawsuitRoot: '確字第1號', subject: 'a' };
    await threadDocument(writeEvent('政判字第9號', before, { ...before, subject: 'edited' }));
    expect(fake.log.gets).toEqual([]);
    expect(fake.log.queries).toEqual([]);
  });

  it('returns when the event has no snapshot to name a document by', async () => {
    const fake = useCollection({});
    await threadDocument({ data: undefined } as any);
    expect(fake.log.gets).toEqual([]);
  });

  it('files a new 啟字 under the case number it points at (a key that is no document)', async () => {
    const fake = useCollection({ 政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號' } });
    await threadDocument(writeEvent('政字第3號', null, { type: 'CourtProsecutions', prosecutionId: '確字第1號' }));
    expect(fake.log.updates).toEqual([{ id: '政字第3號', patch: { lawsuitRoot: '確字第1號' } }]);
  });

  it('re-files every document whose chain runs through a document that appears', async () => {
    // The verdict was filed before its 上字 existed, so it was a root of its own; creating the 上字 moves it.
    const fake = useCollection({
      政判字第9號: { type: 'CourtVerdict', prosecutionId: '上字第2號', lawsuitRoot: '上字第2號' },
      上字第2號: { type: 'CourtAppeals', prosecutionId: '政字第3號' },
      政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' },
    });
    await threadDocument(writeEvent('上字第2號', null, { type: 'CourtAppeals', prosecutionId: '政字第3號' }));
    expect(fake.store.get('上字第2號')?.lawsuitRoot).toBe('確字第1號');
    expect(fake.store.get('政判字第9號')?.lawsuitRoot).toBe('確字第1號');
    // The 啟字 already carried the right root: not written again.
    expect(fake.log.updates.map((u) => u.id).sort()).toEqual(['政判字第9號', '上字第2號'].sort());
  });

  it('when a document is deleted, the documents that followed it are filed under its key (it names no document now)', async () => {
    const fake = useCollection({
      政判字第9號: { type: 'CourtVerdict', prosecutionId: '上字第2號', lawsuitRoot: '確字第1號' },
      政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' },
    });
    await threadDocument(writeEvent('上字第2號', { type: 'CourtAppeals', prosecutionId: '政字第3號' }, null));
    expect(fake.store.get('政判字第9號')?.lawsuitRoot).toBe('上字第2號');
    expect(fake.log.updates).toEqual([{ id: '政判字第9號', patch: { lawsuitRoot: '上字第2號' } }]);
  });

  it('when a pointer moves, re-files the followers AND the documents it pointed at before and after', async () => {
    const fake = useCollection({
      上字第2號: { type: 'CourtAppeals', prosecutionId: '政字第8號' },
      政判字第9號: { type: 'CourtVerdict', prosecutionId: '上字第2號', lawsuitRoot: '確字第1號' },
      政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' },
      政字第8號: { type: 'CourtProsecutions', prosecutionId: '確字第8號', lawsuitRoot: '確字第8號' },
    });
    await threadDocument(
      writeEvent('上字第2號', { type: 'CourtAppeals', prosecutionId: '政字第3號' }, { type: 'CourtAppeals', prosecutionId: '政字第8號' }),
    );
    expect(fake.store.get('上字第2號')?.lawsuitRoot).toBe('確字第8號');
    expect(fake.store.get('政判字第9號')?.lawsuitRoot).toBe('確字第8號');
    // The 啟字 pointed at before and after are looked at too (already right here).
    expect(fake.log.gets).toEqual(expect.arrayContaining(['政字第3號', '政字第8號']));
    expect(fake.log.updates.map((u) => u.id).sort()).toEqual(['政判字第9號', '上字第2號'].sort());
  });

  it('removes lawsuitRoot (FieldValue.delete) from a document that turns out to be in no thread', async () => {
    const fake = useCollection({ 建班主令字第1號: { type: 'Order', lawsuitRoot: '確字第1號' } });
    await threadDocument(writeEvent('建班主令字第1號', { type: 'Order' }, { type: 'Order', lawsuitRoot: '確字第1號' }));
    expect(fake.log.updates).toEqual([{ id: '建班主令字第1號', patch: { lawsuitRoot: DELETED } }]);
    expect(fake.store.get('建班主令字第1號')).toEqual({ type: 'Order' });
  });

  it('the run fired by its own write finds nothing to change and writes nothing', async () => {
    const fake = useCollection({ 政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' } });
    await threadDocument(
      writeEvent(
        '政字第3號',
        { type: 'CourtProsecutions', prosecutionId: '確字第1號' },
        { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' },
      ),
    );
    expect(fake.log.updates).toEqual([]);
  });

  it('does not look up a pointer that cannot name a document', async () => {
    const fake = useCollection({ x: { type: 'CourtVerdict', prosecutionId: 'a/b' } });
    await threadDocument(writeEvent('x', null, { type: 'CourtVerdict', prosecutionId: 'a/b' }));
    expect(fake.log.gets).not.toContain('a/b');
  });

  it('puts at most 30 values in an `in` query, as Firestore requires', async () => {
    const initial: Record<string, Record<string, unknown>> = { 政字第1號: { type: 'CourtProsecutions', prosecutionId: '確字第1號' } };
    for (let i = 0; i < 65; i++) initial[`d${i}`] = { type: 'CourtVerdict', prosecutionId: '政字第1號' };
    initial.deep = { type: 'CourtVerdict', prosecutionId: 'd0' };
    const fake = useCollection(initial);
    // The 啟字 is edited to point somewhere, so every follower must be found.
    await threadDocument(writeEvent('政字第1號', { type: 'CourtProsecutions' }, { type: 'CourtProsecutions', prosecutionId: '確字第1號' }));
    const inQueries = fake.log.queries.filter((q) => q.op === 'in');
    expect(inQueries.length).toBeGreaterThanOrEqual(3);
    for (const q of inQueries) expect((q.value as string[]).length).toBeLessThanOrEqual(30);
    // ... and the followers' own followers.
    expect(fake.store.get('deep')?.lawsuitRoot).toBe('確字第1號');
    expect(fake.store.get('d64')?.lawsuitRoot).toBe('確字第1號');
  });

  it('asks the followers query for only the fields it needs', async () => {
    const fake = useCollection({ 政字第1號: { type: 'CourtProsecutions' } });
    await threadDocument(writeEvent('政字第1號', null, { type: 'CourtProsecutions' }));
    const follower = fake.log.queries.find((q) => q.op === 'in');
    expect(follower?.fields).toEqual(['prosecutionId', 'type', 'lawsuitRoot']);
  });

  it('a document deleted since it was read (NOT_FOUND, gRPC 5) is skipped; any other write failure is thrown', async () => {
    useCollection({ 政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號' } }, { 政字第3號: 5 });
    await expect(threadDocument(writeEvent('政字第3號', null, { type: 'CourtProsecutions', prosecutionId: '確字第1號' }))).resolves.toBeUndefined();
    vi.restoreAllMocks();
    useCollection({ 政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號' } }, { 政字第3號: 14 });
    await expect(threadDocument(writeEvent('政字第3號', null, { type: 'CourtProsecutions', prosecutionId: '確字第1號' }))).rejects.toMatchObject({
      code: 14,
    });
  });

  it('uses the snapshot ref for the document ID, not the percent-encoded event params', async () => {
    const fake = useCollection({ 政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號' } });
    const event = writeEvent('政字第3號', null, { type: 'CourtProsecutions', prosecutionId: '確字第1號' });
    expect(event.params.docId).toBe(encodeURIComponent('政字第3號'));
    await threadDocument(event);
    expect(fake.log.updates[0].id).toBe('政字第3號');
  });
});

describe('backfillLawsuitRoots', () => {
  const corpus = () => ({
    政判字第9號: { type: 'CourtVerdict', prosecutionId: '上字第2號' },
    上字第2號: { type: 'CourtAppeals', prosecutionId: '政字第3號', lawsuitRoot: '確字第1號' },
    政字第3號: { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' },
    建班主令字第1號: { type: 'Order', lawsuitRoot: 'stale' },
    建班公字第2號: { type: 'Announcement' },
  });
  const run = (data: unknown, uid: string | null = ROOT_ACCOUNT_UID) =>
    (backfillLawsuitRoots as any).run({ auth: uid ? { uid, token: {} } : undefined, data });

  it('is a dry run unless called with { dryRun: false }: it counts and lists what it would change, and writes nothing', async () => {
    const fake = useCollection(corpus());
    for (const data of [undefined, {}, { dryRun: true }, { dryRun: 'false' }, { dryRun: 0 }]) {
      const out = await run(data);
      expect(out.dryRun).toBe(true);
      expect(out.updated).toBe(0);
    }
    const out = await run({});
    expect(out).toEqual({
      dryRun: true,
      scanned: 5,
      threads: 1,
      changed: 2,
      updated: 0,
      changes: [
        { id: '政判字第9號', lawsuitRoot: '確字第1號' },
        { id: '建班主令字第1號', lawsuitRoot: null },
      ],
    });
    expect(fake.log.batches).toEqual([]);
    expect(fake.log.updates).toEqual([]);
  });

  it('writes with { dryRun: false }: sets the roots that are wrong and deletes those that should not be there', async () => {
    const fake = useCollection(corpus());
    const out = await run({ dryRun: false });
    expect(out).toMatchObject({ dryRun: false, scanned: 5, threads: 1, changed: 2, updated: 2 });
    expect(fake.log.batches).toEqual([
      [
        { id: '政判字第9號', patch: { lawsuitRoot: '確字第1號' } },
        { id: '建班主令字第1號', patch: { lawsuitRoot: DELETED } },
      ],
    ]);
    expect(fake.store.get('政判字第9號')?.lawsuitRoot).toBe('確字第1號');
    expect(fake.store.get('建班主令字第1號')).toEqual({ type: 'Order' });
  });

  it('is safe to repeat: a second run changes nothing', async () => {
    useCollection(corpus());
    await run({ dryRun: false });
    const again = await run({ dryRun: false });
    expect(again).toMatchObject({ scanned: 5, threads: 1, changed: 0, updated: 0, changes: [] });
  });

  it('reads only the three fields it needs', async () => {
    const fake = useCollection(corpus());
    await run({});
    expect(fake.log.queries).toEqual([{ field: '*', op: 'all', value: undefined, fields: ['prosecutionId', 'type', 'lawsuitRoot'] }]);
  });

  it('commits in batches of 20', async () => {
    const initial: Record<string, Record<string, unknown>> = {
      政字第1號: { type: 'CourtProsecutions', prosecutionId: '確字第1號', lawsuitRoot: '確字第1號' },
    };
    for (let i = 0; i < 45; i++) initial[`d${String(i).padStart(2, '0')}`] = { type: 'CourtVerdict', prosecutionId: '政字第1號' };
    const fake = useCollection(initial);
    const out = await run({ dryRun: false });
    expect(out.changed).toBe(45);
    expect(fake.log.batches.map((b) => b.length)).toEqual([20, 20, 5]);
  });

  it('lists at most 200 changes but counts them all', async () => {
    const initial: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 250; i++) initial[`d${i}`] = { type: 'CourtVerdict', prosecutionId: '確字第1號' };
    useCollection(initial);
    const out = await run({});
    expect(out.changed).toBe(250);
    expect(out.changes).toHaveLength(200);
  });

  it('refuses a caller who is not signed in', async () => {
    useCollection(corpus());
    await expect(run({}, null)).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});
