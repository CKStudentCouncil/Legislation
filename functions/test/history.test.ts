import { FieldValue, GeoPoint, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isEntryId, meaningfulChange, recordHistory, toWire } from '../src/history';

vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn(), write: vi.fn() }));

describe('meaningfulChange', () => {
  it('is true for a creation (nothing before)', () => {
    expect(meaningfulChange(null, { a: 1 })).toBe(true);
    expect(meaningfulChange(undefined, {})).toBe(true);
  });

  it('is false when nothing changed', () => {
    expect(meaningfulChange({ a: 1, b: [1, 2], c: { d: 'x' } }, { a: 1, b: [1, 2], c: { d: 'x' } })).toBe(false);
    expect(meaningfulChange({}, {})).toBe(false);
  });

  it('is true when any ordinary field changed, appeared or disappeared', () => {
    expect(meaningfulChange({ a: 1 }, { a: 2 })).toBe(true);
    expect(meaningfulChange({ a: 1 }, { a: 1, b: 1 })).toBe(true);
    expect(meaningfulChange({ a: 1, b: 1 }, { a: 1 })).toBe(true);
    expect(meaningfulChange({ subject: '甲' }, { subject: '乙' })).toBe(true);
  });

  it.each(['read', 'lastEditedAt', 'lastEditedBy', 'revertSource', 'lawsuitRoot'])(
    'is false when only %s changed (it is bookkeeping, not an edit)',
    (field) => {
      expect(meaningfulChange({ a: 1, [field]: 'x' }, { a: 1, [field]: 'y' })).toBe(false);
      expect(meaningfulChange({ a: 1 }, { a: 1, [field]: 'y' })).toBe(false);
      expect(meaningfulChange({ a: 1, [field]: 'x' }, { a: 1 })).toBe(false);
    },
  );

  it('is true when an ignored field changed together with a real one', () => {
    expect(meaningfulChange({ a: 1, lawsuitRoot: 'x', read: false }, { a: 2, lawsuitRoot: 'y', read: true })).toBe(true);
  });

  it('treats a missing publishedAt as null, in either direction (a document gaining the null is not an edit)', () => {
    expect(meaningfulChange({ a: 1 }, { a: 1, publishedAt: null })).toBe(false);
    expect(meaningfulChange({ a: 1, publishedAt: null }, { a: 1 })).toBe(false);
    expect(meaningfulChange({ a: 1, publishedAt: undefined }, { a: 1, publishedAt: null })).toBe(false);
  });

  it('but a real change to publishedAt is an edit (publishing)', () => {
    expect(meaningfulChange({ a: 1, publishedAt: null }, { a: 1, publishedAt: Timestamp.fromMillis(1_700_000_000_000) })).toBe(true);
    expect(meaningfulChange({ a: 1 }, { a: 1, publishedAt: Timestamp.fromMillis(1_700_000_000_000) })).toBe(true);
  });

  it('absent and null are different for every other field', () => {
    expect(meaningfulChange({ a: 1 }, { a: 1, declassifyAt: null })).toBe(true);
    expect(meaningfulChange({ a: 1, declassifyAt: null }, { a: 1 })).toBe(true);
  });

  it('compares by JSON, so equal Timestamps are equal and different ones are not', () => {
    expect(meaningfulChange({ t: Timestamp.fromMillis(1000) }, { t: Timestamp.fromMillis(1000) })).toBe(false);
    expect(meaningfulChange({ t: Timestamp.fromMillis(1000) }, { t: Timestamp.fromMillis(2000) })).toBe(true);
  });

  it('is sensitive to array order and, NOTE, to key order inside a nested map (it compares JSON text)', () => {
    expect(meaningfulChange({ a: [1, 2] }, { a: [2, 1] })).toBe(true);
    // NOTE (possible bug): the same map with its keys in another order counts as a change. Firestore hands maps back with sorted keys, so
    // two reads of one document agree and this does not show in practice.
    expect(meaningfulChange({ n: { a: 1, b: 2 } }, { n: { b: 2, a: 1 } })).toBe(true);
  });

  it('is false for a write that changed only lastEditedAt and lastEditedBy (what a no-op save does)', () => {
    const before = { subject: '主旨', lastEditedAt: Timestamp.fromMillis(1), lastEditedBy: { email: 'a@x', uid: '1', name: 'A' } };
    const after = { subject: '主旨', lastEditedAt: Timestamp.fromMillis(2), lastEditedBy: { email: 'b@x', uid: '2', name: 'B' } };
    expect(meaningfulChange(before, after)).toBe(false);
  });
});

