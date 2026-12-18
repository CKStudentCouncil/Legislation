// The one place the Admin SDK is initialised. Every module that needs Firestore or Auth imports `db` / `auth` from here (and so, directly or not,
// imports this first), so nothing depends on which module the runtime happens to load first. It used to be a statement at the top of index.ts that
// had to stay above the other imports, because each of them called `admin.firestore()` while it loaded.
//
// Initialising only when no app exists lets the tests (functions/test/setup.ts) bring their own, pointed at the emulator, before any module loads.
//
// firebase-admin 14 dropped the namespaced API (`admin.apps`, `admin.firestore()`, `admin.auth()`), so this uses the modular entry points.
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

if (getApps().length === 0) {
  initializeApp();
}

export const db = getFirestore();
export const auth = getAuth();
