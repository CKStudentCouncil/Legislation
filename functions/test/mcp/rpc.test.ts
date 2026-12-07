import { describe, expect, it, vi } from 'vitest';
import { loadMcp } from '../helpers/load-mcp';

const request = (id: number | string | null, method: string, params?: unknown) => ({
  jsonrpc: '2.0' as const,
  id,
  method,
  ...(params === undefined ? {} : { params }),
});

const EXPECTED_TOOLS = [
  'search_legislation',
  'list_legislation',
  'get_legislation',
  'get_legislation_version',
  'search_documents',
  'get_document',
  'get_lawsuit',
];

const lawDb = {
  legislation: { CO001: { name: '憲章', category: 'Constitution', content: [{ index: 0, type: 'Clause', title: '第 1 條', content: '內文' }] } },
};

describe('initialize / ping / tools/list (no I/O)', () => {
  it('initialize answers with the server info, tool capability and instructions, and reads nothing', async () => {
    const { rpc, stub } = await loadMcp();
    const { status, body } = await rpc.handleBody(request(1, 'initialize', { protocolVersion: '2025-06-18' }));
    expect(status).toBe(200);
    const result = (body as any).result;
    expect((body as any).jsonrpc).toBe('2.0');
    expect((body as any).id).toBe(1);
    expect(result.protocolVersion).toBe('2025-06-18');
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(result.serverInfo).toEqual({ name: 'cksc-law', title: '建國中學班聯會法律與公文系統', version: '1.0.0' });
    expect(result.instructions).toContain('law.cksc.tw');
    expect(result.instructions).toContain('get_lawsuit');
    expect(stub.calls).toEqual([]);
  });

  it('echoes any supported protocol version and falls back to the newest for anything else', async () => {
    const { rpc } = await loadMcp();
    expect(rpc.PROTOCOL_VERSIONS).toEqual(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);
    for (const version of rpc.PROTOCOL_VERSIONS) {
      const { body } = await rpc.handleBody(request(1, 'initialize', { protocolVersion: version }));
      expect((body as any).result.protocolVersion).toBe(version);
    }
    for (const params of [{ protocolVersion: '1999-01-01' }, { protocolVersion: 5 }, {}, undefined, null, 'x']) {
      const { body } = await rpc.handleBody(request(1, 'initialize', params));
      expect((body as any).result.protocolVersion).toBe('2025-11-25');
    }
  });

  it('ping answers an empty result', async () => {
    const { rpc } = await loadMcp();
    expect(await rpc.handleBody(request('p', 'ping'))).toEqual({ status: 200, body: { jsonrpc: '2.0', id: 'p', result: {} } });
  });

  it('tools/list names the seven read-only tools, in order, each annotated read-only', async () => {
    const { rpc, stub } = await loadMcp();
    const { body } = await rpc.handleBody(request(2, 'tools/list'));
    const tools = (body as any).result.tools as any[];
    expect(tools.map((t) => t.name)).toEqual(EXPECTED_TOOLS);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(typeof tool.description).toBe('string');
      expect(tool.annotations).toEqual({ title: tool.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    }
    expect(tools.find((t) => t.name === 'get_lawsuit').inputSchema.required).toEqual(['case']);
    expect(tools.find((t) => t.name === 'search_legislation').inputSchema.required).toEqual(['query']);
    expect(stub.calls).toEqual([]);
  });

  it('echoes the id as given: string, number and null', async () => {
    const { rpc } = await loadMcp();
    for (const id of ['abc', 0, 7, null]) {
      const { body } = await rpc.handleBody(request(id, 'ping'));
      expect((body as any).id).toBe(id);
    }
  });
});

describe('invalid input and notifications', () => {
  it('answers an unknown method with -32601 and the method name', async () => {
    const { rpc } = await loadMcp();
    const { status, body } = await rpc.handleBody(request(3, 'resources/list'));
    expect(status).toBe(200);
    expect(body).toEqual({ jsonrpc: '2.0', id: 3, error: { code: -32601, message: 'Method not found: resources/list' } });
  });

  it('answers a notification (no id) with 202 and no body, whatever the method', async () => {
    const { rpc } = await loadMcp();
    expect(await rpc.handleBody({ jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual({ status: 202, body: null });
    expect(await rpc.handleBody({ jsonrpc: '2.0', method: 'no/such/method' })).toEqual({ status: 202, body: null });
  });

  it('a notification never runs a tool', async () => {
    const { rpc, stub } = await loadMcp(lawDb);
    const hooks = { onToolCall: vi.fn() };
    const out = await rpc.handleBody({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'list_legislation' } }, hooks);
    expect(out).toEqual({ status: 202, body: null });
    expect(hooks.onToolCall).not.toHaveBeenCalled();
    expect(stub.calls).toEqual([]);
  });

  it('a request with id: null is still a request (the key is present)', async () => {
    const { rpc } = await loadMcp();
    expect(await rpc.handleBody({ jsonrpc: '2.0', id: null, method: 'ping' })).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: null, result: {} },
    });
  });

  it('answers -32600 (with HTTP 200) to an object that is not a JSON-RPC 2.0 request', async () => {
    const { rpc } = await loadMcp();
    const invalid = [{}, { jsonrpc: '1.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 1 }, { jsonrpc: '2.0', id: 1, method: 5 }];
    for (const body of invalid) {
      const out = await rpc.handleBody(body);
      expect(out.status).toBe(200);
      expect((out.body as any).error).toEqual({ code: -32600, message: 'Invalid Request' });
    }
    // The id is echoed when the invalid message has one.
    expect(((await rpc.handleBody({ id: 'x' })).body as any).id).toBe('x');
    expect(((await rpc.handleBody({})).body as any).id).toBeNull();
  });

  it('answers HTTP 400 with -32700 to a body that is not an object or array at all', async () => {
    const { rpc } = await loadMcp();
    for (const body of [null, undefined, 'ping', 5, true, false, 0, '']) {
      const out = await rpc.handleBody(body);
      expect(out).toEqual({ status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } } });
    }
  });

  it('rejects an empty batch and a batch over 20 with HTTP 400 and -32600', async () => {
    const { rpc } = await loadMcp();
    const expected = { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } } };
    expect(await rpc.handleBody([])).toEqual(expected);
    expect(await rpc.handleBody(Array.from({ length: 21 }, (_, i) => request(i, 'ping')))).toEqual(expected);
  });

  it('accepts a batch of exactly 20', async () => {
    const { rpc } = await loadMcp();
    const out = await rpc.handleBody(Array.from({ length: 20 }, (_, i) => request(i, 'ping')));
    expect(out.status).toBe(200);
    expect(out.body).toHaveLength(20);
  });
});

