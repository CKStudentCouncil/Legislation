import { defineConfig } from 'vitest/config';

// Same reason as the app's config: dates are formatted and compared in Taiwan time.
process.env.TZ = 'Asia/Taipei';

/**
 * Unit tests of the Cloud Functions (functions/test). Plain Vitest on the TypeScript source: no emulator, no
 * network, no deploy. The tests live outside `src/`, so `tsc` never compiles them into the `lib/` that gets
 * deployed, and `.mts` keeps this config ESM although the package itself is CommonJS.
 */
export default defineConfig({
  // Not the nearest tsconfig, which would be the root one and needs the generated .quasar/tsconfig.json: see tsconfig.vitest.json.
  tsconfig: 'tsconfig.vitest.json',
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Several modules call admin.firestore() / admin.auth() when they are imported. That needs a default app to
    // exist, but never touches the network until something is actually read or written.
    setupFiles: ['test/setup.ts'],
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
