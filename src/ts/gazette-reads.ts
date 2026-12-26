// The Firestore reads behind stores/gazette.ts, in a module of their own so that the public 公報 pages do not carry the Firestore SDK
// (see document-reads.ts). An issue is plain data, so it needs no converter.
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { firestoreDb } from './firestore-db.ts';
import { readWithRetry } from './firestore-retry.ts';
import type { GazetteIssue } from './gazette.ts';

const issues = () => collection(firestoreDb(), 'gazettes');

/** Every issue, newest first. */
export async function readIssues(): Promise<GazetteIssue[]> {
  const found = await readWithRetry(() => getDocs(query(issues(), orderBy('period', 'desc'))));
  return found.docs.map((d) => d.data() as GazetteIssue);
}

export async function readIssue(period: string): Promise<GazetteIssue | null> {
  const found = await readWithRetry(() => getDoc(doc(issues(), period)));
  return found.exists() ? (found.data() as GazetteIssue) : null;
}

/** The periods of the issues on either side of `period`. A month with nothing to print has no issue, so they need not be adjacent months. */
export async function readNeighbours(period: string): Promise<{ previous: string | null; next: string | null }> {
  const nearest = async (op: '<' | '>', direction: 'asc' | 'desc') => {
    const found = await readWithRetry(() => getDocs(query(issues(), where('period', op, period), orderBy('period', direction), limit(1))));
    return found.docs[0]?.id ?? null;
  };
  const [previous, next] = await Promise.all([nearest('<', 'desc'), nearest('>', 'asc')]);
  return { previous, next };
}
