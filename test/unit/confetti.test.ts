// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ constructed: 0, loaded: 0, addConfetti: vi.fn(async () => undefined) }));

vi.mock('js-confetti', () => {
  h.loaded++;
  return {
    default: class {
      constructor() {
        h.constructed++;
      }
      addConfetti = h.addConfetti;
    },
  };
});

beforeEach(() => {
  vi.resetModules();
  h.constructed = 0;
  h.loaded = 0;
  h.addConfetti.mockClear();
  h.addConfetti.mockImplementation(async () => undefined);
});

describe('celebrate', () => {
  it('does not load or build js-confetti until the first celebration', async () => {
    await import('src/ts/confetti.ts');
    expect(h.loaded).toBe(0);
    expect(h.constructed).toBe(0);
  });

  it('builds one instance and reuses it for every celebration', async () => {
    const { celebrate } = await import('src/ts/confetti.ts');
    await celebrate();
    await celebrate();
    await Promise.all([celebrate(), celebrate()]);
    expect(h.constructed).toBe(1);
    expect(h.addConfetti).toHaveBeenCalledTimes(4);
  });

  it('never rejects: a failed animation must not undo a successful publish', async () => {
    h.addConfetti.mockRejectedValueOnce(new Error('canvas gone'));
    const { celebrate } = await import('src/ts/confetti.ts');
    await expect(celebrate()).resolves.toBeUndefined();
  });

  it('builds a fresh instance after a failure rather than keeping the broken one', async () => {
    h.addConfetti.mockRejectedValueOnce(new Error('canvas gone'));
    const { celebrate } = await import('src/ts/confetti.ts');
    await celebrate();
    await celebrate();
    expect(h.constructed).toBe(2);
    expect(h.addConfetti).toHaveBeenCalledTimes(2);
  });
});
