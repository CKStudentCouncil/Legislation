// listDocumentHistory and revertDocument across changes of 公文字號, against an in-memory Firestore that answers the queries they make.
import { Timestamp } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listDocumentHistory, revertDocument } from '../src/history';

vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn(), write: vi.fn() }));

const store = vi.hoisted(() => ({
  documents: new Map<string, { data: any; createTime: any }>(),
  history: new Map<string, Map<string, any>>(),
  roles: new Map<string, string[]>(),
  written: [] as [string, any][],
}));

vi.mock('../src/firebase', () => {
  const comparable = (v: any) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v);
  const entrySnapshot = (id: string, data: any) => ({ id, exists: data !== undefined, data: () => data, get: (f: string) => data?.[f] });

  function query(docId: string, filters: [string, string, any][] = [], direction = 'asc', after?: string, max = Infinity) {
    return {
      where: (field: string, op: string, value: any) => query(docId, [...filters, [field, op, value]], direction, after, max),
      orderBy: (_: string, dir: string) => query(docId, filters, dir, after, max),
      startAfter: (snapshot: { id: string }) => query(docId, filters, direction, snapshot.id, max),
      limit: (n: number) => query(docId, filters, direction, after, n),
      doc: (id: string) => ({ read: () => entrySnapshot(id, store.history.get(docId)?.get(id)) }),
      read: () => {
        const ops: Record<string, (a: number, b: number) => boolean> = { '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b };
        let found = [...(store.history.get(docId) ?? [])]
          .filter(([, data]) => filters.every(([field, op, value]) => ops[op]!(comparable(data[field]), comparable(value))))
          .sort(([a, x], [b, y]) => comparable(x.editedAt) - comparable(y.editedAt) || a.localeCompare(b));
        if (direction === 'desc') found.reverse();
        if (after !== undefined) found = found.slice(found.findIndex(([id]) => id === after) + 1);
        const docs = found.slice(0, max).map(([id, data]) => entrySnapshot(id, data));
        return { docs, size: docs.length };
      },
    };
  }

  const documentRef = (id: string) => ({
    id,
    collection: () => query(id),
    read: () => {
      const found = store.documents.get(id);
      return { id, exists: !!found, data: () => found?.data, createTime: found?.createTime, ref: documentRef(id) };
    },
  });

  return {
    db: {
      collection: () => ({ doc: documentRef }),
      runTransaction: (run: (t: any) => unknown) =>
        run({ get: (target: any) => Promise.resolve(target.read()), set: (ref: any, data: any) => store.written.push([ref.id, data]) }),
    },
    auth: { getUser: (uid: string) => Promise.resolve({ customClaims: { roles: store.roles.get(uid) ?? [] } }) },
  };
});

const AUTHOR = 'author@example.test';
const OTHER = 'other@example.test';
const at = (seconds: number) => Timestamp.fromMillis(1_700_000_000_000 + seconds * 1000);
const CREATED = at(0);

const OLD = '建班立議函字第0810100001號';
const NEW = '建班立議函字第0810100002號';
const NEWER = '建班立議函字第0810100003號';

const snapshot = (number: string, more: object = {}) => ({
  idPrefix: '建班立議函字',
  idNumber: number.slice(-11, -1),
  authorEmail: AUTHOR,
  createdAt: CREATED,
  subject: '主旨',
  ...more,
});

let counter = 0;
/** Records an entry of documents/{docId}/history, as the trigger would have. */
function record(docId: string, seconds: number, changeType: string, data: object, more: object = {}, editor: string | null = AUTHOR) {
  const id = `e${String(++counter).padStart(3, '0')}`;
  const entries = store.history.get(docId) ?? new Map<string, any>();
  entries.set(id, {
    versionId: id,
    changeType,
    snapshot: data,
    editedAt: at(seconds),
    editedBy: { email: editor, uid: editor && `uid:${editor}`, name: null },
    ...more,
  });
  store.history.set(docId, entries);
  return id;
}

const live = (docId: string, seconds: number, data: object) => store.documents.set(docId, { data, createTime: at(seconds) });

async function list(docId: string, before?: string, email = AUTHOR) {
  const result = await listDocumentHistory.run({ data: { docId, before }, auth: { uid: `uid:${email}`, token: { email } } } as any);
  return { versions: JSON.parse(result.versions) as any[], nextBefore: result.nextBefore as string | null };
}
const ids = (result: { versions: any[] }) => result.versions.map((v) => v.versionId);
const revert = (docId: string, versionId: string, email = AUTHOR) =>
  revertDocument.run({ data: { docId, versionId }, auth: { uid: `uid:${email}`, token: { email } } } as any);

