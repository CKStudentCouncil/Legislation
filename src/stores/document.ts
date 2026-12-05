import { acceptHMRUpdate, defineStore } from 'pinia';
import type * as models from 'src/ts/models.ts';
import { hasOwn, isLawsuitKey } from 'src/ts/shared-utils.ts';

// The reads live in src/ts/document-reads.ts and are loaded by the actions below on their first use, so this store (and the public pages that import
// it) does not bring the Firestore SDK with it: a page the server rendered is hydrated from the serialized state and reads nothing.
const reads = () => import('src/ts/document-reads.ts');

// Keep the Firestore key with each thread entry: legacy ID fields can disagree with it or match another document's fields.
export type LawsuitDocument = models.Document & { documentId: string };

// One case's thread as it was built for one reader.
export interface LawsuitThread {
  docs: LawsuitDocument[];
  // Whom the reads went out as: a signed-in reader's uid, null for an anonymous one, undefined when the browser did not know yet.
  reader: string | null | undefined;
  // Built by the server render. That is anonymous too, but it can reach the browser as a CDN copy up to a day old.
  server: boolean;
  // When it was read, in ms since the epoch by the clock of whoever read it (the server's, for a server-built one).
  builtAt: number;
}

// How old a thread the server rendered may be and still stand in, for an anonymous reader, for the one their browser would read itself.
// The server reads as nobody and so does an anonymous browser, so the two threads can differ only by what changed in between; the
// CDN holds a page for ten minutes (s-maxage) before it is refreshed, so within this a copy is as fresh as the page itself is meant to be.
// Older than this, it may be one of the day-old copies served while the CDN refreshes, and the browser reads again.
const SERVER_THREAD_FRESH_MS = 15 * 60_000;

function isFreshServerThread(thread: LawsuitThread): boolean {
  const age = Date.now() - thread.builtAt;
  // A negative age is a browser clock behind the server's: nothing can be said of the copy then, so it is not trusted.
  return age >= 0 && age < SERVER_THREAD_FRESH_MS;
}

/**
 * A copy of `d` with the `getFullId` method re-attached and serialized date strings turned back into `Date`s.
 * Methods can't survive Firestore <-> Pinia (SSR) serialization, so every getter that hands a Document to the UI runs this first (mirrors
 * the model converter's intent). It returns a copy and never writes to `d`: the getters are read during render, and `d` is the state that
 * Quasar serializes into the page.
 */
function rehydrate<T extends models.Document>(d: T): T {
  return {
    ...d,
    createdAt: new Date(d.createdAt),
    publishedAt: d.publishedAt ? new Date(d.publishedAt) : null,
    meetingTime: d.meetingTime ? new Date(d.meetingTime) : null,
    // Deliberately not formatDocumentId(), and kept in the shape the state's own getFullId has (the converter's): that one is serialized as
    // its *source text* and evaluated by the browser in the global scope, so it may use only `this`; a call to an import would be a
    // ReferenceError there. Keeping this one the same means a document reads the same whichever of the two it carries.
    getFullId: function (this: Pick<models.Document, 'idPrefix' | 'idNumber'>) {
      return `${this.idPrefix}第${this.idNumber}號`;
    },
  };
}

// Threads are filed under '#' + the route's id, never the bare id. The id is whatever the visitor put in `/document/judicial/lawsuit/:id`,
// and every id is cached, found or not: a bare `__proto__` would replace the state's prototype, `constructor` would reach a built-in shared
// by every SSR request, and Vue's own flags (`__v_raw`, `__v_isReactive`, `__v_skip`) are answered by the reactive proxy itself, so no
// own-property test closes them all. No such key starts with '#'.
function lawsuitSlot(id: string): string {
  return '#' + id;
}

