// A stable sort of a list on one key, in the order the two judicial pages have always had their lists in. It replaces `lodash/orderBy` (the only
// thing the app used lodash for) with the same rules: values are compared with `<` and `>` (so `idNumber`, a fixed-width digit string, sorts as
// text), a value that is missing (undefined, null or NaN) counts as greater than any other, which puts it last ascending and first descending,
// and items that compare equal keep the order they came in whichever way the list is sorted.

export type SortDirection = 'asc' | 'desc';

const isMissing = (value: unknown) => value === undefined || value === null || Number.isNaN(value);

function compare(a: unknown, b: unknown): number {
  const aMissing = isMissing(a);
  const bMissing = isMissing(b);
  if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
  return (a as number) > (b as number) ? 1 : (a as number) < (b as number) ? -1 : 0;
}

/** A sorted copy of `items` (nothing, `null` or `undefined` give an empty list). The input is never reordered. */
export function sortBy<T>(items: readonly T[] | null | undefined, key: (item: T) => unknown, direction: SortDirection = 'asc'): T[] {
  const sign = direction === 'desc' ? -1 : 1;
  // Array.prototype.sort is stable, so a comparison of 0 leaves two items in their original order.
  return [...(items ?? [])].sort((a, b) => compare(key(a), key(b)) * sign);
}
