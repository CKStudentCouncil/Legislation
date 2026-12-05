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
