import { convert } from 'html-to-text';

/** Plain text of a 公文 body (HTML from ProEditor, often pasted from Word), laid out for reading. */
export function htmlToText(html: string): string {
  if (!html) return '';
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
      { selector: 'h1', options: { uppercase: false } },
      { selector: 'h2', options: { uppercase: false } },
      { selector: 'h3', options: { uppercase: false } },
      { selector: 'h4', options: { uppercase: false } },
      { selector: 'h5', options: { uppercase: false } },
      { selector: 'h6', options: { uppercase: false } },
      { selector: 'table', format: 'dataTable', options: { uppercaseHeaderCells: false } },
    ],
  })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\u0027', nbsp: ' ' };

/**
 * The words of an HTML body, cheaply: what search matches against, for every public 公文 at once. Not for display (htmlToText is), but a
 * hundred times faster, which matters when the whole collection is indexed in one request.
 */
export function stripHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head|xml)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(p|div|br|li|tr|h[1-6]|table|ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      }
      return ENTITIES[name.toLowerCase()] ?? entity;
    })
    .replace(/[ \t\u00a0\u3000]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/**
 * The form both sides of a search are compared in: full-width letters and digits folded to ASCII (NFKC), lower case, 台 read as 臺 (the
 * documents write 臺北, people type 台北), and no whitespace at all, so 主文 written with a full-width space between matches 主文.
 */
export function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/台/g, '臺').replace(/\s+/g, '');
}

/** Search terms: the query split on whitespace and list punctuation, normalized, at most ten. */
export function searchTerms(query: string): string[] {
  return [
    ...new Set(
      query
        .split(/[\s,，、;；]+/)
        .map(normalize)
        .filter(Boolean),
    ),
  ].slice(0, 10);
}

/** How many times `term` occurs in `haystack`. */
export function occurrences(haystack: string, term: string): number {
  let count = 0;
  for (let at = haystack.indexOf(term); at >= 0; at = haystack.indexOf(term, at + term.length)) count++;
  return count;
}

/** About `radius` characters either side of the first place `terms` occur in `text`, or its start. */
export function snippet(text: string, terms: string[], radius = 60): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  // Compared in the same folded form, which keeps the length of everything but whitespace (removed from `flat` above already, bar
  // single spaces) and the rare NFKC expansion, so a position found in it is close enough to cut `flat` at.
  const folded = flat.normalize('NFKC').toLowerCase().replace(/台/g, '臺');
  let at = -1;
  for (const term of terms) {
    const found = folded.indexOf(term);
    if (found >= 0 && (at < 0 || found < at)) at = found;
  }
  if (at < 0) at = 0;
  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + radius * 2);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

const DIGITS: Record<string, number> = { 零: 0, 〇: 0, '○': 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/** 5, 五, 十五, 一百零五, 一○五 → the number, or NaN. */
export function parseNumber(text: string): number {
  if (/^\d+$/.test(text)) return parseInt(text, 10);
  if (!text || [...text].some((c) => !(c in DIGITS) && !(c in UNITS))) return NaN;
  // Written digit by digit (一○五), with no 十/百/千 in it.
  if (![...text].some((c) => c in UNITS)) return parseInt([...text].map((c) => DIGITS[c]).join(''), 10);
  let total = 0;
  let digit = 0;
  for (const c of text) {
    if (c in DIGITS) {
      digit = DIGITS[c];
    } else {
      total += (digit || 1) * UNITS[c];
      digit = 0;
    }
  }
  return total + digit;
}

const UNIT_OF_ARTICLE = /^(.+?)(條|章|節|編|款)(.*)$/;

/**
 * One key for every way an article or heading is written, so a request matches the stored title: 第 10 條之 1, 第十條之一, 10-1, 第10-1條
 * all give 條10-1; 第 二 章 and 第2章 give 章2. A bare number is an article (條). Null for something that names no article.
 */
export function articleKey(text: string): string | null {
  let rest = text.normalize('NFKC').replace(/\s+/g, '').replace(/^第/, '');
  let unit = '條';
  const match = UNIT_OF_ARTICLE.exec(rest);
  if (match) {
    unit = match[2];
    rest = match[1] + match[3];
  }
  const parts = rest.split(/之|-|‐|－|—/).filter(Boolean);
  if (parts.length === 0) return null;
  const numbers = parts.map(parseNumber);
  if (numbers.some((n) => Number.isNaN(n))) return null;
  return unit + numbers.join('-');
}

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** YYYY-MM-DD in Taiwan time, which every stored date means (a law's amendment dates are stored as midnight there). */
export function taipeiDate(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.valueOf())) return null;
  return new Date(date.valueOf() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD HH:mm in Taiwan time. */
export function taipeiDateTime(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.valueOf())) return null;
  return new Date(date.valueOf() + TAIPEI_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
}

/** The instant a YYYY-MM-DD Taiwan date starts, or null for anything else. */
export function parseTaipeiDate(text: string): Date | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim());
  if (!match) return null;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(utc)) return null;
  return new Date(utc - TAIPEI_OFFSET_MS);
}
