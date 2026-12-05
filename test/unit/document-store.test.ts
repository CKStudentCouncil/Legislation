import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDocumentStore } from 'stores/document.ts';
import type { LawsuitDocument } from 'stores/document.ts';
import { makeDocument } from './helpers/fixtures.ts';

// What the browser receives for a store document is the *source text* of every function on it (Quasar serializes the store with
// serialize-javascript, which emits fn.toString()), evaluated in the global scope. The store's getters hand out a copy with a getFullId of
// the same shape, so that function too may use only `this` — an import would be a ReferenceError in the page.
function revive(fn: unknown): (this: { idPrefix: string; idNumber: string }) => string {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- evaluating the function's source in a bare scope is exactly what the browser does
  return new Function(`return (${String(fn)})`)() as never;
}

// As the state looks after the browser has evaluated the server's blob, if the dates had come through as strings and no method had survived.
function plainDocument(overrides: Record<string, unknown> = {}) {
  return JSON.parse(JSON.stringify({ ...makeDocument(), getFullId: undefined, ...overrides }));
}

describe('document store', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('rehydrates a stored document with a getFullId whose source stands alone', () => {
    const store = useDocumentStore();
    store.document['建班主公字第0801001號'] = plainDocument();
    const doc = store.getDocument('建班主公字第0801001號')!;
    expect(doc.getFullId()).toBe('建班主公字第0801001號');
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the function is taken off the document on purpose: the serializer ships it alone
    expect(revive(doc.getFullId).call({ idPrefix: '建班主公字', idNumber: '0801001' })).toBe('建班主公字第0801001號');
    expect(doc.createdAt).toBeInstanceOf(Date);
  });

  it('rehydrates the public list the same way', () => {
    const store = useDocumentStore();
    store.publicList = [plainDocument()];
    const [first] = store.getPublicList;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the function is taken off the document on purpose: the serializer ships it alone
    expect(revive(first!.getFullId).call({ idPrefix: '建班主公字', idNumber: '0801001' })).toBe('建班主公字第0801001號');
    expect(first!.createdAt).toBeInstanceOf(Date);
  });

  it('answers null for an id it holds no document under, including prototype keys', () => {
    const store = useDocumentStore();
    expect(store.getDocument('nope')).toBeNull();
    expect(store.getDocument('__proto__')).toBeNull();
    expect(store.getDocument('constructor')).toBeNull();
  });

  // The getters run during render, and the state is what gets serialized into the page: neither may be written to by a read.
  describe('getters do not write to the state they read', () => {
    it('getDocument', () => {
      const store = useDocumentStore();
      const stored = plainDocument({ meetingTime: '2025-10-01T08:00:00.000Z', publishedAt: '2025-10-02T08:00:00.000Z' });
      store.document['建班主公字第0801001號'] = stored;
      const before = JSON.stringify(store.document['建班主公字第0801001號']);

      const doc = store.getDocument('建班主公字第0801001號')!;

      expect(doc).not.toBe(store.document['建班主公字第0801001號']);
      expect(doc.meetingTime).toEqual(new Date('2025-10-01T08:00:00.000Z'));
      expect(doc.publishedAt).toEqual(new Date('2025-10-02T08:00:00.000Z'));
      expect(JSON.stringify(store.document['建班主公字第0801001號'])).toBe(before);
      expect(typeof store.document['建班主公字第0801001號']!.createdAt).toBe('string');
      expect(store.document['建班主公字第0801001號']).not.toHaveProperty('getFullId');
    });

    it('getPublicList', () => {
      const store = useDocumentStore();
      store.publicList = [plainDocument()];
      const before = JSON.stringify(store.publicList);
      const [first] = store.getPublicList;
      expect(first).not.toBe(store.publicList[0]);
      expect(JSON.stringify(store.publicList)).toBe(before);
      expect(typeof store.publicList[0]!.createdAt).toBe('string');
    });

    it('getLawsuit, and keeps each entry’s Firestore key', () => {
      const store = useDocumentStore();
      const stored: LawsuitDocument = { ...plainDocument(), documentId: '政判字第1號' };
      store.lawsuits['#政字第1號'] = { docs: [stored], reader: null, server: false, builtAt: Date.now() };
      const before = JSON.stringify(store.lawsuits['#政字第1號']);
      const docs = store.getLawsuit('政字第1號')!;
      expect(docs).toHaveLength(1);
      expect(docs[0]!.documentId).toBe('政判字第1號');
      expect(docs[0]!.createdAt).toBeInstanceOf(Date);
      expect(JSON.stringify(store.lawsuits['#政字第1號'])).toBe(before);
    });

    it('reads the same value on every call', () => {
      const store = useDocumentStore();
      store.document['建班主公字第0801001號'] = plainDocument();
      const a = store.getDocument('建班主公字第0801001號')!;
      const b = store.getDocument('建班主公字第0801001號')!;
      expect(a.createdAt).toEqual(b.createdAt);
      expect(a.getFullId()).toBe(b.getFullId());
    });
  });

  it('answers null for a lawsuit it holds no thread for', () => {
    expect(useDocumentStore().getLawsuit('政字第1號')).toBeNull();
  });
});
