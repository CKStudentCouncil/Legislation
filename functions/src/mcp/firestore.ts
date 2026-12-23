/**
 * Firestore as a signed-out visitor sees it.
 *
 * The MCP server is public and unauthenticated, so it reads over the Firestore REST API with no
 * credentials at all: firestore.rules decide what it can see, exactly as they do for a signed-out
 * browser on law.cksc.tw. The Admin SDK the other functions use bypasses the rules, and there a
 * single missed filter would hand a confidential document to anyone who asked. Here the rules
 * refuse it whatever the code does.
 *
 * No API key is sent either: the web key in src/boot/vuefire.ts may carry referrer restrictions,
 * and Firestore serves rule-permitted reads without one.
 */

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'cksc-legislation';
// The emulator enforces the rules for a request without the `owner` token just as production does.
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const ROOT = `${EMULATOR ? `http://${EMULATOR}` : 'https://firestore.googleapis.com'}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const TIMEOUT_MS = 20_000;
// Documents per runQuery page. A page of public 公文 is about a megabyte of JSON.
const PAGE_SIZE = 300;

export type Fields = Record<string, unknown>;

export interface StoredDocument {
  id: string;
  fields: Fields;
}

export class FirestoreError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'FirestoreError';
  }
}

interface RestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  bytesValue?: string;
  referenceValue?: string;
  geoPointValue?: { latitude?: number; longitude?: number };
  arrayValue?: { values?: RestValue[] };
  mapValue?: { fields?: Record<string, RestValue> };
}

/** A document as the REST API sends it: plain JSON, which is how ./snapshot-store keeps a collection. */
export interface RestDocument {
  name: string;
  fields?: Record<string, RestValue>;
}

function decode(value: RestValue): unknown {
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return new Date(value.timestampValue!);
  if ('arrayValue' in value) return (value.arrayValue?.values ?? []).map(decode);
  if ('mapValue' in value) return decodeFields(value.mapValue?.fields);
  if ('referenceValue' in value) return value.referenceValue;
  if ('geoPointValue' in value) return value.geoPointValue;
  if ('bytesValue' in value) return value.bytesValue;
  return null;
}

function decodeFields(fields: Record<string, RestValue> | undefined): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields ?? {})) out[key] = decode(value);
  return out;
}

export function toDocument(doc: RestDocument): StoredDocument {
  // A document name is never percent-encoded in a response, and no ID holds a `/`.
  return { id: doc.name.slice(doc.name.lastIndexOf('/') + 1), fields: decodeFields(doc.fields) };
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

async function failure(res: Response): Promise<FirestoreError> {
  let message = `Firestore answered ${res.status}`;
  try {
    const body = (await res.json()) as { error?: { message?: string } } | { error?: { message?: string } }[];
    const error = Array.isArray(body) ? body[0]?.error : body.error;
    if (error?.message) message += `: ${error.message}`;
  } catch {
    // Not JSON; the status says enough.
  }
  return new FirestoreError(res.status, message);
}

/**
 * The document at `segments` (e.g. ['legislation', 'CO001']), or null when there is none or the rules hide it. The two are one answer on
 * purpose: a get the rules refuse is how a missing document reads for `documents`, whose rules look at `resource.data`.
 */
export async function getDocument(segments: string[]): Promise<StoredDocument | null> {
  const res = await request(`${ROOT}/${segments.map(encodeURIComponent).join('/')}`);
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw await failure(res);
  return toDocument((await res.json()) as RestDocument);
}

export interface Equality {
  field: string;
  value: string | boolean;
}

function encodeEquality({ field, value }: Equality) {
  return {
    fieldFilter: {
      field: { fieldPath: field },
      op: 'EQUAL',
      value: typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value },
    },
  };
}

/**
 * Every document of the top-level `collection` matching all `filters` (equalities only, which Firestore serves by merging single-field
 * indexes, so no composite index is needed). The rules must allow the query as a whole: for `documents` that means filtering on
 * `published == true` and `confidentiality == 'Public'`.
 */
export async function queryRows(collection: string, filters: Equality[]): Promise<RestDocument[]> {
  const where =
    filters.length === 0
      ? undefined
      : filters.length === 1
        ? encodeEquality(filters[0])
        : { compositeFilter: { op: 'AND', filters: filters.map(encodeEquality) } };
  const out: RestDocument[] = [];
  let after: string | undefined;
  for (;;) {
    const structuredQuery = {
      from: [{ collectionId: collection }],
      ...(where ? { where } : {}),
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: PAGE_SIZE,
      ...(after ? { startAt: { values: [{ referenceValue: after }], before: false } } : {}),
    };
    const res = await request(`${ROOT}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!res.ok) throw await failure(res);
    const rows = ((await res.json()) as { document?: RestDocument }[]).filter((row) => row.document).map((row) => row.document!);
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
    after = rows[rows.length - 1].name;
  }
}
