/**
 * The search snapshots' copy between instances, in Firestore under mcpSnapshot/. An instance rarely lives long, and each new one used to
 * read the whole public collection for its first search; from here it reads a few documents instead.
 *
 * This is the one place the MCP server uses the Admin SDK. What goes in is only what ./firestore read as a signed-out visitor, and
 * firestore.rules name no mcpSnapshot, so no client can read or write it: nobody can put words into the search results, and nothing the
 * rules hide can get there. A failure here is reported and otherwise ignored: the server then reads the collection, as it did before.
 */
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import * as logger from 'firebase-functions/logger';
import { db } from '../firebase';
import { report } from '../sentry';
import type { Shared, SharedCopy } from './data';

const COLLECTION = 'mcpSnapshot';
// A Firestore document holds at most 1 MiB, so the compressed rows are cut into parts.
const PART_BYTES = 900_000;

const compress = promisify(gzip);
const decompress = promisify(gunzip);

async function attempt<T>(what: string, name: string, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    logger.warn(`[mcp] snapshot copy not ${what}`, { name, error: error instanceof Error ? error.message : String(error) });
    await report(error, 'mcp', (scope) => scope.setContext('mcp', { snapshot: name, what }));
    return null;
  }
}

export function snapshotStore<R>(name: string): Shared<R> {
  const head = db.collection(COLLECTION).doc(name);
  const part = (i: number) => db.collection(COLLECTION).doc(`${name}.${i}`);

  async function read(): Promise<SharedCopy<R> | null> {
    const meta = (await head.get()).data();
    if (!meta) return null;
    const parts = await db.getAll(...Array.from({ length: meta.parts as number }, (_, i) => part(i)));
    // A copy is written in one batch but read in two steps, and another instance may have replaced it in between.
    if (parts.some((p) => p.get('build') !== meta.build)) return null;
    const bytes = await decompress(Buffer.concat(parts.map((p) => p.get('data') as Buffer)));
    return { stamp: meta.stamp as number, loadedAt: meta.loadedAt as number, rows: JSON.parse(bytes.toString('utf8')) as R };
  }

  async function write({ stamp, loadedAt, rows }: SharedCopy<R>): Promise<void> {
    const bytes = await compress(JSON.stringify(rows));
    const build = randomUUID();
    const parts = Math.ceil(bytes.length / PART_BYTES);
    const batch = db.batch();
    batch.set(head, { stamp, loadedAt, build, parts });
    for (let i = 0; i < parts; i++) batch.set(part(i), { build, data: bytes.subarray(i * PART_BYTES, (i + 1) * PART_BYTES) });
    await batch.commit();
  }

  return {
    read: () => attempt('read', name, read),
    write: async (copy) => {
      await attempt('written', name, () => write(copy));
    },
  };
}
