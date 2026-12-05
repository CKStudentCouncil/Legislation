import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { globalFunctionOptions } from '../src/options';

/**
 * The module reads SENTRY_DSN once, when it is imported, and talks to @sentry/node, so each test imports a fresh copy against a stand-in for
 * the SDK and looks at what was handed to it.
 */
async function loadSentry(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const key of ['SENTRY_DSN', 'SENTRY_ENVIRONMENT', 'SENTRY_RELEASE', 'SENTRY_TRACES_SAMPLE_RATE', 'K_SERVICE']) vi.stubEnv(key, '');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const scope = { setTag: vi.fn(), setUser: vi.fn(), setContext: vi.fn(), setTransactionName: vi.fn() };
  const sdk = {
    init: vi.fn(),
    captureException: vi.fn(),
    flush: vi.fn(async () => true),
    withScope: vi.fn((callback: (s: typeof scope) => void) => callback(scope)),
  };
  vi.doMock('@sentry/node', () => sdk);
  const sentry = await import('../src/sentry');
  const { HttpsError } = await import('firebase-functions/https');
  return { sentry, sdk, scope, HttpsError };
}

const DSN = 'https://key@o0.ingest.sentry.io/1';

const CALLER_FAULT = [
  'cancelled',
  'invalid-argument',
  'not-found',
  'already-exists',
  'permission-denied',
  'unauthenticated',
  'failed-precondition',
  'out-of-range',
];
const OUR_FAULT = ['unknown', 'deadline-exceeded', 'resource-exhausted', 'aborted', 'unimplemented', 'internal', 'unavailable', 'data-loss'];

describe('globalFunctionOptions', () => {
  it('is the asia-east1 region with 512 MiB (the 256 MiB default is OOM-killed on a cold start)', () => {
    expect(globalFunctionOptions).toEqual({ region: 'asia-east1', memory: '512MiB' });
  });

  it('is spread into every trigger in functions/src (the mcp function sets its own, at 512 MiB)', () => {
    const srcDir = fileURLToPath(new URL('../src', import.meta.url));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith('.ts')) files.push(path);
      }
    };
    walk(srcDir);
    const triggers: { file: string; first: string }[] = [];
    for (const file of files) {
      if (file.endsWith('sentry.ts')) continue; // the wrappers themselves
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/=\s*(?:onCall|onRequest|onDocumentWritten)\(\s*([^\n]*)/g))
        triggers.push({ file: file.slice(srcDir.length + 1).replace(/\\/g, '/'), first: match[1] });
    }
    expect(triggers.length).toBeGreaterThanOrEqual(15);
    const without = triggers.filter((t) => !t.first.includes('globalFunctionOptions'));
    // mcp writes its own options.
    expect(without.map((t) => t.file)).toEqual(['mcp/index.ts']);
    const mcpText = readFileSync(join(srcDir, 'mcp/index.ts'), 'utf8');
    expect(mcpText).toMatch(/memory: '512MiB'/);
    expect(mcpText).toMatch(/region: 'asia-east1'/);
  });
});

describe('report', () => {
  it('is a no-op when SENTRY_DSN is not set: no init, no capture, no flush', async () => {
    const { sentry, sdk } = await loadSentry();
    await sentry.report(new Error('boom'), 'test');
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
    expect(sdk.flush).not.toHaveBeenCalled();
  });

  it('initialises the SDK once, at import, from the environment', async () => {
    const { sdk } = await loadSentry({
      SENTRY_DSN: DSN,
      SENTRY_ENVIRONMENT: 'staging',
      SENTRY_RELEASE: 'abc123',
      SENTRY_TRACES_SAMPLE_RATE: '0.25',
      K_SERVICE: 'mcp',
    });
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init).toHaveBeenCalledWith({
      dsn: DSN,
      environment: 'staging',
      release: 'abc123',
      tracesSampleRate: 0.25,
      serverName: 'mcp',
      initialScope: { tags: { runtime: 'cloud-functions', function: 'mcp' } },
    });
  });

  it('defaults the environment to production, the sample rate to 0 and the function tag to unknown', async () => {
    const { sdk } = await loadSentry({ SENTRY_DSN: DSN });
    expect(sdk.init).toHaveBeenCalledWith({
      dsn: DSN,
      environment: 'production',
      release: undefined,
      tracesSampleRate: 0,
      serverName: undefined,
      initialScope: { tags: { runtime: 'cloud-functions', function: 'unknown' } },
    });
  });

  it.each(CALLER_FAULT)('does not report an HttpsError with the caller-fault code %s', async (code) => {
    const { sentry, sdk, HttpsError } = await loadSentry({ SENTRY_DSN: DSN });
    await sentry.report(new HttpsError(code as any, 'x'), 'callable');
    expect(sdk.captureException).not.toHaveBeenCalled();
    expect(sdk.flush).not.toHaveBeenCalled();
  });

  it.each(OUR_FAULT)('reports an HttpsError with the code %s', async (code) => {
    const { sentry, sdk, HttpsError } = await loadSentry({ SENTRY_DSN: DSN });
    const error = new HttpsError(code as any, 'x');
    await sentry.report(error, 'callable');
    expect(sdk.captureException).toHaveBeenCalledWith(error);
  });

  it('reports a plain Error and anything else thrown, with the trigger as a tag, then flushes for 2 s', async () => {
    const { sentry, sdk, scope } = await loadSentry({ SENTRY_DSN: DSN });
    const error = new Error('boom');
    await sentry.report(error, 'firestore');
    expect(scope.setTag).toHaveBeenCalledWith('trigger', 'firestore');
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    expect(sdk.flush).toHaveBeenCalledWith(2000);
    await sentry.report('a string', 'x');
    expect(sdk.captureException).toHaveBeenLastCalledWith('a string');
  });

  it('lets the caller add to the scope', async () => {
    const { sentry, scope } = await loadSentry({ SENTRY_DSN: DSN });
    await sentry.report(new Error('x'), 'mcp', (s) => s.setContext('mcp', { tool: 'get_document' }));
    expect(scope.setContext).toHaveBeenCalledWith('mcp', { tool: 'get_document' });
  });

  it('never lets a failed flush mask the error', async () => {
    const { sentry, sdk } = await loadSentry({ SENTRY_DSN: DSN });
    sdk.flush.mockRejectedValueOnce(new Error('network down'));
    await expect(sentry.report(new Error('x'), 'test')).resolves.toBeUndefined();
  });
});

