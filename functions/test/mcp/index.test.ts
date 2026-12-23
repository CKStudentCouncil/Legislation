import * as logger from 'firebase-functions/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../helpers/firestore-rest';
import { loadMcp } from '../helpers/load-mcp';

vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn(), write: vi.fn() }));

// restoreMocks does not clear the history of a vi.fn() made by a factory, so what the logger was asked to write is cleared here.
beforeEach(() => {
  vi.clearAllMocks();
});

async function load(db: Db = {}) {
  const mcp = await loadMcp(db);
  const index = await import('../../src/mcp/index');
  return { ...mcp, index };
}

function fakeRes() {
  const res: any = { headers: {} as Record<string, string>, statusCode: undefined as number | undefined, body: undefined as unknown, ended: false };
  res.set = (key: string, value: string) => {
    res.headers[key] = value;
    return res;
  };
  res.type = (value: string) => {
    res.headers['Content-Type'] = value;
    return res;
  };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: unknown) => {
    res.body = body;
    res.ended = true;
    return res;
  };
  res.send = (body: unknown) => {
    res.body = body;
    res.ended = true;
    return res;
  };
  res.end = () => {
    res.ended = true;
    return res;
  };
  return res;
}

function fakeReq(init: { method?: string; path?: string; body?: unknown; rawBody?: Buffer; headers?: Record<string, string> } = {}) {
  const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    method: init.method ?? 'POST',
    path: init.path ?? '/mcp',
    body: init.body,
    rawBody: init.rawBody,
    get: (name: string) => headers[name.toLowerCase()],
  } as any;
}

const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };

describe('the /mcp HTTP handler', () => {
  it('answers every request with CORS headers and Cache-Control: no-store (the CDN must never share an answer between clients)', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ body: ping }), res);
    expect(res.headers).toMatchObject({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
    });
  });

  it('answers a pre-flight OPTIONS with 204, whatever the path', async () => {
    const { index } = await load();
    for (const path of ['/mcp', '/', '/anything']) {
      const res = fakeRes();
      await index.handle(fakeReq({ method: 'OPTIONS', path }), res);
      expect(res.statusCode).toBe(204);
      expect(res.ended).toBe(true);
      expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
    }
  });

  it('serves /mcp and / (and either with trailing slashes) and 404s every other path', async () => {
    const { index } = await load();
    for (const path of ['/mcp', '/', '/mcp/', '/mcp//', '']) {
      const res = fakeRes();
      await index.handle(fakeReq({ path, body: ping }), res);
      expect(res.statusCode, path).toBe(200);
    }
    for (const path of ['/other', '/mcp/x', '/MCP', '/mcp.json']) {
      const res = fakeRes();
      await index.handle(fakeReq({ path, body: ping }), res);
      expect(res.statusCode, path).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
    }
  });

  it('tells a person who opens it in a browser how to use it', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ method: 'GET', headers: { accept: 'text/html' } }), res);
    expect(res.headers['Content-Type']).toBe('text/plain; charset=utf-8');
    expect(res.body).toContain(index.MCP_URL);
    expect(res.body).toContain('claude mcp add --transport http cksc-law https://law.cksc.tw/mcp');
    expect(index.MCP_URL).toBe('https://law.cksc.tw/mcp');
  });

  it('tells a client that asks for an SSE stream there is none (405, Allow: POST)', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ method: 'GET', headers: { Accept: 'application/json, text/event-stream' } }), res);
    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('POST');
    expect(res.body).toEqual({ error: 'method_not_allowed' });
  });

  it('refuses any other method with 405 and Allow: GET, POST', async () => {
    const { index } = await load();
    for (const method of ['PUT', 'DELETE', 'PATCH', 'HEAD']) {
      const res = fakeRes();
      await index.handle(fakeReq({ method }), res);
      expect(res.statusCode, method).toBe(405);
      expect(res.headers.Allow).toBe('GET, POST');
      expect(res.body).toBeUndefined();
    }
  });

  it('answers a POSTed JSON-RPC request with 200 and the JSON answer', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ body: ping }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('answers a notification with 202 and no body', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ body: { jsonrpc: '2.0', method: 'notifications/initialized' } }), res);
    expect(res.statusCode).toBe(202);
    expect(res.ended).toBe(true);
    expect(res.body).toBeUndefined();
  });

  it('answers a batch with an array', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ body: [ping, { ...ping, id: 2 }] }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([
      { jsonrpc: '2.0', id: 1, result: {} },
      { jsonrpc: '2.0', id: 2, result: {} },
    ]);
  });

  it('reads the raw body when the content type was not JSON (body is a string, left undefined, or parsed to an empty object)', async () => {
    const { index } = await load();
    const raw = Buffer.from(JSON.stringify(ping));
    for (const init of [
      { body: JSON.stringify(ping) },
      { body: JSON.stringify(ping), rawBody: raw },
      { body: undefined, rawBody: raw },
      { body: Buffer.from(JSON.stringify(ping)), rawBody: raw },
      { body: {}, rawBody: raw },
    ]) {
      const res = fakeRes();
      await index.handle(fakeReq(init), res);
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    }
  });

  it('answers 400 Parse error for a body that is not JSON, or empty', async () => {
    const { index } = await load();
    for (const init of [{ body: 'not json' }, { body: undefined }, { body: undefined, rawBody: Buffer.from('{broken') }, { body: '' }]) {
      const res = fakeRes();
      await index.handle(fakeReq(init), res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
  });

  it('an empty object body with no raw body is an invalid request, not a parse error', async () => {
    const { index } = await load();
    const res = fakeRes();
    await index.handle(fakeReq({ body: {} }), res);
    expect(res.statusCode).toBe(200);
    expect((res.body as any).error.code).toBe(-32600);
  });
});

