import { getApps, initializeApp } from 'firebase-admin/app';

// functions/src/firebase.ts initialises the Admin SDK (only when no app exists yet) and every module that needs
// Firestore or Auth imports its `db` / `auth`, so the Admin SDK is touched the moment such a module is imported.
// Initialising here first gives the tests their own app, pointed at the emulator instead of at production
// credentials, before any of those modules load.
//
// A `demo-` project id keeps the client from ever trying real credentials; it only connects if a test points it at
// the emulator (FIRESTORE_EMULATOR_HOST).
if (getApps().length === 0) initializeApp({ projectId: 'demo-cksc-law' });
