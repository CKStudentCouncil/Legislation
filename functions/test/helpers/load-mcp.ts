import { vi } from 'vitest';
import { firestoreStub, type Db, type FirestoreStub, type RecordedRequest } from './firestore-rest';

/**
 * A fresh copy of the MCP modules reading from an in-memory Firestore.
 *
 * src/mcp/firestore.ts reads FIRESTORE_EMULATOR_HOST and GCLOUD_PROJECT when it is imported, and src/mcp/data.ts keeps the `allLaws` /
 * `allDocuments` snapshots in module scope, so a test that wants a known environment and an empty cache has to import them anew. That
 * also makes a new copy of src/ts/models.ts, whose enum instances are compared by identity: take them from `models` here, not from a
 * static import in the test file.
 */
export async function loadMcp(db: Db = {}, override?: (request: RecordedRequest) => Response | undefined, env: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv('FIRESTORE_EMULATOR_HOST', '');
  vi.stubEnv('GCLOUD_PROJECT', '');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const stub: FirestoreStub = firestoreStub(db, override);
  vi.stubGlobal('fetch', stub.fetch);
  const [data, firestore, rpc, tools, text, models] = await Promise.all([
    import('../../src/mcp/data'),
    import('../../src/mcp/firestore'),
    import('../../src/mcp/rpc'),
    import('../../src/mcp/tools'),
    import('../../src/mcp/text'),
    import('../../../src/ts/models'),
  ]);
  return { data, firestore, rpc, tools, text, models, stub };
}