describe('isEntryId', () => {
  it('accepts what Firestore takes as a document ID, up to 128 characters', () => {
    expect(isEntryId('202503041')).toBe(true);
    expect(isEntryId('a')).toBe(true);
    expect(isEntryId('x'.repeat(128))).toBe(true);
    expect(isEntryId('建班')).toBe(true);
    expect(isEntryId('_x_')).toBe(true);
    expect(isEntryId('__')).toBe(true);
  });

  it('turns away the empty string, a long ID, a slash, `.`, `..` and __name__ forms', () => {
    expect(isEntryId('')).toBe(false);
    expect(isEntryId('x'.repeat(129))).toBe(false);
    expect(isEntryId('a/b')).toBe(false);
    expect(isEntryId('/')).toBe(false);
    expect(isEntryId('.')).toBe(false);
    expect(isEntryId('..')).toBe(false);
    expect(isEntryId('__name__')).toBe(false);
    expect(isEntryId('____')).toBe(false);
    expect(isEntryId('...')).toBe(true);
  });
});

describe('toWire', () => {
  it('passes strings, booleans, finite numbers, null and undefined through', () => {
    expect(toWire('x')).toBe('x');
    expect(toWire(true)).toBe(true);
    expect(toWire(false)).toBe(false);
    expect(toWire(0)).toBe(0);
    expect(toWire(-1.5)).toBe(-1.5);
    expect(toWire(null)).toBeNull();
    expect(toWire(undefined)).toBeUndefined();
  });

  it('turns numbers the encoding cannot carry into null', () => {
    expect(toWire(NaN)).toBeNull();
    expect(toWire(Infinity)).toBeNull();
    expect(toWire(-Infinity)).toBeNull();
  });

  it('turns bigint, symbol and function into null', () => {
    expect(toWire(10n)).toBeNull();
    expect(toWire(Symbol('x'))).toBeNull();
    expect(toWire(() => 1)).toBeNull();
  });

  it('sends a Timestamp as epoch milliseconds', () => {
    expect(toWire(Timestamp.fromMillis(1_700_000_000_123))).toBe(1_700_000_000_123);
  });

  it('sends a reference as its path and a GeoPoint as its coordinates', () => {
    expect(toWire(getFirestore().doc('documents/abc'))).toBe('documents/abc');
    expect(toWire(new GeoPoint(25.03, 121.52))).toEqual({ latitude: 25.03, longitude: 121.52 });
  });

  it('walks arrays and plain maps, including ones with a null prototype', () => {
    const bare = Object.create(null);
    bare.t = Timestamp.fromMillis(5);
    expect(toWire({ a: [1, { b: Timestamp.fromMillis(7) }], c: 'x', d: null, bare })).toEqual({ a: [1, { b: 7 }], c: 'x', d: null, bare: { t: 5 } });
  });

  it('turns every other class instance into null: a Buffer, a Date, a Map, a Set, a class', () => {
    expect(toWire(Buffer.from('abc'))).toBeNull();
    expect(toWire(new Uint8Array(3))).toBeNull();
    expect(toWire(new Date())).toBeNull();
    expect(toWire(new Map([[1, 2]]))).toBeNull();
    expect(toWire(new Set([1]))).toBeNull();
    expect(toWire(new (class Thing {})())).toBeNull();
    expect(toWire({ inner: Buffer.from('abc') })).toEqual({ inner: null });
  });

  it('gives up on a value nested 30 levels deep, rather than walking on', () => {
    let value: any = 'leaf';
    for (let i = 0; i < 40; i++) value = [value];
    let wire: any = toWire(value);
    let depth = 0;
    while (Array.isArray(wire)) {
      wire = wire[0];
      depth++;
    }
    expect(depth).toBe(30);
    expect(wire).toBeNull();
  });

  it('a value nested exactly as deep as Firestore allows (20) is carried whole', () => {
    let value: any = 'leaf';
    for (let i = 0; i < 20; i++) value = { n: value };
    expect(JSON.stringify(toWire(value))).toBe(JSON.stringify(value));
  });

  it('is JSON-safe for a typical document snapshot', () => {
    const wire = toWire({ subject: '主旨', publishedAt: Timestamp.fromMillis(1_700_000_000_000), toSpecific: ['Speaker'], nested: { x: [1, 2, 3] } });
    expect(JSON.parse(JSON.stringify(wire))).toEqual({
      subject: '主旨',
      publishedAt: 1_700_000_000_000,
      toSpecific: ['Speaker'],
      nested: { x: [1, 2, 3] },
    });
  });

  it('does not walk an object whose prototype is neither Object.prototype nor null', () => {
    expect(toWire(Object.assign(Object.create({ inherited: 1 }), { own: 2 }))).toBeNull();
  });
});