/** A document written under OLD, edited, then renamed to NEW. */
function renamed(renamer: string | null = AUTHOR, author = AUTHOR) {
  const created = record(OLD, 10, 'create', snapshot(OLD, { authorEmail: author }), {}, author);
  const edited = record(OLD, 20, 'update', snapshot(OLD, { authorEmail: author, subject: '改過的主旨' }), {}, author);
  const copy = snapshot(NEW, { authorEmail: renamer ?? AUTHOR, subject: '改過的主旨', renamedFrom: OLD });
  live(NEW, 30, copy);
  const moved = record(NEW, 31, 'create', copy, {}, renamer);
  return { created, edited, moved };
}

beforeEach(() => {
  store.documents.clear();
  store.history.clear();
  store.roles.clear();
  store.written = [];
  counter = 0;
});

describe('the history of a document that changed its 公文字號', () => {
  it('goes on into the versions under the old ID, naming them so that they cannot be confused with the new ones', async () => {
    const { created, edited, moved } = renamed();
    const result = await list(NEW);
    expect(ids(result)).toEqual([moved, `${OLD}/${edited}`, `${OLD}/${created}`]);
    expect(result.versions.map((v) => v.renamedFrom)).toEqual([OLD, null, null]);
    expect(result.nextBefore).toBeNull();
  });

  it('follows more than one change, and one back to a number it had before', async () => {
    record(OLD, 10, 'create', snapshot(OLD));
    record(NEW, 20, 'create', snapshot(NEW, { renamedFrom: OLD }));
    record(OLD, 100, 'create', snapshot(OLD, { renamedFrom: NEW }));
    record(OLD, 110, 'update', snapshot(OLD, { subject: '新', renamedFrom: NEW }));
    record(NEWER, 200, 'create', snapshot(NEWER, { renamedFrom: OLD }));
    live(NEWER, 199, snapshot(NEWER, { renamedFrom: OLD }));

    const result = await list(NEWER);
    expect(ids(result)).toEqual(['e005', `${OLD}/e004`, `${OLD}/e003`, `${NEW}/e002`, `${OLD}/e001`]);
    expect(result.versions.map((v) => v.renamedFrom)).toEqual([OLD, null, NEW, OLD, null]);
  });

  it('keeps an edit that was recorded just after the rename', async () => {
    record(OLD, 10, 'create', snapshot(OLD));
    record(NEW, 31, 'create', snapshot(NEW, { renamedFrom: OLD, lastEditedAt: at(29) }));
    const late = record(OLD, 33, 'update', snapshot(OLD, { subject: '最後一筆', lastEditedAt: at(25) }));
    live(NEW, 30, snapshot(NEW, { renamedFrom: OLD }));
    expect(ids(await list(NEW))).toEqual(['e002', `${OLD}/${late}`, `${OLD}/e001`]);
  });

  // The trigger of one write can be far slower than the next one's, so records are not always in the order the writes were made.
  it('follows the change when the creation under the old number was recorded after the one under the new', async () => {
    record(OLD, 40, 'create', snapshot(OLD, { lastEditedAt: at(10) }));
    record(NEW, 31, 'create', snapshot(NEW, { renamedFrom: OLD, lastEditedAt: at(29) }));
    live(NEW, 30, snapshot(NEW, { renamedFrom: OLD }));
    expect(ids(await list(NEW))).toEqual(['e002', `${OLD}/e001`]);
  });

  it('keeps an edit that was recorded ahead of the creation it followed', async () => {
    record(OLD, 12, 'update', snapshot(OLD, { subject: '改', lastEditedAt: at(11) }));
    record(OLD, 13, 'create', snapshot(OLD, { lastEditedAt: at(10) }));
    record(NEW, 31, 'create', snapshot(NEW, { renamedFrom: OLD, lastEditedAt: at(29) }));
    live(NEW, 30, snapshot(NEW, { renamedFrom: OLD }));
    expect(ids(await list(NEW))).toEqual(['e003', `${OLD}/e002`, `${OLD}/e001`]);
  });

  it('is not cut short by a return to the number that was recorded ahead of the change before it', async () => {
    record(OLD, 11, 'create', snapshot(OLD, { lastEditedAt: at(10) }));
    record(NEW, 40, 'create', snapshot(NEW, { renamedFrom: OLD, lastEditedAt: at(20) }));
    record(OLD, 27, 'create', snapshot(OLD, { renamedFrom: NEW, lastEditedAt: at(26) }));
    live(OLD, 26, snapshot(OLD, { renamedFrom: NEW }));
    expect(ids(await list(OLD))).toEqual(['e003', `${NEW}/e002`, `${OLD}/e001`]);
  });

  it('stops where the renamed document began, and before a later one that took the old number', async () => {
    record(OLD, 1, 'create', snapshot(OLD, { createdAt: at(-500), subject: '更早的另一件' }), {}, OTHER);
    const { created, edited, moved } = renamed();
    record(OLD, 40, 'create', snapshot(OLD, { createdAt: at(35), subject: '後來的另一件' }), {}, OTHER);
    record(OLD, 500, 'update', snapshot(OLD, { createdAt: at(35), subject: '後來的另一件（二）' }), {}, OTHER);
    expect(ids(await list(NEW))).toEqual([moved, `${OLD}/${edited}`, `${OLD}/${created}`]);
  });

  it('shows nothing from a document the creator could not have renamed, whatever the new one claims', async () => {
    renamed(AUTHOR, OTHER);
    const result = await list(NEW);
    expect(ids(result)).toEqual(['e003']);
    expect(result.versions[0].renamedFrom).toBeNull();
  });

  it('shows nothing for a claim by a creator the history does not name', async () => {
    renamed(null);
    expect(ids(await list(NEW))).toEqual(['e003']);
  });

  it('shows nothing for a claim to have been a document with another createdAt', async () => {
    record(OLD, 10, 'create', snapshot(OLD, { createdAt: at(-500) }));
    record(NEW, 31, 'create', snapshot(NEW, { renamedFrom: OLD }));
    live(NEW, 30, snapshot(NEW, { renamedFrom: OLD }));
    expect(ids(await list(NEW))).toEqual(['e002']);
  });

  it('follows an unowned document only for someone who holds a steward role', async () => {
    record(OLD, 10, 'create', snapshot(OLD, { authorEmail: 'legacy', published: true, confidentiality: 'Public' }), {}, null);
    record(NEW, 31, 'create', snapshot(NEW, { renamedFrom: OLD }));
    live(NEW, 30, snapshot(NEW, { renamedFrom: OLD }));
    expect(ids(await list(NEW))).toEqual(['e002']);
    store.roles.set(`uid:${AUTHOR}`, ['Speaker']);
    expect(ids(await list(NEW))).toEqual(['e002', `${OLD}/e001`]);
  });

  it('takes a link an administrator recorded on the entry itself, for a change made before documents said where they came from', async () => {
    record(OLD, 10, 'create', snapshot(OLD));
    record(NEW, 31, 'create', snapshot(NEW), { renamedFrom: OLD }, null);
    live(NEW, 30, snapshot(NEW));
    const result = await list(NEW);
    expect(ids(result)).toEqual(['e002', `${OLD}/e001`]);
    expect(result.versions[0].renamedFrom).toBe(OLD);
  });

  it('pages across the rename, from a cursor under either ID', async () => {
    const big = 'x'.repeat(1_500_000);
    record(OLD, 10, 'create', snapshot(OLD, { big }));
    for (const seconds of [11, 12, 13, 14]) record(OLD, seconds, 'update', snapshot(OLD, { big }));
    record(NEW, 31, 'create', snapshot(NEW, { big, renamedFrom: OLD }));
    record(NEW, 32, 'update', snapshot(NEW, { big, renamedFrom: OLD }));
    live(NEW, 30, snapshot(NEW));

    const seen: string[] = [];
    let before: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await list(NEW, before);
      seen.push(...ids(result));
      if (result.nextBefore === null) break;
      before = result.nextBefore;
    }
    expect(seen).toEqual(['e007', 'e006', ...['e005', 'e004', 'e003', 'e002', 'e001'].map((id) => `${OLD}/${id}`)]);
  });

  it('refuses a cursor that is not on the trail', async () => {
    renamed();
    record(NEWER, 5, 'create', snapshot(NEWER));
    await expect(list(NEW, `${NEWER}/e004`)).rejects.toThrow('Invalid cursor.');
    await expect(list(NEW, `${OLD}/nothing`)).rejects.toThrow('Invalid cursor.');
    await expect(list(NEW, 'a/b/c')).rejects.toThrow('Invalid cursor.');
  });

  it('is still only for those who may edit the document as it is now', async () => {
    renamed();
    await expect(list(NEW, undefined, OTHER)).rejects.toThrow('permission');
  });
});

describe('restoring a version from before a change of 公文字號', () => {
  it('brings back its content and leaves the document under the number it has now', async () => {
    const { created } = renamed();
    await revert(NEW, `${OLD}/${created}`);
    expect(store.written).toHaveLength(1);
    const [docId, restored] = store.written[0]!;
    expect(docId).toBe(NEW);
    expect(restored).toMatchObject({
      subject: '主旨',
      idNumber: '0810100002',
      renamedFrom: OLD,
      authorEmail: AUTHOR,
      revertSource: `${OLD}/${created}`,
    });
  });

  it('refuses a version under an ID the trail does not lead to', async () => {
    renamed(AUTHOR, OTHER);
    await expect(revert(NEW, `${OLD}/e001`)).rejects.toThrow('Version not found.');
    expect(store.written).toEqual([]);
  });
});
