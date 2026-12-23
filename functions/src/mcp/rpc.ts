/**
 * The MCP protocol: JSON-RPC 2.0 over Streamable HTTP, stateless. Every POST is answered with JSON; there is no session and no SSE
 * stream, which is all a server that only offers tools needs. (The same shape as the CK Tickets server, functions/lib/mcp/rpc.js there.)
 */
import { ToolError } from './data';
import { FirestoreError } from './firestore';
import { guide } from './guide';
import { TOOL_MAP, toolList } from './tools';

// Newest first. A client asking for one of these gets it, any other the newest.
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export const SERVER_INFO = { name: 'cksc-law', title: '建國中學班聯會法律與公文系統', version: '1.0.0' };

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  ms: number;
  ok: boolean;
  error?: unknown;
}

export interface Hooks {
  onToolCall?: (call: ToolCall) => void | Promise<void>;
  // A client saying hello, with what it says about itself (`clientInfo`): unverified.
  onInitialize?: (params: Record<string, unknown>) => void | Promise<void>;
}

type Message = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });

const isRequest = (message: unknown): message is Message =>
  !!message &&
  typeof message === 'object' &&
  !Array.isArray(message) &&
  (message as Message).jsonrpc === '2.0' &&
  typeof (message as Message).method === 'string';

const text = (value: string | object) => (typeof value === 'string' ? value : JSON.stringify(value));
const failure = (message: string) => ({ content: [{ type: 'text', text: message }], isError: true });

/** One message's response, or null for a notification. */
export async function handleMessage(message: unknown, hooks: Hooks = {}): Promise<object | null> {
  if (!isRequest(message)) return rpcError((message as { id?: unknown } | null)?.id, -32600, 'Invalid Request');
  if (!('id' in message)) return null;
  const { id, method } = message;
  const params = message.params && typeof message.params === 'object' ? message.params : {};

  // if-chains rather than a switch: this package's ESLint `indent` rule and Prettier disagree on where `case` goes.
  if (method === 'initialize') {
    await hooks.onInitialize?.(params);
    const asked = params.protocolVersion;
    return rpcResult(id, {
      protocolVersion: typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: guide(),
    });
  }
  if (method === 'ping') return rpcResult(id, {});
  if (method === 'tools/list') return rpcResult(id, { tools: toolList() });
  if (method !== 'tools/call') return rpcError(id, -32601, `Method not found: ${method}`);

  const tool = typeof params.name === 'string' ? TOOL_MAP.get(params.name) : undefined;
  if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
  const raw = params.arguments;
  const args = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const started = Date.now();
  try {
    const out = await tool.run(args);
    await hooks.onToolCall?.({ tool: tool.name, args, ms: Date.now() - started, ok: true });
    return rpcResult(id, { content: [{ type: 'text', text: text(out) }], isError: false });
  } catch (error) {
    await hooks.onToolCall?.({ tool: tool.name, args, ms: Date.now() - started, ok: false, error });
    if (error instanceof ToolError) return rpcResult(id, failure(error.message));
    if (error instanceof FirestoreError) return rpcResult(id, failure(`資料庫暫時無法讀取（${error.status}），請稍後再試。`));
    return rpcResult(id, failure('伺服器發生錯誤，請稍後再試。'));
  }
}

/** A POST body (one message or a batch): the status and body to send, the body null when there is nothing to answer (202). */
export async function handleBody(body: unknown, hooks?: Hooks): Promise<{ status: number; body: object | null }> {
  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 20) return { status: 400, body: rpcError(null, -32600, 'Invalid Request') };
    const responses = (await Promise.all(body.map((message) => handleMessage(message, hooks)))).filter((r): r is object => r !== null);
    return responses.length > 0 ? { status: 200, body: responses } : { status: 202, body: null };
  }
  if (!body || typeof body !== 'object') return { status: 400, body: rpcError(null, -32700, 'Parse error') };
  const response = await handleMessage(body, hooks);
  return response ? { status: 200, body: response } : { status: 202, body: null };
}
