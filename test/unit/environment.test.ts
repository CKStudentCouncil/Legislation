import { describe, expect, it, vi } from 'vitest';

// These pin the assumptions every other test relies on, so a broken setup fails here with a clear name
// instead of as a confusing failure somewhere else.
describe('test environment', () => {
  it('runs in Taiwan time, whatever the machine zone is', () => {
    // getReign() uses local getters; UTC+8 is a getTimezoneOffset() of -480.
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-480);
  });

  it("resolves Quasar's #q-app wrappers to real (identity) functions", async () => {
    const { defineBoot, defineStore } = await import('#q-app');
    const fn = () => 1;
    expect(defineBoot(fn as never)).toBe(fn);
    expect(defineStore(fn as never)).toBe(fn);
  });

  it('resolves the folder aliases declared in quasar.config.ts', async () => {
    // `src/…` is the alias; model-converters.ts itself imports vuefire and firebase/firestore, so this also
    // proves those load under plain Node.
    const converters = await import('src/ts/model-converters.ts');
    expect(typeof converters.documentConverter.toFirestore).toBe('function');
    const utils = await import('src/ts/shared-utils.ts');
    expect(typeof utils.getReign).toBe('function');
  });

  it('treats the code as running in the browser unless a test says otherwise', () => {
    expect(import.meta.env.QUASAR_SERVER).toBeFalsy();
    vi.stubEnv('QUASAR_SERVER', 'true');
    expect(import.meta.env.QUASAR_SERVER).toBeTruthy();
    vi.unstubAllEnvs();
    expect(import.meta.env.QUASAR_SERVER).toBeFalsy();
  });
});
