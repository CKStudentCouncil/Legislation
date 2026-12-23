import { randomBytes } from 'node:crypto';
import * as logger from 'firebase-functions/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotStore } from '../../src/mcp/snapshot-store';

// Just enough of the Admin SDK's Firestore: whole documents, batched writes and getAll.
const fake = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), down: false }));

vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn(), write: vi.fn() }));
vi.mock('../../src/firebase', () => {
  const snapshot = (path: string) => {
    if (fake.down) throw new Error('unavailable');
    const data = fake.docs.get(path);
    return { data: () => data, get: (field: string) => data?.[field] };
  };
  const doc = (path: string) => ({ path, get: async () => snapshot(path) });
  return {
    db: {
      collection: (name: string) => ({ doc: (id: string) => doc(`${name}/${id}`) }),
      getAll: async (...refs: { path: string }[]) => refs.map((ref) => snapshot(ref.path)),
      batch: () => {
        const writes: [string, Record<string, unknown>][] = [];
        return {
          set: (ref: { path: string }, data: Record<string, unknown>) => writes.push([ref.path, data]),
          commit: async () => {
            if (fake.down) throw new Error('unavailable');
            for (const [path, data] of writes) fake.docs.set(path, data);
          },
        };
      },
    },
  };
});

beforeEach(() => {
  fake.docs.clear();
  fake.down = false;
  vi.clearAllMocks();
});

const rows = [{ name: 'projects/p/databases/(default)/documents/documents/建班', fields: { subject: { stringValue: '主旨' } } }];

describe('snapshotStore', () => {
  it('gives back what was written, under mcpSnapshot/', async () => {
    const store = snapshotStore<typeof rows>('documents');
    await store.write({ stamp: 5, loadedAt: 9, rows });
    expect([...fake.docs.keys()].sort()).toEqual(['mcpSnapshot/documents', 'mcpSnapshot/documents.0']);
    expect(await store.read()).toEqual({ stamp: 5, loadedAt: 9, rows });
  });

  it('is null before anything is written', async () => {
    expect(await snapshotStore('documents').read()).toBeNull();
  });

  it('cuts what a document cannot hold into parts under 1 MiB', async () => {
    const big = randomBytes(2_000_000).toString('base64'); // compresses to about 2 MB
    const store = snapshotStore<string>('documents');
    await store.write({ stamp: 1, loadedAt: 2, rows: big });
    const parts = [...fake.docs].filter(([path]) => path.startsWith('mcpSnapshot/documents.'));
    expect(parts.length).toBeGreaterThan(1);
    for (const [, data] of parts) expect((data.data as Buffer).length).toBeLessThanOrEqual(900_000);
    expect((await store.read())?.rows).toBe(big);
  });

  it('is null when a part belongs to another write', async () => {
    const store = snapshotStore<typeof rows>('documents');
    await store.write({ stamp: 5, loadedAt: 9, rows });
    fake.docs.set('mcpSnapshot/documents.0', { ...fake.docs.get('mcpSnapshot/documents.0'), build: 'another' });
    expect(await store.read()).toBeNull();
  });

  it('swallows and logs a failure either way', async () => {
    const store = snapshotStore<typeof rows>('documents');
    fake.down = true;
    await expect(store.write({ stamp: 5, loadedAt: 9, rows })).resolves.toBeUndefined();
    await expect(store.read()).resolves.toBeNull();
    expect(logger.warn).toHaveBeenCalledWith('[mcp] snapshot copy not written', { name: 'documents', error: 'unavailable' });
    expect(logger.warn).toHaveBeenCalledWith('[mcp] snapshot copy not read', { name: 'documents', error: 'unavailable' });
  });
});
