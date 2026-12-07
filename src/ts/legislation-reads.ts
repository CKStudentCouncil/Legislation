// The Firestore read behind stores/legislation.ts. A module of its own so that the store, and the public law page that imports it, do not
// carry the Firestore SDK (~180 KB brotli): the store loads this on the first read it actually makes, and a page the server rendered makes none.
import { getDoc } from 'firebase/firestore';
import type { Legislation } from './models.ts';
import { firestoreDb } from './firestore-db.ts';
import { legislationDocument } from './model-converters.ts';
import { readWithRetry } from './firestore-retry.ts';

/** The law with this ID, or null when there is none. Retried on the server for LEGISLATION-K (see readWithRetry). */
export async function readLegislation(id: string): Promise<Legislation | null> {
  const doc = await readWithRetry(() => getDoc(legislationDocument(id, firestoreDb())));
  return doc.exists() ? doc.data() : null;
}
