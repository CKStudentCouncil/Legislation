import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLegislationStore } from 'stores/legislation.ts';
import type { Legislation } from 'src/ts/models.ts';
import { LegislationCategory } from 'src/ts/models.ts';

// A law as the store holds it if its dates came through serialization as strings.
function storedLaw(overrides: Record<string, unknown> = {}): Legislation {
  return JSON.parse(
    JSON.stringify({
      category: LegislationCategory.Constitution,
      content: [],
      createdAt: '2015-03-05T00:00:00.000Z',
      name: '憲法',
      history: [{ amendedAt: '2014-10-28T16:00:00.000Z', brief: '制定' }],
      addendum: [{ createdAt: '2015-03-05T00:00:00.000Z', content: '附則' }],
      ...overrides,
    }),
  ) as Legislation;
}

describe('legislation store getLegislation', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('hands out the history and addendum dates as Dates', () => {
    const store = useLegislationStore();
    store.legislations['law'] = storedLaw();
    const law = store.getLegislation('law')!;
    expect(law.history[0]!.amendedAt).toEqual(new Date('2014-10-28T16:00:00.000Z'));
    expect(law.addendum![0]!.createdAt).toEqual(new Date('2015-03-05T00:00:00.000Z'));
    expect(law.name).toBe('憲法');
  });

  it('writes nothing back to the state it reads', () => {
    const store = useLegislationStore();
    store.legislations['law'] = storedLaw();
    const before = JSON.stringify(store.legislations['law']);
    const law = store.getLegislation('law')!;
    expect(law).not.toBe(store.legislations['law']);
    expect(law.history[0]).not.toBe(store.legislations['law'].history[0]);
    expect(JSON.stringify(store.legislations['law'])).toBe(before);
    expect(typeof store.legislations['law'].history[0]!.amendedAt).toBe('string');
    expect(typeof store.legislations['law'].addendum![0]!.createdAt).toBe('string');
  });

  it('leaves a law without an addendum without one', () => {
    const store = useLegislationStore();
    const stored = storedLaw();
    delete stored.addendum;
    store.legislations['law'] = stored;
    expect('addendum' in store.getLegislation('law')!).toBe(false);
  });

  it('answers null for an id it holds no law under, including prototype keys', () => {
    const store = useLegislationStore();
    expect(store.getLegislation('nope')).toBeNull();
    expect(store.getLegislation('__proto__')).toBeNull();
    expect(store.getLegislation('constructor')).toBeNull();
    expect(store.getLegislation('toString')).toBeNull();
  });
});
