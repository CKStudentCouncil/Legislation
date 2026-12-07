import { FieldValue } from 'firebase-admin/firestore';

/** What the fake records instead of talking to Firestore. */
export interface CollectionLog {
  gets: string[];
  updates: { id: string; patch: Record<string, unknown> }[];
  queries: { field: string; op: string; value: unknown; fields?: string[]; limit?: number }[];
  batches: { id: string; patch: Record<string, unknown> }[][];
}

const DELETE = FieldValue.delete();
export const DELETED = Symbol('FieldValue.delete()');

function applyPatch(data: Record<string, unknown>, patch: Record<string, unknown>) {
  const next = { ...data };
  for (const [key, value] of Object.entries(patch)) {
    if (value === DELETE) delete next[key];
    else next[key] = value;
  }
  return next;
}

/** Patches as a test wants to read them: the FieldValue.delete() sentinel becomes DELETED. */
function readable(patch: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === DELETE ? DELETED : v]));
}

/**
 * A `documents` collection in memory, as far as src/lawsuits.ts uses it: doc().get(), doc().update(), where(==|in).limit().select().get(),
 * select().get() and batch updates. `failUpdates` makes update() reject with a gRPC-style code for the documents named.
 */
export function fakeCollection(initial: Record<string, Record<string, unknown>>, failUpdates: Record<string, number> = {}) {
  const store = new Map<string, Record<string, unknown>>(Object.entries(initial).map(([id, data]) => [id, { ...data }]));
  const log: CollectionLog = { gets: [], updates: [], queries: [], batches: [] };

  const snapshot = (id: string) => {
    const data = store.get(id);
    return { id, exists: data !== undefined, data: () => (data ? { ...data } : undefined), ref: { id } };
  };
  const result = (ids: string[]) => ({
    empty: ids.length === 0,
    size: ids.length,
    docs: ids.map((id) => ({ ...snapshot(id), ref: { id } })),
  });
  const matching = (field: string, op: string, value: unknown) =>
    [...store.entries()].filter(([, data]) => (op === '==' ? data[field] === value : (value as unknown[]).includes(data[field]))).map(([id]) => id);

  const query = (field: string, op: string, value: unknown, extra: { fields?: string[]; limit?: number } = {}) => ({
    limit: (limit: number) => query(field, op, value, { ...extra, limit }),
    select: (...fields: string[]) => query(field, op, value, { ...extra, fields }),
    get: async () => {
      log.queries.push({ field, op, value, ...extra });
      const ids = matching(field, op, value);
      return result(extra.limit === undefined ? ids : ids.slice(0, extra.limit));
    },
  });

  const collection = {
    doc: (id: string) => ({
      id,
      get: async () => {
        log.gets.push(id);
        return snapshot(id);
      },
      update: async (patch: Record<string, unknown>) => {
        const code = failUpdates[id];
        if (code !== undefined) throw Object.assign(new Error(`update failed (${code})`), { code });
        const data = store.get(id);
        if (!data) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
        log.updates.push({ id, patch: readable(patch) });
        store.set(id, applyPatch(data, patch));
      },
    }),
    where: (field: string, op: string, value: unknown) => query(field, op, value),
    select: (...fields: string[]) => ({
      get: async () => {
        log.queries.push({ field: '*', op: 'all', value: undefined, fields });
        return result([...store.keys()]);
      },
    }),
  };

  const batch = () => {
    const pending: { id: string; patch: Record<string, unknown> }[] = [];
    return {
      update: (ref: { id: string }, patch: Record<string, unknown>) => {
        pending.push({ id: ref.id, patch });
      },
      commit: async () => {
        log.batches.push(pending.map((p) => ({ id: p.id, patch: readable(p.patch) })));
        for (const p of pending) {
          const data = store.get(p.id);
          if (data) store.set(p.id, applyPatch(data, p.patch));
        }
      },
    };
  };

  return { collection, batch, store, log };
}

/** A document snapshot as a Firestore write trigger is handed it. */
export function snap(id: string, data: Record<string, unknown> | null) {
  return { exists: data !== null, data: () => (data === null ? undefined : { ...data }), ref: { id } };
}

/** A write event for `snap`s: before null = created, after null = deleted. */
export function writeEvent(id: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  return { data: { before: snap(id, before), after: snap(id, after) }, params: { docId: encodeURIComponent(id) } } as any;
}
