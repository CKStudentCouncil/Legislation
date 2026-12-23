// Helpers that are pure functions of their arguments, so that server-rendered pages and tests can use them without dragging in the
// client-only modules that ts/utils.ts imports (Quasar's Notify, vue-gtag, boot/vuefire's Firebase init, boot/sentry).
import { DocumentSpecificIdentity } from './models.ts';

export function translateNumber(str: string) {
  //@formatter:off
  const numChar = {
    零: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  } as Record<string, number>;
  const levelChar = {
    十: 10,
    百: 100,
    千: 1000,
  } as Record<string, number>;
  //@formatter:on
  if (str.startsWith('十')) str = '一' + str;
  const ary = Array.from(str);
  let temp = 0;
  for (let i = 0; i < ary.length; i++) {
    const char = ary[i];
    if (char === '零') continue;
    const next = ary[i + 1];
    if (next) {
      temp += numChar[char!]! * levelChar[next]!;
      i++;
    } else {
      temp += numChar[char!]!;
    }
  }
  return temp;
}

export function translateNumberToChinese(num: number) {
  const numChar = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const levelChar = ['', '十', '百', '千'];
  const ary = Array.from(num.toString());
  let temp = '';
  for (let i = 0; i < ary.length; i++) {
    const char = ary[i];
    if (char === '0') {
      temp += '零';
      continue;
    }
    temp += numChar[parseInt(char!)]! + levelChar[ary.length - i - 1]!;
  }
  if (temp.startsWith('一十')) temp = temp.slice(1);
  // A round number ends in 零 for every zero digit it has (一百零零); none of them is read out, but a lone 零 (0 itself) is the whole number.
  if (temp.length > 1) temp = temp.replace(/零+$/, '');
  return temp;
}

// The council's dates are Taiwan's, wherever the page is rendered. Without a fixed zone the server (UTC) printed every date stored at
// Taipei midnight as the day before, and the browser then rewrote it in the reader's own format. Only the numbers are taken from Intl:
// the text between them differs between ICU versions (Node puts a thin space before the time where Chrome puts a plain one), which is
// enough to make the browser's first render disagree with the server's.
const taipei = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function taipeiParts(value: Date | number | string | null | undefined) {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(taipei.formatToParts(date).map((part) => [part.type, part.value])) as Record<Intl.DateTimeFormatPartTypes, string>;
}

/** `2026/12/19`, or '' for a missing or unreadable date. */
export function formatDate(value: Date | number | string | null | undefined) {
  const parts = taipeiParts(value);
  return parts ? `${parts.year}/${parts.month}/${parts.day}` : '';
}

/** `2026/12/24 12:10`, or '' for a missing or unreadable date. */
export function formatDateTime(value: Date | number | string | null | undefined) {
  const parts = taipeiParts(value);
  return parts ? `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}` : '';
}

/** The year (Republic of China era), month and day of a date as it falls in Taiwan. */
export function toRocDate(value: Date | number | string) {
  const [year, month, day] = formatDate(value).split('/').map(Number);
  return { year: year! - 1911, month: month!, day: day! };
}

export function getReadableRecipient(specific: DocumentSpecificIdentity[], others: string[]) {
  let s = '';
  for (let i = 0; i < specific.length; i++) {
    if (specific[i]!.firebase == DocumentSpecificIdentity.Other.firebase) {
      s += others.join('、');
    } else {
      s = s.concat(specific[i]!.translation);
    }
    if (i < specific.length - 1) {
      s += '、';
    }
  }
  return s;
}

export async function htmlToText(html: string, wordwrap: number = 130) {
  const { convert } = await import('html-to-text');
  return convert(html, { wordwrap });
}

/**
 * Removes the markup and keeps the text. A tag is a `<` that opens one (a letter, `/`, `!` or `?` follows) and is closed by a `>`, so a `<`
 * written as plain text ("1 < 2", "a <b" at the end) stays where it is instead of taking the rest of the sentence with it. It is a text
 * stripper for descriptions, not a sanitizer, and it does not decode entities.
 */
export function stripHtml(html: string) {
  return html.replace(/<[/!?A-Za-z][^<>]*>/g, '');
}

export function getMeta(title?: string, desc?: string) {
  const parsedTitle = title ? `${title} - 建國中學班聯會法律與公文系統` : '建國中學班聯會法律與公文系統';
  const description = desc ?? '建國中學班聯會內憲章、法律、命令、公文之中央儲存資料庫';
  return {
    title: {
      name: 'title',
      content: parsedTitle,
    },
    ogTitle: {
      property: 'og:title',
      content: parsedTitle,
    },
    twitterTitle: {
      name: 'twitter:title',
      content: parsedTitle,
    },
    description: {
      name: 'description',
      content: description,
    },
    ogDesc: {
      property: 'og:description',
      content: description,
    },
    twitterDesc: {
      name: 'twitter:description',
      content: description,
    },
  };
}