describe('recordHistory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 2025-03-05 00:30 in Taiwan: the version IDs of this run start 20250305.
    vi.setSystemTime(new Date('2025-03-04T16:30:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface Entry {
    id: string;
    editedAt: number;
  }

  /** A `history` subcollection that answers the two queries recordHistory makes and records them. */
  function fakeHistory(existing: Entry[] = [], opts: { failCreate?: number[]; failWith?: unknown } = {}) {
    const entries = [...existing];
    const created: { id: string; entry: any }[] = [];
    const queries: { orderBy?: [string, string]; limit?: number; range?: [string, string][]; select?: string[] }[] = [];
    let createCalls = 0;
    const builder = (state: (typeof queries)[number] = {}): any => ({
      orderBy: (field: string, direction: string) => builder({ ...state, orderBy: [field, direction] }),
      limit: (limit: number) => builder({ ...state, limit }),
      where: (_field: unknown, op: string, value: string) => builder({ ...state, range: [...(state.range ?? []), [op, value]] }),
      select: (...fields: string[]) => builder({ ...state, select: fields }),
      get: async () => {
        queries.push(state);
        let docs = [...entries];
        if (state.orderBy) docs.sort((a, b) => b.editedAt - a.editedAt);
        for (const [op, value] of state.range ?? []) docs = docs.filter((d) => (op === '>=' ? d.id >= value : d.id < value));
        if (state.limit !== undefined) docs = docs.slice(0, state.limit);
        return { docs: docs.map((d) => ({ id: d.id })) };
      },
    });
    const collection = {
      ...builder(),
      doc: (id: string) => ({
        create: async (entry: any) => {
          createCalls++;
          if (opts.failCreate?.includes(createCalls)) throw opts.failWith ?? Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
          if (entries.some((e) => e.id === id)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
          created.push({ id, entry });
          entries.push({ id, editedAt: Date.now() });
        },
      }),
    };
    return { collection, created, queries, createCalls: () => createCalls };
  }

  function eventOf(before: Record<string, unknown> | null, after: Record<string, unknown> | null, history = fakeHistory()) {
    const update = vi.fn(async () => undefined);
    const collectionName = vi.fn(() => history.collection);
    const ref = { id: '建班主令字第0790100001號', collection: collectionName, update };
    const snap = (data: Record<string, unknown> | null) => ({ exists: data !== null, data: () => (data === null ? undefined : data), ref });
    return { event: { data: { before: snap(before), after: snap(after) } } as any, history, update, collectionName };
  }

  it('does nothing for a deletion', async () => {
    const { event, history, collectionName } = eventOf({ a: 1 }, null);
    await recordHistory(event);
    expect(collectionName).not.toHaveBeenCalled();
    expect(history.created).toEqual([]);
  });

  it('does nothing when there is no event data', async () => {
    await expect(recordHistory({ data: undefined } as any)).resolves.toBeUndefined();
  });

  it('does nothing for a write that is not an edit (read, lastEditedAt, lawsuitRoot…)', async () => {
    const { event, history, collectionName } = eventOf(
      { a: 1, read: false, lawsuitRoot: 'x' },
      { a: 1, read: true, lawsuitRoot: 'y', lastEditedAt: 5 },
    );
    await recordHistory(event);
    expect(collectionName).not.toHaveBeenCalled();
    expect(history.queries).toEqual([]);
    expect(history.created).toEqual([]);
  });

  it('does nothing when the only change is the Judicial Committee being added to editorRoles (the share prompt)', async () => {
    const { event, history, collectionName } = eventOf({ a: 1 }, { a: 1, editorRoles: ['JudicialCommittee'] });
    await recordHistory(event);
    expect(collectionName).not.toHaveBeenCalled();
    expect(history.queries).toEqual([]);
    expect(history.created).toEqual([]);
  });

  it('still archives the Judicial Committee being added together with another change', async () => {
    const { event, history } = eventOf({ a: 1, lastEditedAt: 1 }, { a: 2, lastEditedAt: 2, editorRoles: ['JudicialCommittee'] });
    await recordHistory(event);
    expect(history.created).toHaveLength(1);
  });

  it('archives a creation as version <today>1, with no parent and an empty editor when none is recorded', async () => {
    const { event, history } = eventOf(null, { subject: '主旨' });
    await recordHistory(event);
    expect(history.created).toHaveLength(1);
    const { id, entry } = history.created[0];
    expect(id).toBe('202503051');
    expect(entry).toMatchObject({
      versionId: '202503051',
      snapshot: { subject: '主旨' },
      editedBy: { email: null, uid: null, name: null },
      changeType: 'create',
    });
    expect(entry.parentVersionId).toBeUndefined();
    expect('parentVersionId' in entry).toBe(false);
    expect(entry.editedAt).toBeInstanceOf(FieldValue);
  });

  it('archives an update with the newest earlier entry as its parent and the rules-validated editor', async () => {
    const editor = { email: 'a@x', uid: 'u1', name: 'A' };
    const history = fakeHistory([
      { id: '202503011', editedAt: 100 },
      { id: '202503042', editedAt: 300 },
      { id: '202503043', editedAt: 200 },
    ]);
    const { event } = eventOf({ subject: 'a' }, { subject: 'b', lastEditedBy: editor }, history);
    await recordHistory(event);
    const { entry } = history.created[0];
    expect(entry.parentVersionId).toBe('202503042');
    expect(entry.changeType).toBe('update');
    expect(entry.editedBy).toBe(editor);
    expect(entry.snapshot).toEqual({ subject: 'b', lastEditedBy: editor });
  });

  it('takes the first free counter among the entries already filed today (Taiwan time)', async () => {
    const history = fakeHistory([
      { id: '202503041', editedAt: 1 },
      { id: '202503051', editedAt: 2 },
      { id: '202503052', editedAt: 3 },
      { id: '202503061', editedAt: 4 },
    ]);
    await recordHistory(eventOf({ a: 1 }, { a: 2 }, history).event);
    expect(history.created[0].id).toBe('202503053');
  });

  it('reads only what it needs of the history: IDs of the newest entry and of today, never the snapshots', async () => {
    const history = fakeHistory([{ id: '202503011', editedAt: 1 }]);
    await recordHistory(eventOf({ a: 1 }, { a: 2 }, history).event);
    expect(history.queries).toHaveLength(2);
    const [newest, sameDay] = history.queries;
    expect(newest).toEqual({ orderBy: ['editedAt', 'desc'], limit: 1, select: [] });
    expect(sameDay.select).toEqual([]);
    expect(sameDay.range).toEqual([
      ['>=', '20250305'],
      ['<', '20250305\uf8ff'],
    ]);
    expect(sameDay.limit).toBeUndefined();
  });

  it('files under the history of the snapshot ref (the decoded document), named `history`', async () => {
    const { event, collectionName } = eventOf(null, { a: 1 });
    await recordHistory(event);
    expect(collectionName).toHaveBeenCalledWith('history');
  });

  it('marks a write that carries revertSource as a revert, and clears the marker afterwards', async () => {
    const { event, history, update } = eventOf({ a: 1 }, { a: 2, revertSource: '202503011' });
    await recordHistory(event);
    expect(history.created[0].entry.changeType).toBe('revert');
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ revertSource: FieldValue.delete() });
  });

  it('does not clear a marker for an ordinary update or a creation', async () => {
    const update = eventOf({ a: 1 }, { a: 2 });
    await recordHistory(update.event);
    expect(update.update).not.toHaveBeenCalled();
    // A creation that carries revertSource stays a creation, and is not cleared.
    const created = eventOf(null, { a: 1, revertSource: 'x' });
    await recordHistory(created.event);
    expect(created.history.created[0].entry.changeType).toBe('create');
    expect(created.update).not.toHaveBeenCalled();
  });

  it('when another run took the ID first (ALREADY_EXISTS, gRPC 6) it takes the next counter', async () => {
    const history = fakeHistory([], { failCreate: [1, 2] });
    await recordHistory(eventOf({ a: 1 }, { a: 2 }, history).event);
    expect(history.createCalls()).toBe(3);
    expect(history.created.map((c) => c.id)).toEqual(['202503053']);
    expect(history.created[0].entry.versionId).toBe('202503053');
  });

  it('gives up after six attempts at ALREADY_EXISTS', async () => {
    const history = fakeHistory([], { failCreate: [1, 2, 3, 4, 5, 6, 7, 8] });
    await expect(recordHistory(eventOf({ a: 1 }, { a: 2 }, history).event)).rejects.toMatchObject({ code: 6 });
    expect(history.createCalls()).toBe(6);
  });

  it('rethrows any other failure at once', async () => {
    const history = fakeHistory([], { failCreate: [1], failWith: Object.assign(new Error('unavailable'), { code: 14 }) });
    await expect(recordHistory(eventOf({ a: 1 }, { a: 2 }, history).event)).rejects.toMatchObject({ code: 14 });
    expect(history.createCalls()).toBe(1);
  });
});
