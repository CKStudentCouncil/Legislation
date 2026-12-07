import { describe, expect, it } from 'vitest';
import { sortBy } from 'src/ts/sort-by.ts';

const byId = (item: { id?: string | number | null }) => item.id;
// An item is labelled by its tag when it has one (the ones whose id is missing or NaN), and by its id otherwise.
const ids = (items: { id?: string | number | null; tag?: string }[]) => items.map((i) => i.tag ?? i.id);

describe('sortBy', () => {
  it('sorts ascending by default and descending on request', () => {
    const items = [{ id: 2 }, { id: 3 }, { id: 1 }];
    expect(ids(sortBy(items, byId))).toEqual([1, 2, 3]);
    expect(ids(sortBy(items, byId, 'asc'))).toEqual([1, 2, 3]);
    expect(ids(sortBy(items, byId, 'desc'))).toEqual([3, 2, 1]);
  });

  it('compares strings as text, which is right for the fixed-width idNumber', () => {
    const items = [{ id: '07620000010' }, { id: '07620000002' }, { id: '07610009999' }];
    expect(ids(sortBy(items, byId))).toEqual(['07610009999', '07620000002', '07620000010']);
    expect(ids(sortBy(items, byId, 'desc'))).toEqual(['07620000010', '07620000002', '07610009999']);
  });

  it('puts a missing value last ascending and first descending, like lodash orderBy', () => {
    const items = [{ id: 2 }, { tag: 'none' }, { id: 1 }, { id: null, tag: 'null' }, { id: NaN, tag: 'nan' }];
    expect(ids(sortBy(items, byId))).toEqual([1, 2, 'none', 'null', 'nan']);
    expect(ids(sortBy(items, byId, 'desc'))).toEqual(['none', 'null', 'nan', 2, 1]);
  });

  it('keeps items that compare equal in their original order, in both directions', () => {
    const items = [
      { id: 1, tag: 'a' },
      { id: 0, tag: 'b' },
      { id: 1, tag: 'c' },
      { id: 0, tag: 'd' },
    ];
    expect(sortBy(items, byId).map((i) => i.tag)).toEqual(['b', 'd', 'a', 'c']);
    expect(sortBy(items, byId, 'desc').map((i) => i.tag)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('does not reorder its input', () => {
    const items = [{ id: 2 }, { id: 1 }];
    sortBy(items, byId);
    expect(ids(items)).toEqual([2, 1]);
  });

  it('gives an empty list for nothing', () => {
    expect(sortBy(undefined, byId)).toEqual([]);
    expect(sortBy(null, byId)).toEqual([]);
    expect(sortBy([], byId, 'desc')).toEqual([]);
  });
});
