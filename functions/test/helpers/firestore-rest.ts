/**
 * A stand-in for the Firestore REST API as src/mcp/firestore.ts calls it, for `vi.stubGlobal('fetch', stub.fetch)`.
 *
 * It models what matters to the MCP server's safety: it answers as the RULES would for a signed-out visitor, so a query of `documents`
 * that does not carry `published == true` AND `confidentiality == 'Public'` is refused with 403, and a single get of a `documents`
 * record that is not published and Public is hidden (403). Every request is recorded, so a test can assert what was (not) asked.
 */

export type Fields = Record<string, unknown>;
export type Db = Record<string, Record<string, Fields>>;

export const DB_ROOT = 'projects/cksc-legislation/databases/(default)/documents';

interface RestValue {
  [kind: string]: unknown;
}

/** A JS value as the REST API writes it (the inverse of decode() in src/mcp/firestore.ts). */
export function encodeValue(value: unknown): RestValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') return { mapValue: { fields: encodeFields(value as Fields) } };
  throw new Error(`cannot encode ${String(value)}`);
}

export function encodeFields(fields: Fields): Record<string, RestValue> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, encodeValue(v)]));
}

export interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: any;
}

export interface FirestoreStub {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  calls: RecordedRequest[];
  /** The `where` filters of every runQuery, as `[collection, [field=value, ...]]`. */
  queries(): [string, string[]][];
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function equalities(where: any): { field: string; value: unknown }[] {
  if (!where) return [];
  const filters = where.compositeFilter ? where.compositeFilter.filters : [where];
  return filters.map((f: any) => {
    const { field, op, value } = f.fieldFilter;
    if (op !== 'EQUAL') throw new Error(`unexpected operator ${op}`);
    const kind = Object.keys(value)[0];
    return { field: field.fieldPath, value: value[kind] };
  });
}

/** `override` answers first; return undefined from it to fall through to the model. */
export function firestoreStub(db: Db, override?: (request: RecordedRequest) => Response | undefined): FirestoreStub {
  const calls: RecordedRequest[] = [];
  const handle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      url,
      headers: Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(request);
    const overridden = override?.(request);
    if (overridden) return overridden;

    const at = url.indexOf('/documents');
    const rest = url.slice(at + '/documents'.length);
    if (request.method === 'POST' && rest === ':runQuery') {
      const query = request.body.structuredQuery;
      const collection = query.from[0].collectionId as string;
      const filters = equalities(query.where);
      if (collection === 'documents') {
        const has = (field: string, value: unknown) => filters.some((f) => f.field === field && f.value === value);
        if (!has('published', true) || !has('confidentiality', 'Public')) {
          return json(403, [{ error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' } }]);
        }
      }
      const names = Object.entries(db[collection] ?? {})
        .filter(([, fields]) => filters.every((f) => fields[f.field] === f.value))
        .map(([id, fields]) => ({ name: `${DB_ROOT}/${collection}/${id}`, fields }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const after = query.startAt?.values?.[0]?.referenceValue as string | undefined;
      const page = names.filter((d) => !after || d.name > after).slice(0, query.limit);
      if (page.length === 0) return json(200, [{ readTime: '2025-01-01T00:00:00Z' }]);
      return json(
        200,
        page.map((d) => ({ document: { name: d.name, fields: encodeFields(d.fields) }, readTime: '2025-01-01T00:00:00Z' })),
      );
    }
    if (request.method === 'GET') {
      const segments = rest
        .split('/')
        .filter(Boolean)
        .map((s) => decodeURIComponent(s));
      const collection = segments[0];
      // A subcollection is keyed by its whole parent path: db['legislation/CO001/historyContent'].
      const fields = db[segments.slice(0, -1).join('/')]?.[segments[segments.length - 1]];
      if (!fields) return json(404, { error: { code: 404, message: 'Document not found', status: 'NOT_FOUND' } });
      if (collection === 'documents' && !(fields.published === true && fields.confidentiality === 'Public')) {
        return json(403, { error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' } });
      }
      return json(200, { name: `${DB_ROOT}/${segments.join('/')}`, fields: encodeFields(fields) });
    }
    return json(400, { error: { message: 'unhandled by the stub' } });
  };
  return {
    fetch: handle,
    calls,
    queries: () =>
      calls
        .filter((c) => c.method === 'POST')
        .map((c) => [
          c.body.structuredQuery.from[0].collectionId as string,
          equalities(c.body.structuredQuery.where).map((f) => `${f.field}=${String(f.value)}`),
        ]),
  };
}
