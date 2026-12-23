// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const event = vi.fn();
vi.mock('vue-gtag', () => ({ event }));

/** A fresh module each time: the splits are kept for as long as the page is. */
async function load() {
  vi.resetModules();
  return await import('components/legislation/compare/split.ts');
}

const tracked = () => event.mock.calls.map(([, params]) => (params as { choice_value: string }).choice_value);

describe('the draggable line of a comparison', () => {
  beforeEach(() => {
    window.localStorage.clear();
    event.mockClear();
  });

  it('starts in the middle and keeps each side at a quarter or more', async () => {
    const split = (await load()).useSplit('table');
    expect(split.share).toBe(0.5);
    split.move(0.01);
    expect(split.share).toBe(0.25);
    split.move(0.99);
    expect(split.share).toBe(0.75);
  });

  it('moves every pair of one kind together, and no other kind', async () => {
    const { useSplit } = await load();
    useSplit('rewrite').move(0.6);
    expect(useSplit('rewrite').share).toBe(0.6);
    expect(useSplit('side').share).toBe(0.5);
  });

  it('is left where it was put for the next visit, and counted once', async () => {
    const split = (await load()).useSplit('side');
    split.move(0.62);
    split.keep();
    split.keep();
    expect(tracked()).toEqual(['side_60']);
    expect((await load()).useSplit('side').share).toBe(0.62);
  });

  it('goes back to where it started when reset, forgetting the kept place', async () => {
    const split = (await load()).useSplit('draft', 0.53);
    split.move(0.7);
    split.keep();
    split.reset();
    expect(split.share).toBe(0.53);
    expect(tracked()).toEqual(['draft_70', 'draft_reset']);
    expect((await load()).useSplit('draft', 0.53).share).toBe(0.53);
  });

  it('ignores a kept value that is not a share', async () => {
    window.localStorage.setItem('compare-split:table', 'wide');
    expect((await load()).useSplit('table').share).toBe(0.5);
    window.localStorage.setItem('compare-split:table', '9');
    expect((await load()).useSplit('table').share).toBe(0.75);
  });
});
