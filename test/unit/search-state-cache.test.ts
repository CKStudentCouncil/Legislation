import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The module keeps its memory in module-level Maps, so every test loads a fresh copy of it.
async function load() {
  vi.resetModules();
  return (await import('src/ts/search-state-cache.ts')).rememberSearchState;
}

const MINUTE = 60_000;
const NOW = new Date('2026-06-01T12:00:00.000Z').getTime();

type StampReply = { kind: 'at'; ms: number } | { kind: 'missing' } | { kind: 'error' } | { kind: 'throws' } | { kind: 'garbage' };

/** Stub `fetch` as Firestore's REST endpoint for the listing stamp. `reply` can be swapped between calls. */
function stubStamp(initial: StampReply) {
  const state = { reply: initial };
  const fetchMock = vi.fn(async () => {
    const reply = state.reply;
    if (reply.kind === 'throws') throw new Error('network down');
    if (reply.kind === 'missing') return { status: 404, ok: false, json: async () => ({}) };
    if (reply.kind === 'error') return { status: 500, ok: false, json: async () => ({}) };
    if (reply.kind === 'garbage') return { status: 200, ok: true, json: async () => ({ fields: { at: { timestampValue: 'not a date' } } }) };
    return { status: 200, ok: true, json: async () => ({ fields: { at: { timestampValue: new Date(reply.ms).toISOString() } } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return { state, fetchMock };
}

describe('rememberSearchState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when the stamp cannot be read it searches and keeps nothing', () => {
    it.each([
      ['the request throws', { kind: 'throws' }],
      ['Firestore answers 500', { kind: 'error' }],
      ['the timestamp is not a date', { kind: 'garbage' }],
    ] as const)('%s', async (_label, reply) => {
      stubStamp(reply);
      const remember = await load();
      const search = vi.fn(async () => ({ hits: 1 }));
      const first = await remember('q', search);
      expect(first).toEqual({ state: { hits: 1 }, searched: true });
      await vi.advanceTimersByTimeAsync(31_000);
      const second = await remember('q', search);
      expect(second.searched).toBe(true);
      expect(search).toHaveBeenCalledTimes(2);
    });
  });

  describe('when no law has ever changed (no stamp document)', () => {
    it('searches once, then answers from memory without searching', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      const search = vi.fn(async () => ({ hits: [1, 2, 3] }));

      expect(await remember('q', search)).toEqual({ state: { hits: [1, 2, 3] }, searched: true });
      expect(await remember('q', search)).toEqual({ state: { hits: [1, 2, 3] }, searched: false });
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('keeps results apart by search key', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      const search = vi.fn(async () => ({ n: 1 }));
      await remember('a', search);
      await remember('b', search);
      expect(search).toHaveBeenCalledTimes(2);
      await remember('a', search);
      await remember('b', search);
      expect(search).toHaveBeenCalledTimes(2);
    });

    it('hands every caller its own copy, so one cannot change what the next gets', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      const first = await remember('q', async () => ({ hits: ['a'] }));
      first.state.hits.push('mutated');
      const second = await remember('q', async () => ({ hits: ['never used'] }));
      expect(second.state).toEqual({ hits: ['a'] });
      second.state.hits.push('also mutated');
      const third = await remember('q', async () => ({ hits: ['never used'] }));
      expect(third.state).toEqual({ hits: ['a'] });
    });

    it('re-reads the stamp at most every 30 seconds', async () => {
      const { fetchMock } = stubStamp({ kind: 'missing' });
      const remember = await load();
      const search = async () => ({});
      await remember('q', search);
      await remember('q', search);
      await remember('q', search);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(30_000);
      await remember('q', search);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('when the list of laws changes', () => {
    it('keeps a result that was fetched long after the stamp moved', async () => {
      stubStamp({ kind: 'at', ms: NOW - 10 * MINUTE });
      const remember = await load();
      const search = vi.fn(async () => ({ v: 1 }));
      await remember('q', search);
      expect((await remember('q', search)).searched).toBe(false);
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('searches again once it sees a newer stamp', async () => {
      const { state } = stubStamp({ kind: 'at', ms: NOW - 10 * MINUTE });
      const remember = await load();
      const search = vi.fn(async () => ({ v: search.mock.calls.length }));
      await remember('q', search);

      state.reply = { kind: 'at', ms: NOW + 5_000 };
      await vi.advanceTimersByTimeAsync(31_000);
      const after = await remember('q', search);
      expect(after.searched).toBe(true);
      expect(search).toHaveBeenCalledTimes(2);
    });

    it('does not trust a search made within two minutes of the stamp, since Algolia lags Firestore', async () => {
      stubStamp({ kind: 'at', ms: NOW - 30_000 });
      const remember = await load();
      const search = vi.fn(async () => ({}));
      await remember('q', search);
      // Stored 30 s after the change: a result that may predate it, so the next render searches too.
      expect((await remember('q', search)).searched).toBe(true);
      expect(search).toHaveBeenCalledTimes(2);

      // Two minutes after the stamp a fresh search is trusted, and from then on it is served from memory.
      await vi.advanceTimersByTimeAsync(2 * MINUTE);
      expect((await remember('q', search)).searched).toBe(true);
      expect((await remember('q', search)).searched).toBe(false);
      expect(search).toHaveBeenCalledTimes(3);
    });
  });

  describe('age', () => {
    it('drops a result after an hour whatever the stamp says', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      const search = vi.fn(async () => ({}));
      await remember('q', search);

      await vi.advanceTimersByTimeAsync(59 * MINUTE);
      expect((await remember('q', search)).searched).toBe(false);

      await vi.advanceTimersByTimeAsync(2 * MINUTE);
      expect((await remember('q', search)).searched).toBe(true);
      expect(search).toHaveBeenCalledTimes(2);
    });
  });

  describe('concurrency', () => {
    it('lets renders that arrive during a search share it', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      let finish!: (value: { n: number }) => void;
      const search = vi.fn(() => new Promise<{ n: number }>((resolve) => (finish = resolve)));

      const a = remember('q', search);
      const b = remember('q', search);
      // Both renders read the stamp first; the search starts once that has answered.
      await vi.waitFor(() => expect(search).toHaveBeenCalled());
      finish({ n: 7 });

      expect(await a).toEqual({ state: { n: 7 }, searched: true });
      // The one that did not search says so, because it missed the side effects of searching.
      expect(await b).toEqual({ state: { n: 7 }, searched: false });
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('keeps nothing from a search that failed, and does not poison the next one', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      const search = vi.fn().mockRejectedValueOnce(new Error('algolia down')).mockResolvedValue({ ok: true });

      await expect(remember('q', search)).rejects.toThrow('algolia down');
      expect(await remember('q', search)).toEqual({ state: { ok: true }, searched: true });
      expect(search).toHaveBeenCalledTimes(2);
    });
  });

  describe('capacity', () => {
    it('forgets the oldest entry once twenty are kept', async () => {
      stubStamp({ kind: 'missing' });
      const remember = await load();
      const search = vi.fn(async () => ({}));
      for (let i = 0; i < 20; i++) await remember(`key-${i}`, search);
      expect(search).toHaveBeenCalledTimes(20);

      await remember('key-20', search); // the 21st evicts key-0
      expect(search).toHaveBeenCalledTimes(21);

      await remember('key-19', search);
      expect(search).toHaveBeenCalledTimes(21); // still kept
      await remember('key-0', search);
      expect(search).toHaveBeenCalledTimes(22); // evicted, so searched again
    });
  });
});
