/**
 * The public MCP server: AI tools (Claude, ChatGPT, Cursor, anything that speaks remote MCP) read the laws and public 公文 through it.
 *
 * One HTTPS function, `mcp`, which firebase.json routes https://law.cksc.tw/mcp to. No sign-in: it reads Firestore as a signed-out
 * visitor (./firestore), so it can see exactly what the public site shows and nothing more, and none of its tools writes. The one thing the
 * server writes is its own copy of what it read, for the next instance (./snapshot-store).
 */
import * as logger from 'firebase-functions/logger';
import type { Request } from 'firebase-functions/https';
import type { Response } from 'express';
import { onRequest, report } from '../sentry';
import { SITE, ToolError, shareSnapshots } from './data';
import { handleBody, type ToolCall } from './rpc';
import { snapshotStore } from './snapshot-store';

export const MCP_URL = `${SITE}/mcp`;

const HELP = [
  '建國中學班聯會法律與公文系統的 MCP 伺服器（唯讀、公開資料、不需登入）。',
  `在支援 MCP 的 AI 工具中加入這個網址：${MCP_URL}`,
  '- Claude：設定 → 連接器 → 新增自訂連接器，貼上網址',
  `- Claude Code：claude mcp add --transport http cksc-law ${MCP_URL}`,
  '',
  `MCP server for the CKHS student council's laws and official documents (read-only, public data, no sign-in). Add ${MCP_URL} as a remote MCP server.`,
].join('\n');

function preview(value: unknown): string {
  const text = JSON.stringify(value) ?? '';
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

async function onToolCall({ tool, args, ms, ok, error }: ToolCall): Promise<void> {
  const entry = { tool, args: preview(args), ms };
  if (ok) {
    logger.info('[mcp] tool call', entry);
  } else if (error instanceof ToolError) {
    // A bad argument or nothing found: the tool answered as designed.
    logger.info('[mcp] tool call refused', { ...entry, reason: error.message });
  } else {
    logger.error('[mcp] tool call failed', { ...entry, error: error instanceof Error ? error.message : String(error) });
    await report(error, 'mcp', (scope) => scope.setContext('mcp', entry));
  }
}

export async function handle(req: Request, res: Response): Promise<void> {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID');
  res.set('Access-Control-Max-Age', '86400');
  // Hosting's CDN must never answer one client's tools/call with another's.
  res.set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // `/mcp` through Hosting; `/` or `/mcp` on the function's own run.app address.
  const path = req.path.replace(/\/+$/, '') || '/';
  if (path !== '/' && path !== '/mcp') {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  if (req.method === 'GET') {
    // A client opening an SSE stream is told there is none (the spec's answer for a server without one); a person gets directions.
    if ((req.get('accept') ?? '').includes('text/event-stream')) {
      res.set('Allow', 'POST').status(405).json({ error: 'method_not_allowed' });
    } else {
      res.type('text/plain; charset=utf-8').send(HELP);
    }
    return;
  }
  if (req.method !== 'POST') {
    res.set('Allow', 'GET, POST').status(405).end();
    return;
  }

  let body: unknown = req.body;
  // firebase-functions parses application/json; a client that sent another content type still sent JSON, which rawBody holds.
  const unparsed = body === undefined || typeof body === 'string' || Buffer.isBuffer(body);
  const leftEmpty = !!body && typeof body === 'object' && Object.keys(body).length === 0 && !!req.rawBody?.length;
  if (unparsed || leftEmpty) {
    try {
      body = JSON.parse((req.rawBody ?? Buffer.from(typeof body === 'string' ? body : '')).toString('utf8'));
    } catch {
      body = undefined;
    }
  }
  // What the client calls itself, which its user agent often does not say.
  const onInitialize = (params: Record<string, unknown>) =>
    logger.info('[mcp] client connected', { client: preview(params.clientInfo), userAgent: preview(req.get('user-agent')) });
  const { status, body: out } = await handleBody(body, { onToolCall, onInitialize });
  if (out === null) res.status(status).end();
  else res.status(status).json(out);
}

/** What is deployed: handle(), with the search snapshots kept in Firestore between instances. */
function serve(req: Request, res: Response): Promise<void> {
  shareSnapshots(snapshotStore);
  return handle(req, res);
}

export const mcp = onRequest(
  {
    region: 'asia-east1',
    invoker: 'public',
    memory: '512MiB',
    cpu: 1,
    // One instance serves many clients at once, and they share its snapshot of the collections (./data).
    concurrency: 40,
    // A public endpoint: this caps what a flood can cost.
    maxInstances: 3,
    timeoutSeconds: 60,
  },
  serve,
);