// Typed as the state function's return type rather than with `{} as Record<…>` on each field: typescript-eslint's
// no-unnecessary-type-assertion calls those assertions unnecessary (Pinia's StateTree accepts anything), and its
// autofix would collapse each map to `{}`.
interface DocumentState {
  document: Record<string, models.Document>;
  // First page of public, published documents, SSR-rendered as the visible list on /document.
  publicList: models.Document[];
  // Total count matching the default public query (the "共 N 件" figure).
  publicListTotal: number;
  // The Firestore key of the last document of publicList (the data itself does not carry it), so the browser can continue the list after it
  // instead of reading the first page again.
  publicListLastId: string | null;
  // Per-prosecution document threads for SSR-rendered judicial lawsuit pages, filed by lawsuitSlot().
  lawsuits: Record<string, LawsuitThread>;
}

export const useDocumentStore = defineStore('document', {
  state: (): DocumentState => ({
    document: {},
    publicList: [],
    publicListTotal: 0,
    publicListLastId: null,
    lawsuits: {},
  }),
  getters: {
    getDocument: (state) => {
      return (document: string): models.Document | null => {
        // Own entries only: the id comes from the `/document/:id` route, and a key such as `__proto__` or
        // `constructor` would otherwise resolve through the prototype chain to a built-in shared by every SSR
        // request. The entry is read first so the lookup stays reactive.
        // (An entry is only ever stored for a document that exists, which no Vue flag key can name.)
        if (state.document[document] && hasOwn(state.document, document)) {
          return rehydrate(state.document[document]);
        }
        return null;
      };
    },
    getPublicList: (state): models.Document[] => state.publicList.map(rehydrate),
    getLawsuit: (state) => {
      return (id: string): LawsuitDocument[] | null => state.lawsuits[lawsuitSlot(id)]?.docs.map(rehydrate) ?? null;
    },
  },
  actions: {
    async loadDocument(document: string): Promise<models.Document | null> {
      if (this.document[document] && hasOwn(this.document, document)) return this.getDocument(document);
      const found = await (await reads()).readDocument(document);
      if (found) {
        this.document[document] = found;
        return this.document[document];
      } else {
        console.error('No such document!');
        return null;
      }
    },
    async loadPublicList(reign?: string): Promise<models.Document[]> {
      if (this.publicList.length) return this.getPublicList;
      const { docs, lastId, total } = await (await reads()).readPublicList(reign);
      this.publicList = docs;
      this.publicListLastId = lastId;
      this.publicListTotal = total;
      return this.getPublicList;
    },
    /**
     * The thread `id` belongs to, read as `reader` (src/ts/auth.ts `currentReader`: a uid, null when signed out, undefined while the
     * browser does not know yet; the server always reads as nobody). A thread already built in this runtime for the same, known reader is
     * handed back as it is. In the browser the server's copy never counts as built: it may be a CDN copy hours old.
     */
    async loadLawsuit(id: string, reader?: string | null): Promise<LawsuitDocument[]> {
      const server = !!import.meta.env.QUASAR_SERVER;
      const readAs = server ? null : reader;
      const cached = this.lawsuits[lawsuitSlot(id)];
      if (cached && cached.server === server && readAs !== undefined && cached.reader === readAs) return this.getLawsuit(id)!;
      // An anonymous reader's browser and the server read under the same rules, so a thread the server built a moment ago is the one the
      // browser would read: it does not read every visitor's thread again (one read per document of it, for each visit). Not for a signed-in
      // reader, who may see more than the server could; not for an empty thread, which is cheap to check and the case a new filing changes.
      if (cached && !server && cached.server && readAs === null && cached.docs.length > 0 && isFreshServerThread(cached)) {
        return this.getLawsuit(id)!;
      }
      const docs = isLawsuitKey(id) ? await (await reads()).readLawsuit(id, readAs) : [];
      this.lawsuits[lawsuitSlot(id)] = { docs, reader: readAs, server, builtAt: Date.now() };
      return this.getLawsuit(id)!;
    },
  },
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useDocumentStore, import.meta.hot));
}
