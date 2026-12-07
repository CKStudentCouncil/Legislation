// Following a judicial document's `prosecutionId` to where a lawsuit's thread begins. One walk, shared by the two things that need it: the
// write-time threading of `lawsuitRoot` (lawsuits.ts, over the live collection) and the MCP server's fallback for a document that has no
// `lawsuitRoot` yet (mcp/data.ts, over the public snapshot). Pure: it reads documents only through the lookup it is handed, so it needs no
// Admin SDK and can be imported by the MCP server, which deliberately has none.
import { canNameDocument, isLawsuitKey } from '../../src/ts/shared-utils';

/** Hops followed before a chain is given up on. Real ones are four or five (判決 → 上字 → 上字 → 啟字 → case number); the cap only bounds the reads a malformed chain can cost. */
export const MAX_CHAIN = 32;

/** What following a chain reads of a document. Stored values are whatever their author wrote, so nothing here is trusted to be a string. */
export interface ChainNode {
  prosecutionId?: unknown;
}

/**
 * Where following prosecutionId from `key` ends: the first key that names no document, or names one that points nowhere. A cycle ends at its
 * least key, so every document on it, and every one leading into it, reaches the same root. `nodeOf` answers the document a key names, or null;
 * a key Firestore itself would refuse to name (canNameDocument) is never looked up.
 */
export async function resolveChain(nodeOf: (id: string) => Promise<ChainNode | null | undefined>, key: string): Promise<string> {
  const path: string[] = [];
  let k = key;
  while (path.length < MAX_CHAIN) {
    const seen = path.indexOf(k);
    if (seen >= 0) return path.slice(seen).sort()[0]!;
    path.push(k);
    const node = canNameDocument(k) ? await nodeOf(k) : null;
    if (!node || !isLawsuitKey(node.prosecutionId)) return k;
    k = node.prosecutionId;
  }
  return k;
}