describe('batches', () => {
  it('answers every request in order and leaves out the notifications', async () => {
    const { rpc } = await loadMcp();
    const out = await rpc.handleBody([
      request(1, 'ping'),
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      request(2, 'nope'),
      request(3, 'tools/list'),
    ]);
    expect(out.status).toBe(200);
    const responses = out.body as any[];
    expect(responses.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(responses[0].result).toEqual({});
    expect(responses[1].error.code).toBe(-32601);
    expect(responses[2].result.tools).toHaveLength(7);
  });

  it('answers 202 with no body when a batch holds only notifications', async () => {
    const { rpc } = await loadMcp();
    expect(
      await rpc.handleBody([
        { jsonrpc: '2.0', method: 'a' },
        { jsonrpc: '2.0', method: 'b' },
      ]),
    ).toEqual({ status: 202, body: null });
  });

  it('answers -32600 for an invalid entry without failing the others', async () => {
    const { rpc } = await loadMcp();
    const out = await rpc.handleBody([5, null, 'x', request(1, 'ping')]);
    const responses = out.body as any[];
    expect(responses).toHaveLength(4);
    expect(responses.slice(0, 3).map((r) => r.error.code)).toEqual([-32600, -32600, -32600]);
    expect(responses[3].result).toEqual({});
  });
});

describe('tools/call', () => {
  const call = (name: unknown, args?: unknown) => request(9, 'tools/call', { name, ...(args === undefined ? {} : { arguments: args }) });

  it('answers -32602 for an unknown tool, and for a missing or non-string name', async () => {
    const { rpc, stub } = await loadMcp();
    expect((await rpc.handleBody(call('delete_everything'))).body).toEqual({
      jsonrpc: '2.0',
      id: 9,
      error: { code: -32602, message: 'Unknown tool: delete_everything' },
    });
    expect(((await rpc.handleBody(request(9, 'tools/call'))).body as any).error.message).toBe('Unknown tool: undefined');
    expect(((await rpc.handleBody(call(5))).body as any).error.message).toBe('Unknown tool: 5');
    // A name that is on Object.prototype is not a tool.
    expect(((await rpc.handleBody(call('constructor'))).body as any).error.code).toBe(-32602);
    expect(((await rpc.handleBody(call('__proto__'))).body as any).error.code).toBe(-32602);
    expect(stub.calls).toEqual([]);
  });

  it('runs a tool against the stubbed Firestore and answers its data as JSON text', async () => {
    const { rpc } = await loadMcp(lawDb);
    const { status, body } = await rpc.handleBody(call('list_legislation', {}));
    expect(status).toBe(200);
    const result = (body as any).result;
    expect(result.isError).toBe(false);
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe('text');
    expect(JSON.parse(result.content[0].text)).toEqual({
      total: 1,
      legislation: [
        {
          id: 'CO001',
          name: '憲章',
          category: '憲章',
          type: '憲章',
          status: '現行',
          articles: 1,
          enacted: null,
          last_amended: null,
          url: 'https://law.cksc.tw/legislation/CO001',
        },
      ],
    });
  });

  it('sends a string result (a law read as text) as it is, not as JSON', async () => {
    const { rpc } = await loadMcp(lawDb);
    const { body } = await rpc.handleBody(call('get_legislation', { id: 'CO001' }));
    const text = (body as any).result.content[0].text as string;
    expect(text.startsWith('憲章\nid：CO001')).toBe(true);
    expect(text).toContain('內文');
  });

  it('treats missing, array, null and string arguments as an empty object', async () => {
    const { rpc } = await loadMcp(lawDb);
    for (const args of [undefined, null, [], 'x', 5]) {
      const { body } = await rpc.handleBody(call('list_legislation', args));
      expect((body as any).result.isError).toBe(false);
    }
  });

  it('answers a ToolError as the tool result, isError true, with its message', async () => {
    const { rpc } = await loadMcp();
    const { status, body } = await rpc.handleBody(call('get_legislation', {}));
    expect(status).toBe(200);
    expect(body).toEqual({
      jsonrpc: '2.0',
      id: 9,
      result: { content: [{ type: 'text', text: '請提供 id（例如 CO001）或 name（法令名稱或其中一段）' }], isError: true },
    });
  });

  it('answers a Firestore failure with the status and no internals', async () => {
    const { rpc } = await loadMcp({}, () => new Response('{"error":{"message":"secret internal detail"}}', { status: 500 }));
    const { body } = await rpc.handleBody(call('get_legislation', { id: 'CO001' }));
    expect((body as any).result).toEqual({ content: [{ type: 'text', text: '資料庫暫時無法讀取（500），請稍後再試。' }], isError: true });
  });

  it('answers any other fault with a generic message, never the error text', async () => {
    const { rpc } = await loadMcp();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('connect ECONNREFUSED 10.0.0.1:443')));
    const { body } = await rpc.handleBody(call('get_legislation', { id: 'CO001' }));
    expect((body as any).result).toEqual({ content: [{ type: 'text', text: '伺服器發生錯誤，請稍後再試。' }], isError: true });
  });

  it('reports each call to the onToolCall hook: tool, args, duration, ok', async () => {
    const { rpc } = await loadMcp(lawDb);
    const onToolCall = vi.fn();
    await rpc.handleBody(call('list_legislation', { name: '憲' }), { onToolCall });
    expect(onToolCall).toHaveBeenCalledTimes(1);
    expect(onToolCall).toHaveBeenCalledWith({ tool: 'list_legislation', args: { name: '憲' }, ms: expect.any(Number), ok: true });
  });

  it('reports a failed call with ok false and the error object (a ToolError included)', async () => {
    const { rpc, data } = await loadMcp();
    const onToolCall = vi.fn();
    await rpc.handleBody(call('get_legislation', {}), { onToolCall });
    const reported = onToolCall.mock.calls[0][0];
    expect(reported.ok).toBe(false);
    expect(reported.tool).toBe('get_legislation');
    expect(reported.error).toBeInstanceOf(data.ToolError);
  });

  it('does not report an unknown tool to the hook (it never ran)', async () => {
    const { rpc } = await loadMcp();
    const onToolCall = vi.fn();
    await rpc.handleBody(call('nope'), { onToolCall });
    expect(onToolCall).not.toHaveBeenCalled();
  });

  it('awaits an async hook before answering', async () => {
    const { rpc } = await loadMcp(lawDb);
    const order: string[] = [];
    const onToolCall = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('hook');
    };
    await rpc.handleBody(call('list_legislation', {}), { onToolCall });
    order.push('answered');
    expect(order).toEqual(['hook', 'answered']);
  });

  it('a hook that throws takes the call down with it, and the error is answered as the generic fault (NOTE: possible bug)', async () => {
    // NOTE (possible bug): onToolCall is awaited inside the try, so a failing hook (a logging error) turns a successful tool call into
    // 伺服器發生錯誤. src/mcp/index.ts's hook only logs/reports and swallows, so this does not bite in production today.
    const { rpc } = await loadMcp(lawDb);
    const onToolCall = vi.fn().mockRejectedValueOnce(new Error('logging failed')).mockResolvedValue(undefined);
    const { body } = await rpc.handleBody(call('list_legislation', {}), { onToolCall });
    expect((body as any).result).toEqual({ content: [{ type: 'text', text: '伺服器發生錯誤，請稍後再試。' }], isError: true });
    expect(onToolCall).toHaveBeenCalledTimes(2);
  });
});

