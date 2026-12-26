/**
 * The part of Firestore the gazette uses, in memory: collections of documents, equality and range queries, counts, transactions that simply run,
 * and FieldValue.increment. It is not a model of Firestore's rules or of contention.
 */
type Data = Record<string, unknown>;

const store = new Map<string, Map<string, Data>>();
let reads = 0;

const table = (name: string) => {
  if (!store.has(name)) store.set(name, new Map());
  return store.get(name)!;
};

const isPlain = (value: unknown): value is Data =>
  Object.prototype.toString.call(value) === '[object Object]' && Object.getPrototypeOf(value) === Object.prototype;
const isIncrement = (value: unknown): value is { operand: number } => (value as object)?.constructor?.name === 'NumericIncrementTransform';

// `set(…, { merge: true })` merges nested maps, `update` replaces them; both apply increments.
function write(target: Data, patch: Data, deep: boolean): Data {
  const next = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (isIncrement(value)) next[key] = ((next[key] as number | undefined) ?? 0) + value.operand;
    else if (deep && isPlain(value)) next[key] = write(isPlain(next[key]) ? next[key] : {}, value, true);
    else next[key] = value;
  }
  return next;
}

const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : value);

function matches(data: Data, [field, op, value]: [string, string, unknown]) {
  const actual = comparable(data[field]) as number | string;
  const wanted = comparable(value) as number | string;
  if (actual === undefined) return false;
  if (op === '==') return actual === wanted;
  if (op === '>=') return actual >= wanted;
  if (op === '<') return actual < wanted;
  throw new Error(`fake-db: unsupported operator ${op}`);
}

function doc(name: string, id: string) {
  const ref = {
    id,
    get: async () => {
      reads++;
      const data = table(name).get(id);
      return { id, ref, exists: data !== undefined, data: () => (data === undefined ? undefined : structuredClone(data)) };
    },
    set: async (data: Data, options?: { merge?: boolean }) => {
      table(name).set(id, write(options?.merge ? (table(name).get(id) ?? {}) : {}, data, !!options?.merge));
    },
    create: async (data: Data) => {
      if (table(name).has(id)) throw new Error(`fake-db: ${name}/${id} already exists`);
      table(name).set(id, write({}, data, false));
    },
    update: async (patch: Data) => {
      const current = table(name).get(id);
      if (!current) throw new Error(`fake-db: ${name}/${id} does not exist`);
      table(name).set(id, write(current, patch, false));
    },
    delete: async () => {
      table(name).delete(id);
    },
  };
  return ref;
}

function query(name: string, filters: [string, string, unknown][], max?: number) {
  const found = () =>
    [...table(name).entries()]
      .filter(([, data]) => filters.every((f) => matches(data, f)))
      .slice(0, max)
      .map(([id, data]) => ({ id, ref: doc(name, id), exists: true, data: () => structuredClone(data) }));
  return {
    where: (field: string, op: string, value: unknown) => query(name, [...filters, [field, op, value]], max),
    limit: (limit: number) => query(name, filters, limit),
    select: () => query(name, filters, max),
    count: () => ({
      get: async () => {
        const count = found().length;
        return { data: () => ({ count }) };
      },
    }),
    get: async () => {
      reads++;
      const docs = found();
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  };
}

type Ref = ReturnType<typeof doc>;

export const fakeDb = {
  collection: (name: string) => ({ ...query(name, []), doc: (id: string) => doc(name, id) }),
  runTransaction: <T>(body: (tx: unknown) => Promise<T>) =>
    body({
      get: (ref: Ref) => ref.get(),
      set: (ref: Ref, data: Data, options?: { merge?: boolean }) => void ref.set(data, options),
      update: (ref: Ref, patch: Data) => void ref.update(patch),
    }),
};

/** Empties the database, then files `seed` as `{ collection: { id: data } }`. */
export function resetDb(seed: Record<string, Record<string, Data>> = {}) {
  store.clear();
  reads = 0;
  for (const [name, docs] of Object.entries(seed)) {
    for (const [id, data] of Object.entries(docs)) table(name).set(id, data);
  }
}

export const stored = (name: string, id: string) => table(name).get(id);
export const storedAll = (name: string) => Object.fromEntries(table(name));
export const readCount = () => reads;
