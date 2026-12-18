import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGISLATION_LISTING_STAMP, PUBLIC_CONTENT_STAMP } from '../../src/ts/shared-utils';

const h = vi.hoisted(() => ({
  updates: [] as { path: string; args: unknown[] }[],
  sets: [] as { path: string; args: unknown[] }[],
  pings: [] as { host: string; urlList: string[] }[],
  failUpdate: false,
}));

// Firestore is replaced by a recorder, and so is the network: what is under test is which writes an event makes, and for which document.
vi.mock('../src/firebase', () => ({
  db: {
    doc: (path: string) => ({
      update: (...args: unknown[]) => {
        h.updates.push({ path, args });
        return h.failUpdate ? Promise.reject(new Error('cache write failed')) : Promise.resolve();
      },
      set: (...args: unknown[]) => {
        h.sets.push({ path, args });
        return Promise.resolve();
      },
    }),
  },
  auth: {},
}));
vi.mock('https', () => ({
  request: (_url: string, _options: unknown, callback: (res: { statusCode: number; resume(): void }) => void) => ({
    on: () => undefined,
    write: (body: string) => h.pings.push(JSON.parse(body)),
    end: () => callback({ statusCode: 200, resume: () => undefined }),
  }),
}));
vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn(), write: vi.fn() }));

import { Writable } from 'stream';
import { gunzipSync } from 'zlib';
import { refreshIdCache, writeSitemap } from '../src/idcache';

type Data = Record<string, unknown> | undefined;
const snapshot = (id: string, data: Data) => ({ ref: { id }, exists: data !== undefined, data: () => data });
// `params.docId` is what a trigger hands over, and for a Chinese ID it is not the ID: the tests give it a value that would be wrong if used.
const MANGLED = 'å»ºç\u008f­';
const written = (before: Data, after: Data, id: string, params: { docId: string } = { docId: MANGLED }) =>
  ({ data: { before: snapshot(id, before), after: snapshot(id, after) }, params }) as never;

const PUBLIC = { published: true, confidentiality: 'Public', subject: '主旨', createdAt: 1 };
const ID = '建班主公字第0801001號';

beforeEach(() => {
  h.updates.length = 0;
  h.sets.length = 0;
  h.pings.length = 0;
  h.failUpdate = false;
});

describe('refreshIdCache: documents', () => {
  it('lists a newly public document under its real ID, not the one in the trigger’s params', async () => {
    await refreshIdCache('documents', written(undefined, PUBLIC, ID));

    expect(h.updates).toHaveLength(1);
    const { path, args } = h.updates[0]!;
    expect(path).toBe('settings/cache');
    expect((args[0] as FieldPath).isEqual(new FieldPath('documents', ID))).toBe(true);
    expect(typeof args[1]).toBe('number');
    expect(h.pings.map((p) => p.urlList)).toEqual([[encodeURI(`https://law.cksc.tw/document/${ID}`)]]);
  });

  it('moves the public content stamp, and not the law listing stamp', async () => {
    await refreshIdCache('documents', written(undefined, PUBLIC, ID));
    expect(h.sets.map((s) => s.path)).toEqual([PUBLIC_CONTENT_STAMP.path]);
  });

  it('also works for an ID that is plain ASCII', async () => {
    await refreshIdCache('documents', written(undefined, PUBLIC, '0801001'));
    expect((h.updates[0]!.args[0] as FieldPath).isEqual(new FieldPath('documents', '0801001'))).toBe(true);
  });

  it('removes a document that stopped being public, without telling IndexNow', async () => {
    await refreshIdCache('documents', written(PUBLIC, { ...PUBLIC, published: false }, ID));
    expect((h.updates[0]!.args[0] as FieldPath).isEqual(new FieldPath('documents', ID))).toBe(true);
    expect((h.updates[0]!.args[1] as FieldValue).isEqual(FieldValue.delete())).toBe(true);
    expect(h.pings).toEqual([]);
    expect(h.sets.map((s) => s.path)).toEqual([PUBLIC_CONTENT_STAMP.path]);
  });

  it('removes a deleted public document', async () => {
    await refreshIdCache('documents', written(PUBLIC, undefined, ID));
    expect((h.updates[0]!.args[1] as FieldValue).isEqual(FieldValue.delete())).toBe(true);
    expect(h.pings).toEqual([]);
  });

  it('does nothing for a draft or a confidential document, saved however often', async () => {
    await refreshIdCache('documents', written({ published: false }, { published: false, subject: '改' }, ID));
    await refreshIdCache('documents', written({ published: true, confidentiality: 'Confidential' }, { published: true, confidentiality: 'Confidential', x: 1 }, ID));
    expect(h.updates).toEqual([]);
    expect(h.sets).toEqual([]);
    expect(h.pings).toEqual([]);
  });

  it('does nothing when a public document changed only in what the history trigger ignores', async () => {
    await refreshIdCache('documents', written({ ...PUBLIC, lastEditedAt: 1 }, { ...PUBLIC, lastEditedAt: 2, read: ['x'] }, ID));
    expect(h.updates).toEqual([]);
    expect(h.pings).toEqual([]);
  });

  it('does nothing when only lawsuitRoot moved', async () => {
    await refreshIdCache('documents', written({ ...PUBLIC }, { ...PUBLIC, lawsuitRoot: '政字第1號' }, ID));
    expect(h.updates).toEqual([]);
  });

  it('does nothing when only the Judicial Committee was added to editorRoles', async () => {
    await refreshIdCache('documents', written({ ...PUBLIC }, { ...PUBLIC, editorRoles: ['JudicialCommittee'] }, ID));
    expect(h.updates).toEqual([]);
    expect(h.sets).toEqual([]);
    expect(h.pings).toEqual([]);
  });

  it('refreshes a public document that gained the Judicial Committee together with a real change', async () => {
    await refreshIdCache('documents', written({ ...PUBLIC }, { ...PUBLIC, subject: '改過的主旨', editorRoles: ['JudicialCommittee'] }, ID));
    expect(h.updates).toHaveLength(1);
    expect(h.pings).toHaveLength(1);
  });

  it('refreshes a public document that really changed', async () => {
    await refreshIdCache('documents', written(PUBLIC, { ...PUBLIC, subject: '改過的主旨' }, ID));
    expect(h.updates).toHaveLength(1);
    expect(h.pings).toHaveLength(1);
  });
});

