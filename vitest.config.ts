import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// `getReign()` and friends use local-time getters, so the answer at the Jan/Jul/Aug boundaries depends on the
// machine's zone. Pin it to Taiwan before any worker is spawned (they inherit this process' environment), so CI
// in UTC and a laptop in Taipei agree.
process.env.TZ = 'Asia/Taipei';

// Quasar's `#q-app` wrappers (defineBoot, defineStore, …) are identity functions; the real app gets them through
// an alias that only exists inside `quasar build`, so tests point it at the same file.
const qApp = fileURLToPath(new URL('./node_modules/@quasar/app-vite/exports/wrappers.js', import.meta.url));

/**
 * Unit tests of the app and the SSR server (test/unit). Deliberately NOT built on `#q-app/testing`: that pulls in
 * vite-plugin-checker (a second vue-tsc) and bakes `QUASAR_SERVER` into the bundle statically, which would make
 * the server and client branches impossible to switch between inside one run.
 *
 * `import.meta.env.QUASAR_SERVER` is therefore left undefined (= the browser). A test that needs the SSR branch
 * calls `vi.stubEnv('QUASAR_SERVER', 'true')`, and `vi.unstubAllEnvs()` puts it back.
 *
 * The folder aliases (`src/…`, `boot/…`, `components/…`, `stores/…` …) come from the tsconfig that Quasar generates
 * into .quasar/, so there is still exactly one place that declares them (quasar.config.ts > build.alias).
 */
export default defineConfig({
  plugins: [vue()],
  resolve: {
    tsconfigPaths: true,
    alias: { '#q-app': qApp },
  },
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
    // Processed with the app's code and not loaded as it is, so that a test's vi.mock('firebase/firestore') reaches vuefire's own reads.
    server: { deps: { inline: ['vuefire'] } },
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
