import { describe, expect, it } from 'vitest';
import { DocumentSpecificIdentity } from 'src/ts/models.ts';
import {
  formatDate,
  formatDateTime,
  getMeta,
  getReadableRecipient,
  htmlToText,
  stripHtml,
  toRocDate,
  translateNumber,
  translateNumberToChinese,
} from 'src/ts/text-utils.ts';

describe('translateNumber (Chinese numerals → number)', () => {
  it.each([
    ['零', 0],
    ['一', 1],
    ['九', 9],
    ['十', 10],
    ['十二', 12],
    ['二十', 20],
    ['二十一', 21],
    ['一百', 100],
    ['一百零五', 105],
    ['一百一十', 110],
    ['三千二百', 3200],
    ['一千零二十三', 1023],
  ])('%s → %i', (text, expected) => {
    expect(translateNumber(text)).toBe(expected);
  });
});

describe('translateNumberToChinese (number → Chinese numerals)', () => {
  it.each([
    [0, '零'],
    [5, '五'],
    [10, '十'],
    [11, '十一'],
    [12, '十二'],
    [20, '二十'],
    [21, '二十一'],
    [105, '一百零五'],
    [123, '一百二十三'],
  ])('%i → %s', (num, expected) => {
    expect(translateNumberToChinese(num)).toBe(expected);
  });

  it('round-trips every number from 1 to 9999, the round ones included', () => {
    for (let n = 1; n <= 9999; n++) {
      expect(translateNumber(translateNumberToChinese(n)), String(n)).toBe(n);
    }
  });

  it('reads a round hundred or thousand without a trailing 零', () => {
    expect(translateNumberToChinese(100)).toBe('一百');
    expect(translateNumberToChinese(200)).toBe('二百');
    expect(translateNumberToChinese(110)).toBe('一百一十');
    expect(translateNumberToChinese(1000)).toBe('一千');
    expect(translateNumberToChinese(2020)).toBe('二千零二十');
  });

  it('keeps 零 for zero itself', () => {
    expect(translateNumberToChinese(0)).toBe('零');
  });

  // NOTE (pinned behavior): a run of zeros in the middle is spelled out digit by digit (一千零零一), where a reader would say 一千零一. Nothing
  // numbers a law, chapter or attachment that high, and translateNumber reads either spelling back to the same number.
  it('spells every zero in the middle of a number', () => {
    expect(translateNumberToChinese(1001)).toBe('一千零零一');
  });
});

describe('getReadableRecipient', () => {
  const { Speaker, Chairman, Other } = DocumentSpecificIdentity;

  it('joins the role names with 、', () => {
    expect(getReadableRecipient([Speaker, Chairman], [])).toBe('議長、主席');
  });

  it('puts the free-text recipients where 其他 stands', () => {
    expect(getReadableRecipient([Speaker, Other], ['甲', '乙'])).toBe('議長、甲、乙');
    expect(getReadableRecipient([Other, Speaker], ['甲'])).toBe('甲、議長');
  });

  it('is empty for no recipients', () => {
    expect(getReadableRecipient([], [])).toBe('');
    expect(getReadableRecipient([Other], [])).toBe('');
  });
});

describe('stripHtml', () => {
  it('removes tags and keeps the text', () => {
    expect(stripHtml('<p>第一條 <b>本法</b>依據憲章制定</p>')).toBe('第一條 本法依據憲章制定');
  });

  it('does not decode entities', () => {
    expect(stripHtml('<p>a &amp; b</p>')).toBe('a &amp; b');
  });

  it('keeps a < that is written as text, and the sentence after it', () => {
    expect(stripHtml('1 < 2 and more')).toBe('1 < 2 and more');
    expect(stripHtml('a <b')).toBe('a <b');
    expect(stripHtml('3<5 且 7>4')).toBe('3<5 且 7>4');
  });

  it('still removes the tags around such text', () => {
    expect(stripHtml('<p>1 < 2 <b>and</b> more</p>')).toBe('1 < 2 and more');
  });

  it('removes closing tags, self-closing tags, comments, doctypes and attributes', () => {
    expect(stripHtml('a<br/>b<hr />c</p>d')).toBe('abcd');
    expect(stripHtml('x<!-- note -->y<!DOCTYPE html>z')).toBe('xyz');
    expect(stripHtml('<a href="https://example.com/?a=1" title=\'t\'>link</a>')).toBe('link');
  });
});

describe('getMeta', () => {
  const SITE_NAME = '建國中學班聯會法律與公文系統';

  it('has a default title and description', () => {
    const meta = getMeta();
    expect(meta.title).toEqual({ name: 'title', content: SITE_NAME });
    expect(meta.description.content).toBe('建國中學班聯會內憲章、法律、命令、公文之中央儲存資料庫');
  });

  it('suffixes a page title with the site name', () => {
    expect(getMeta('憲章').title.content).toBe(`憲章 - ${SITE_NAME}`);
  });

  it('keeps the title, Open Graph and Twitter entries in step', () => {
    const meta = getMeta('憲章', '描述');
    expect(meta.ogTitle).toEqual({ property: 'og:title', content: `憲章 - ${SITE_NAME}` });
    expect(meta.twitterTitle).toEqual({ name: 'twitter:title', content: `憲章 - ${SITE_NAME}` });
    expect(meta.description).toEqual({ name: 'description', content: '描述' });
    expect(meta.ogDesc).toEqual({ property: 'og:description', content: '描述' });
    expect(meta.twitterDesc).toEqual({ name: 'twitter:description', content: '描述' });
  });

  it('falls back to the default title for an empty one, but keeps an empty description', () => {
    expect(getMeta('').title.content).toBe(SITE_NAME);
    expect(getMeta('x', '').description.content).toBe('');
  });
});

describe('htmlToText', () => {
  it('converts markup to text', async () => {
    expect(await htmlToText('<p>Hello <b>world</b></p>')).toBe('Hello world');
  });

  it('wraps at the given width', async () => {
    expect(await htmlToText('aaa bbb ccc ddd', 7)).toBe('aaa bbb\nccc ddd');
  });

  it('wraps at 130 characters unless told otherwise', async () => {
    const text = await htmlToText('word '.repeat(40));
    expect(text.split('\n')).toHaveLength(2);
    expect(Math.max(...text.split('\n').map((line) => line.length))).toBeLessThanOrEqual(130);
  });
});

describe('dates, as the pages print them', () => {
  // Midnight in Taipei is 16:00 the day before in UTC, which is what the SSR server runs in.
  const midnight = new Date('2014-04-29T16:00:00Z');

  it('are Taiwan dates whatever zone the runtime is in', () => {
    expect(formatDate(midnight)).toBe('2014/04/30');
    expect(formatDateTime(midnight)).toBe('2014/04/30 00:00');
    expect(toRocDate(midnight)).toEqual({ year: 103, month: 4, day: 30 });
  });

  it('separate the date and the time with a plain space, so that the server and every browser write the same text', () => {
    expect(formatDateTime(new Date('2026-12-24T04:10:00Z'))).toBe('2026/12/24 12:10');
  });

  it('take the string a date is serialized as', () => {
    expect(formatDate(midnight.toISOString())).toBe('2014/04/30');
  });

  it.each([null, undefined, 'not a date'])('are empty for %s', (value) => {
    expect(formatDate(value)).toBe('');
    expect(formatDateTime(value)).toBe('');
  });
});