describe('refreshIdCache: legislation', () => {
  const LAW = '主席副主席就職條例';
  const law = { name: LAW, category: 'Chairman', createdAt: 1, content: [] };

  it('lists a new law, moves both stamps, and pings IndexNow', async () => {
    await refreshIdCache('legislation', written(undefined, law, LAW));
    expect((h.updates[0]!.args[0] as FieldPath).isEqual(new FieldPath('legislation', LAW))).toBe(true);
    expect(h.sets.map((s) => s.path).sort()).toEqual([LEGISLATION_LISTING_STAMP.path, PUBLIC_CONTENT_STAMP.path].sort());
    expect(h.pings.map((p) => p.urlList)).toEqual([[encodeURI(`https://law.cksc.tw/legislation/${LAW}`)]]);
  });

  it('does not move the listing stamp for an edit of the articles, but does move the content stamp', async () => {
    await refreshIdCache('legislation', written(law, { ...law, content: [{ title: '第一條' }] }, LAW));
    expect(h.sets.map((s) => s.path)).toEqual([PUBLIC_CONTENT_STAMP.path]);
  });

  it('removes a deleted law from the cache', async () => {
    await refreshIdCache('legislation', written(law, undefined, LAW));
    expect((h.updates[0]!.args[1] as FieldValue).isEqual(FieldValue.delete())).toBe(true);
    expect(h.pings).toEqual([]);
  });
});

describe('refreshIdCache: the event carries no document', () => {
  it('falls back to the trigger’s own param', async () => {
    await refreshIdCache('legislation', { data: undefined, params: { docId: 'plain-id' } } as never);
    expect((h.updates[0]!.args[0] as FieldPath).isEqual(new FieldPath('legislation', 'plain-id'))).toBe(true);
  });
});

describe('refreshIdCache: a failing write', () => {
  it('still moves the stamps, then raises the failure for the wrapper to report', async () => {
    h.failUpdate = true;
    await expect(refreshIdCache('documents', written(undefined, PUBLIC, ID))).rejects.toThrow('cache write failed');
    expect(h.sets.map((s) => s.path)).toEqual([PUBLIC_CONTENT_STAMP.path]);
    expect(h.pings).toEqual([]);
  });
});

describe('writeSitemap', () => {
  const collect = () => {
    const chunks: Buffer[] = [];
    const output = new Writable({
      write(chunk, _encoding, done) {
        chunks.push(chunk as Buffer);
        done();
      },
    });
    return { output, body: () => gunzipSync(Buffer.concat(chunks)).toString('utf8') };
  };

  it('sends the entries as a gzipped sitemap, and settles once it is all out', async () => {
    const { output, body } = collect();
    await writeSitemap(output, [{ url: '/', priority: 1 }, { url: '/document/建班主公字第0801001號', lastmod: '2025-09-01T00:00:00.000Z', priority: 0.5 }]);
    const xml = body();
    expect(xml).toContain('<loc>https://law.cksc.tw/</loc>');
    expect(xml).toContain('<lastmod>2025-09-01T00:00:00.000Z</lastmod>');
    expect(xml).toContain(encodeURI('/document/建班主公字第0801001號'));
  });

  it('rejects, rather than throwing out of an event listener, when the output fails', async () => {
    const uncaught = vi.fn();
    process.on('uncaughtException', uncaught);
    try {
      const output = new Writable({
        write(_chunk, _encoding, done) {
          done(new Error('connection reset'));
        },
      });
      await expect(writeSitemap(output, [{ url: '/' }])).rejects.toThrow('connection reset');
      // Give any listener that throws asynchronously the chance to do it.
      await new Promise((resolve) => setImmediate(resolve));
      expect(uncaught).not.toHaveBeenCalled();
      expect(output.destroyed).toBe(true);
    } finally {
      process.off('uncaughtException', uncaught);
    }
  });
});
