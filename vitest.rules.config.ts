import { defineConfig } from 'vitest/config';

/**
 * Firestore security-rules tests (test/rules). They need the Firestore emulator and therefore Java, so they have
 * their own config and script and are not part of `yarn test`:
 *
 *   yarn test:rules     (= firebase emulators:exec --only firestore … "vitest run -c vitest.rules.config.ts")
 *
 * `emulators:exec` starts the emulator, exports FIRESTORE_EMULATOR_HOST, runs this, and shuts it down again.
 * The project id is a `demo-` one on purpose: nothing here can ever reach the real project.
 */
export default defineConfig({
  test: {
    include: ['test/rules/**/*.test.ts'],
    environment: 'node',
    // One emulator, one shared database: files must not run at the same time, or their clearFirestore() calls collide.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