describe('the onCall and onDocumentWritten wrappers', () => {
  const request = (auth?: object) => ({ data: {}, auth });

  it('pass a result through untouched and report nothing', async () => {
    const { sentry, sdk } = await loadSentry({ SENTRY_DSN: DSN });
    const fn: any = sentry.onCall({ region: 'asia-east1' }, async () => ({ ok: true }));
    expect(await fn.run(request())).toEqual({ ok: true });
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('rethrow the same error after reporting it, with the signed-in user on the scope', async () => {
    const { sentry, sdk, scope } = await loadSentry({ SENTRY_DSN: DSN });
    const error = new Error('boom');
    const fn: any = sentry.onCall({ region: 'asia-east1' }, async () => {
      throw error;
    });
    await expect(fn.run(request({ uid: 'u1', token: { email: 'a@x', name: 'A', roles: ['Chairman'] } }))).rejects.toBe(error);
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    expect(scope.setTag).toHaveBeenCalledWith('trigger', 'callable');
    expect(scope.setUser).toHaveBeenCalledWith({ id: 'u1', email: 'a@x', username: 'A', roles: ['Chairman'] });
  });

  it('report an anonymous failure without a user, and default the roles to none', async () => {
    const { sentry, sdk, scope } = await loadSentry({ SENTRY_DSN: DSN });
    const fn: any = sentry.onCall({ region: 'asia-east1' }, async () => {
      throw new Error('boom');
    });
    await expect(fn.run(request())).rejects.toThrow('boom');
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
    expect(scope.setUser).not.toHaveBeenCalled();
    const signedIn: any = sentry.onCall({ region: 'asia-east1' }, async () => {
      throw new Error('boom');
    });
    await expect(signedIn.run(request({ uid: 'u2', token: {} }))).rejects.toThrow('boom');
    expect(scope.setUser).toHaveBeenCalledWith({ id: 'u2', email: undefined, username: undefined, roles: [] });
  });

  it('rethrow but do not report an error that is the fault of the caller (the permission-denied of checkRole)', async () => {
    const { sentry, sdk, HttpsError } = await loadSentry({ SENTRY_DSN: DSN });
    const error = new HttpsError('permission-denied', 'no');
    const fn: any = sentry.onCall({ region: 'asia-east1' }, async () => {
      throw error;
    });
    await expect(fn.run(request())).rejects.toBe(error);
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('with no DSN, rethrow and report nothing', async () => {
    const { sentry, sdk } = await loadSentry();
    const fn: any = sentry.onCall({ region: 'asia-east1' }, async () => {
      throw new Error('boom');
    });
    await expect(fn.run(request())).rejects.toThrow('boom');
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('onDocumentWritten reports with the event identity as context and rethrows', async () => {
    const { sentry, sdk, scope } = await loadSentry({ SENTRY_DSN: DSN });
    const error = new Error('boom');
    const fn: any = sentry.onDocumentWritten({ region: 'asia-east1', document: 'documents/{docId}' }, async () => {
      throw error;
    });
    const event = { id: 'evt1', params: { docId: 'abc' }, document: 'documents/abc' };
    await expect(fn.run(event)).rejects.toBe(error);
    expect(scope.setTag).toHaveBeenCalledWith('trigger', 'firestore');
    expect(scope.setContext).toHaveBeenCalledWith('event', event);
    expect(sdk.captureException).toHaveBeenCalledWith(error);
  });

  it('onDocumentWritten returns the result of the handler', async () => {
    const { sentry } = await loadSentry({ SENTRY_DSN: DSN });
    const fn: any = sentry.onDocumentWritten({ region: 'asia-east1', document: 'documents/{docId}' }, async () => 'done');
    expect(await fn.run({})).toBe('done');
  });
});