describe('what the server asks Firestore for (the rules are the access control)', () => {
  it('only ever queries `documents` with published == true and confidentiality == Public, and sends no credentials', async () => {
    const doc = (extra: Record<string, unknown> = {}) => ({
      published: true,
      confidentiality: 'Public',
      type: 'Order',
      subject: '公開',
      content: '<p>x</p>',
      ...extra,
    });
    const { rpc, stub } = await loadMcp({
      documents: { 公開: doc(), 機密: doc({ confidentiality: 'Secret', subject: '機密' }), 草稿: doc({ published: false, subject: '草稿' }) },
      legislation: lawDb.legislation,
    });
    const calls = [
      ['search_documents', { query: '公開' }],
      ['search_documents', {}],
      ['get_document', { id: '不存在的公文' }],
      ['get_lawsuit', { case: '確字第1號' }],
      ['search_legislation', { query: '內文' }],
      ['list_legislation', {}],
    ] as const;
    for (const [name, args] of calls) {
      await rpc.handleBody(request(1, 'tools/call', { name, arguments: args }));
    }
    const documentQueries = stub.queries().filter(([collection]) => collection === 'documents');
    expect(documentQueries.length).toBeGreaterThan(0);
    for (const [, filters] of documentQueries) expect([...filters].sort()).toEqual(['confidentiality=Public', 'published=true']);
    for (const call of stub.calls) {
      expect(call.headers.Authorization).toBeUndefined();
      expect(call.url).not.toContain('key=');
    }
    // A search never surfaced the confidential or draft documents.
    const { body } = await rpc.handleBody(request(1, 'tools/call', { name: 'search_documents', arguments: {} }));
    const found = JSON.parse((body as any).result.content[0].text);
    expect(found.documents.map((d: any) => d.id)).toEqual(['公開']);
  });

  it('reads with the Firestore REST API, not the Admin SDK: every URL is firestore.googleapis.com', async () => {
    const { rpc, stub } = await loadMcp(lawDb);
    await rpc.handleBody(request(1, 'tools/call', { name: 'get_legislation', arguments: { id: 'CO001' } }));
    expect(stub.calls.length).toBeGreaterThan(0);
    for (const call of stub.calls)
      expect(call.url.startsWith('https://firestore.googleapis.com/v1/projects/cksc-legislation/databases/(default)/documents')).toBe(true);
  });
});