describe('the tool-call log and report hook', () => {
  const call = (name: string, args: unknown) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

  it('logs a successful call at info with the tool, a preview of the arguments and the duration', async () => {
    const { index } = await load({ legislation: { CO001: { name: '憲章', category: 'Constitution' } } });
    await index.handle(fakeReq({ body: call('list_legislation', { name: '憲' }) }), fakeRes());
    expect(logger.info).toHaveBeenCalledWith('[mcp] tool call', { tool: 'list_legislation', args: '{"name":"憲"}', ms: expect.any(Number) });
  });

  it('logs a refusal (a bad argument) at info with the reason, and nothing at error', async () => {
    const { index } = await load();
    await index.handle(fakeReq({ body: call('get_legislation', {}) }), fakeRes());
    expect(logger.info).toHaveBeenCalledWith(
      '[mcp] tool call refused',
      expect.objectContaining({ tool: 'get_legislation', reason: '請提供 id（例如 CO001）或 name（法令名稱或其中一段）' }),
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a fault at error', async () => {
    const { index } = await load();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const res = fakeRes();
    await index.handle(fakeReq({ body: call('get_legislation', { id: 'CO001' }) }), res);
    expect(logger.error).toHaveBeenCalledWith('[mcp] tool call failed', expect.objectContaining({ tool: 'get_legislation', error: 'fetch failed' }));
    // The client is told something generic, never the cause.
    expect(JSON.stringify(res.body)).not.toContain('fetch failed');
  });

  it('logs what a client calls itself when it connects', async () => {
    const { index } = await load();
    const hello = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'law-index', version: '0.1' } } };
    await index.handle(fakeReq({ body: hello, headers: { 'user-agent': 'curl/8.5.0' } }), fakeRes());
    expect(logger.info).toHaveBeenCalledWith('[mcp] client connected', {
      client: '{"name":"law-index","version":"0.1"}',
      userAgent: '"curl/8.5.0"',
    });
  });

  it('cuts the argument preview at 500 characters', async () => {
    const { index } = await load();
    await index.handle(fakeReq({ body: call('get_legislation', { id: 'x'.repeat(250), name: 'y'.repeat(250) }) }), fakeRes());
    const [, entry] = (logger.info as any).mock.calls.find(([message]: string[]) => message === '[mcp] tool call refused');
    expect(entry.args).toHaveLength(501);
    expect(entry.args.endsWith('…')).toBe(true);
  });
});
