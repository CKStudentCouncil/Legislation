// The Firestore reads behind stores/document.ts. A module of its own so that the store, and the public 公文 page that imports it, do not carry
// the Firestore SDK (~180 KB brotli): the store loads this on the first read it actually makes, and a page the server rendered makes none.
import type { DocumentReference } from 'firebase/firestore';
import { and, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import type { LawsuitDocument } from 'stores/document.ts';
import { errorCode } from './firebase-errors.ts';
import { firestoreDb } from './firestore-db.ts';
import { readWithRetry } from './firestore-retry.ts';
import { documentsCollection } from './model-converters.ts';
import type * as models from './models.ts';
import { DocumentConfidentiality } from './models.ts';
import { canNameDocument, getCurrentReign, isLawsuitKey } from './shared-utils.ts';

/** The 公文 with this ID, or null when there is none. Retried on the server for LEGISLATION-K (see readWithRetry). */
export async function readDocument(id: string): Promise<models.Document | null> {
  const docu = await readWithRetry(() => getDoc(doc(documentsCollection(firestoreDb()), id)));
  return docu.exists() ? docu.data() : null;
}

/**
 * The first page of public, published documents of a reign and how many there are. Exact filter/order shape of DocumentsPage's default public
 * query, so the existing composite index covers it, and so the first page can be SSR-rendered as the visible list (not just a crawl hint).
 */
export async function readPublicList(reign?: string): Promise<{ docs: models.Document[]; lastId: string | null; total: number }> {
  const base = query(
    documentsCollection(firestoreDb()),
    and(
      where('reign', '==', reign ?? getCurrentReign()),
      where('published', '==', true),
      where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
    ),
    orderBy('published', 'asc'),
    orderBy('publishedAt', 'desc'),
    orderBy('createdAt', 'desc'),
  );
  const [snap, count] = await readWithRetry(() => Promise.all([getDocs(query(base, limit(10))), getCountFromServer(base)]));
  return { docs: snap.docs.map((d) => d.data() as models.Document), lastId: snap.docs.at(-1)?.id ?? null, total: count.data().count };
}

// The document `ref` names, or null when there is none or this reader may not see it. A key that names nothing reads as permission-denied
// too, because the rules look at `resource.data`.
function readNamed(ref: DocumentReference<models.Document | null>) {
  return readWithRetry(() => getDoc(ref)).catch((e: unknown) => {
    if (errorCode(e) === 'permission-denied' || errorCode(e) === 'not-found') return null;
    // Anything else, a dropped connection above all (readWithRetry has already tried again), must not read as "no document here": the
    // thread would be rendered short, answered 200 and cached at the CDN for up to a day.
    throw e;
  });
}

// Every public, published document filed under the same `lawsuitRoot` as `id`, plus the document `id` names when this reader may read it,
// which is left to the rules as it always was. `id` may be any key a case is filed under (its case number, a 啟字's or 上字's ID) or the ID of
// any document in it. `lawsuitRoot` is written by the threadLawsuit Cloud Function (functions/src/lawsuits.ts), so a thread is at most
// two queries and a lookup, however its documents point at one another.
export async function readLawsuit(id: string, reader: string | null | undefined): Promise<LawsuitDocument[]> {
  const col = documentsCollection(firestoreDb());
  const filedUnder = (root: string) =>
    readWithRetry(() =>
      getDocs(
        query(
          col,
          where('lawsuitRoot', '==', root),
          where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
          where('published', '==', true),
        ),
      ),
    );
  const named = () => (canNameDocument(id) ? readNamed(doc(col, id)) : Promise.resolve(null));
  // Only a signed-in reader can be let see more of the named document than the query returns (a confidential 啟字 they are a viewer of),
  // so only they read it alongside. For anyone else it would be a wasted read, and for a case number, which names no document, a refused one.
  const [filed, namedFirst] = await Promise.all([filedUnder(id), reader ? named() : undefined]);
  let docs = filed.docs;
  let namedDoc = namedFirst;
  if (docs.length === 0) {
    // Nothing is filed under `id` itself, so it names a document filed under another key (a 判決, a 上字, a 啟字 that points at its case
    // number), and that document's lawsuitRoot says which.
    if (namedDoc === undefined) namedDoc = await named();
    const root = namedDoc?.data()?.lawsuitRoot;
    if (isLawsuitKey(root) && root !== id) docs = (await filedUnder(root)).docs;
  }
  // Keyed by the document's key, not getFullId(): a document stranded by an ID edit has idPrefix/idNumber that disagree with its key (see
  // firestore.rules), so two of them could otherwise collapse into one.
  const found = new Map<string, LawsuitDocument>();
  for (const snap of docs) found.set(snap.id, { ...(snap.data() as models.Document), documentId: snap.id });
  if (namedDoc?.exists()) found.set(namedDoc.id, { ...(namedDoc.data() as models.Document), documentId: namedDoc.id });
  return [...found.values()].sort(
    (a, b) => new Date(a.publishedAt ?? a.createdAt).valueOf() - new Date(b.publishedAt ?? b.createdAt).valueOf(),
  );
}
