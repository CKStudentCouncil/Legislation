import { getFirestore } from 'firebase/firestore';
import { firebaseApp } from 'boot/vuefire.ts';

/**
 * The default app's Firestore, from anywhere. vuefire's `useFirestore()` reads the app through Vue's injection, which only works while a
 * component is being set up; this is the same instance without that, for the stores' reads, which run after an `await` (the SDK itself is
 * fetched first, see stores/document.ts) or on the server outside any component.
 */
export function firestoreDb() {
  return getFirestore(firebaseApp);
}
