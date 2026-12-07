import type { Change, DocumentSnapshot, FirestoreEvent } from 'firebase-functions/firestore';

/** What a trigger on `documents/{docId}` or `legislation/{docId}` is handed when that document is written. */
export type WriteEvent = FirestoreEvent<Change<DocumentSnapshot> | undefined, { docId: string }>;
