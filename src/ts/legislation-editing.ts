// Rules the legislation editors share: the manage page edits a law in place and the draft-amendment page edits a copy, but both name a new
// clause and tidy what was typed in the same way. Pure, so it can be tested without either page.
import type { ContentType } from './models.ts';
import { translateNumber, translateNumberToChinese } from './text-utils.ts';

const NUMBERS = /[\d零一二三四五六七八九十百千]+/g;
const CHINESE_NUMBERS = /[零一二三四五六七八九十百千]+/g;

/**
 * The title for a new piece of content of `type`: the number after the highest one already used by content of the same type, as
 * `第 N 條` (or 章, 節, …), with N in digits or in Chinese numerals as the type prescribes. A title such as `第 十二-1 條` counts as 12.
 */
export function generateContentTitle(existing: readonly { type: { firebase: string }; title: string }[], type: ContentType): string {
  let last = 0;
  for (const content of existing) {
    if (content.type.firebase == type.firebase) {
      const title = content.title.split('-')[0]?.match(NUMBERS);
      if (title) {
        const count = parseInt(title[0].replace(CHINESE_NUMBERS, (c) => translateNumber(c).toString()));
        if (count > last) {
          last = count;
        }
      }
    }
  }
  return `第 ${type.arabicOrdinal ? last + 1 : translateNumberToChinese(last + 1)} ${type.translation}`;
}

/**
 * The ID for the next law of a category: its `idPrefix` and the number after the highest one in `existingIds`, padded to three digits. An ID
 * that does not start with the prefix, or whose rest is not a number, does not count (a lenient `parseInt`, as the IDs have always been read).
 */
export function nextLegislationId(existingIds: readonly string[], idPrefix: string): string {
  let last = 0;
  for (const id of existingIds) {
    if (!id.startsWith(idPrefix)) continue;
    const num = parseInt(id.slice(idPrefix.length));
    if (!isNaN(num)) last = Math.max(last, num);
  }
  return idPrefix + (last + 1).toString().padStart(3, '0');
}

/** The text of a clause as it is stored: half-width `,` `;` `:` become their full-width forms, and the ends are trimmed. */
export function normalizeClauseText(content: string): string;
export function normalizeClauseText(content: string | undefined): string | undefined;
export function normalizeClauseText(content: string | undefined): string | undefined {
  return content?.replaceAll(',', '，').replaceAll(';', '；').replaceAll(':', '：').trim();
}

/** A clause's subtitle as it is stored: the 【 】 brackets the reader adds around it are not part of it. */
export function normalizeClauseSubtitle(subtitle: string): string;
export function normalizeClauseSubtitle(subtitle: string | undefined): string | undefined;
export function normalizeClauseSubtitle(subtitle: string | undefined): string | undefined {
  return subtitle?.replaceAll('【', '').replaceAll('】', '');
}

// A law's content is one array, and every item stores its own `index`. The manage page used to treat that `index` as the item's position in
// the array, but deleting an item (arrayRemove) left a gap, adding one at the end reused a number already taken, and from then on editing
// 第 N 條 overwrote the item after it. The helpers below work on positions, never on the stored numbers, and number the result 0, 1, 2, …
// again, so a law that already has gaps or duplicates is repaired by the next save.

/** `items` numbered by position: each a copy whose `index` is where it stands. */
export function renumberContent<T extends { index: number }>(items: readonly T[]): T[] {
  return items.map((item, index) => ({ ...item, index }));
}

/** `items` with the one at `position` replaced by `item`, renumbered. */
export function replacingContent<T extends { index: number }>(items: readonly T[], position: number, item: T): T[] {
  if (!Number.isInteger(position) || position < 0 || position >= items.length) throw new RangeError(`No content at position ${position}`);
  return renumberContent(items.map((old, i) => (i === position ? item : old)));
}

/** `items` with `item` put at `position` (the end when it is the length), renumbered. */
export function insertingContent<T extends { index: number }>(items: readonly T[], position: number, item: T): T[] {
  if (!Number.isInteger(position) || position < 0 || position > items.length) throw new RangeError(`Cannot insert at position ${position}`);
  return renumberContent([...items.slice(0, position), item, ...items.slice(position)]);
}

/** `items` without the one at `position`, renumbered. */
export function removingContent<T extends { index: number }>(items: readonly T[], position: number): T[] {
  if (!Number.isInteger(position) || position < 0 || position >= items.length) throw new RangeError(`No content at position ${position}`);
  return renumberContent(items.filter((_, i) => i !== position));
}

/**
 * Where, in `live`, the item a draft change was written against now stands, or -1. A draft remembers the item's stored `index`, but that number
 * moves whenever the law is renumbered (an insert, a drag, a deletion, or the repair in the helpers above), and then points at a neighbour. So
 * the number is trusted only while the item there still has the title the draft saw; otherwise the item is the one with that title, if exactly
 * one has it. With no title to check (an exported draft keeps only the number of an unchanged item), the number is all there is.
 */
export function findOriginalPosition(
  live: readonly { index: number; title: string }[],
  originalIndex: number | undefined,
  originalTitle: string | undefined,
): number {
  if (originalTitle === undefined) return live.findIndex((item) => item.index === originalIndex);
  const atIndex = live.findIndex((item) => item.index === originalIndex && item.title === originalTitle);
  if (atIndex !== -1) return atIndex;
  const byTitle = live.flatMap((item, position) => (item.title === originalTitle ? [position] : []));
  return byTitle.length === 1 ? byTitle[0]! : -1;
}
