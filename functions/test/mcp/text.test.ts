import { describe, expect, it } from 'vitest';
import {
  articleKey,
  htmlToText,
  normalize,
  occurrences,
  parseNumber,
  parseTaipeiDate,
  searchTerms,
  snippet,
  stripHtml,
  taipeiDate,
  taipeiDateTime,
} from '../../src/mcp/text';

describe('htmlToText', () => {
  it('is the empty string for empty input', () => {
    expect(htmlToText('')).toBe('');
  });

  it('puts paragraphs on separate lines and collapses runs of blank lines', () => {
    expect(htmlToText('<p>主文</p><p></p><p></p><p>說明</p>')).toBe('主文\n\n說明');
  });

  it('does not upper-case headings (html-to-text would by default)', () => {
    expect(htmlToText('<h1>abc 公告</h1>')).toBe('abc 公告');
  });

  it('skips images entirely', () => {
    expect(htmlToText('<p>前<img src="https://example.com/a.png" alt="圖片">後</p>')).toBe('前後');
  });

  it('hides a link target that is the same as its text, and shows it otherwise', () => {
    expect(htmlToText('<a href="https://law.cksc.tw">https://law.cksc.tw</a>')).toBe('https://law.cksc.tw');
    expect(htmlToText('<a href="https://law.cksc.tw/x">本系統</a>')).toBe('本系統 [https://law.cksc.tw/x]');
  });

  it('lays a table out as rows without upper-casing the header cells', () => {
    const text = htmlToText('<table><tr><th>項目</th><th>abc</th></tr><tr><td>一</td><td>二</td></tr></table>');
    expect(text).toContain('abc');
    expect(text).not.toContain('ABC');
    expect(text).toContain('項目');
    expect(text).toContain('一');
  });

  it('does not wrap long lines', () => {
    const long = '字'.repeat(500);
    expect(htmlToText(`<p>${long}</p>`)).toBe(long);
  });

  it('trims the result', () => {
    expect(htmlToText('<p>  內文  </p>')).toBe('內文');
  });
});

describe('stripHtml', () => {
  it('removes tags and turns block-level tags into line breaks', () => {
    expect(stripHtml('<p>主旨：公告</p><p>說明：如下</p>')).toBe('主旨：公告\n說明：如下');
    expect(stripHtml('一<br>二<br/>三')).toBe('一\n二\n三');
    expect(stripHtml('<ul><li>甲</li><li>乙</li></ul>')).toBe('甲\n乙');
  });

  it('turns inline tags into a space, not a line break', () => {
    expect(stripHtml('<b>a</b><i>b</i>')).toBe('a b');
  });

  it('drops comments and style/script/head/xml elements with their contents', () => {
    expect(stripHtml('a<!-- hidden -->b')).toBe('a b');
    expect(stripHtml('x<style>p{color:red}</style>y')).toBe('x y');
    expect(stripHtml('x<script>alert(1)</script>y')).toBe('x y');
    expect(stripHtml('<head><title>t</title></head>body')).toBe('body');
    expect(stripHtml('x<xml><o:p>word</o:p></xml>y')).toBe('x y');
    expect(stripHtml('x<SCRIPT type="text/javascript">alert(1)</SCRIPT>y')).toBe('x y');
  });

  it('decodes named, decimal and hexadecimal entities', () => {
    expect(stripHtml('a&amp;b &lt;c&gt; &quot;d&quot; &apos;e&apos;')).toBe('a&b <c> "d" \'e\'');
    expect(stripHtml('&#20013;&#x6587;&#X5B57;')).toBe('中文字');
    expect(stripHtml('a&nbsp;b')).toBe('a b');
    expect(stripHtml('&AMP;')).toBe('&');
  });

  it('leaves an unknown named entity as written and blanks an out-of-range numeric one', () => {
    expect(stripHtml('a&bogus;b')).toBe('a&bogus;b');
    expect(stripHtml('a&#0;b')).toBe('a b');
    expect(stripHtml('a&#1114112;b')).toBe('a b');
  });

  it('collapses horizontal whitespace, including NBSP and the ideographic space, but keeps line breaks', () => {
    expect(stripHtml('主文\u3000\u3000說明\u00a0\u00a0end')).toBe('主文 說明 end');
    expect(stripHtml('a \n \n b')).toBe('a\nb');
  });

  it('is the empty string for empty input', () => {
    expect(stripHtml('')).toBe('');
  });
});

describe('normalize', () => {
  it('folds full-width letters and digits to ASCII (NFKC)', () => {
    expect(normalize('ＡＢＣ１２３')).toBe('abc123');
  });

  it('lower-cases', () => {
    expect(normalize('ABC Def')).toBe('abcdef');
  });

  it('reads 台 as 臺', () => {
    expect(normalize('台北')).toBe('臺北');
    expect(normalize('臺北')).toBe('臺北');
    expect(normalize('台北')).toBe(normalize('臺北'));
  });

  it('removes all whitespace, including the full-width space and newlines', () => {
    expect(normalize('主\u3000文')).toBe('主文');
    expect(normalize(' a \t b \n c ')).toBe('abc');
  });

  it('is the empty string for empty or whitespace-only input', () => {
    expect(normalize('')).toBe('');
    expect(normalize(' \u3000\n')).toBe('');
  });

  it('is idempotent', () => {
    const once = normalize('台北\u3000ＡＢＣ １２３');
    expect(normalize(once)).toBe(once);
  });
});

describe('searchTerms', () => {
  it('splits on whitespace and on list punctuation (ASCII and full-width)', () => {
    expect(searchTerms('預算 決算')).toEqual(['預算', '決算']);
    expect(searchTerms('預算,決算，審議、罷免;連署；通過')).toEqual(['預算', '決算', '審議', '罷免', '連署', '通過']);
    expect(searchTerms('預算\u3000決算')).toEqual(['預算', '決算']);
  });

  it('normalizes each term', () => {
    expect(searchTerms('台北 ＡＢＣ')).toEqual(['臺北', 'abc']);
  });

  it('drops empty terms and duplicates, keeping the first of each', () => {
    expect(searchTerms('  ,，、 ')).toEqual([]);
    expect(searchTerms('')).toEqual([]);
    expect(searchTerms('預算 預算 決算 預算')).toEqual(['預算', '決算']);
    // Duplicates are found after normalization.
    expect(searchTerms('ABC abc ＡＢＣ')).toEqual(['abc']);
  });

  it('keeps at most ten terms', () => {
    const terms = searchTerms('a b c d e f g h i j k l');
    expect(terms).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
  });
});

describe('occurrences', () => {
  it('counts non-overlapping occurrences', () => {
    expect(occurrences('預算決算預算', '預算')).toBe(2);
    expect(occurrences('aaaa', 'aa')).toBe(2);
    expect(occurrences('aaa', 'aa')).toBe(1);
  });

  it('is zero when absent or when the haystack is empty', () => {
    expect(occurrences('abc', 'x')).toBe(0);
    expect(occurrences('', 'x')).toBe(0);
  });
});

describe('snippet', () => {
  it('returns the whole text, with no ellipsis, when it is short', () => {
    expect(snippet('短短的內文', ['內文'])).toBe('短短的內文');
  });

  it('collapses whitespace and trims', () => {
    expect(snippet('  a \n\n b\t c  ', ['b'])).toBe('a b c');
  });

  it('starts from the beginning when no term is found', () => {
    const text = 'x'.repeat(300);
    const out = snippet(text, ['沒有']);
    expect(out).toBe(`${'x'.repeat(120)}…`);
  });

  it('cuts `radius` characters before and twice that after the first term, with an ellipsis on each cut side', () => {
    const text = `${'前'.repeat(100)}關鍵字${'後'.repeat(200)}`;
    const out = snippet(text, ['關鍵字'], 10);
    expect(out).toBe(`…${'前'.repeat(10)}關鍵字${'後'.repeat(17)}…`);
  });

  it('centres on the EARLIEST of several terms', () => {
    const text = `${'a'.repeat(50)}late${'b'.repeat(5)}early${'c'.repeat(50)}`;
    // 'early' is listed first but 'late' occurs first in the text: position decides, not term order.
    const out = snippet(text, ['early', 'late'], 5);
    expect(out.startsWith('…aaaaalate')).toBe(true);
  });

  it('matches in the folded form (full-width, case, 台/臺) but cuts the original text', () => {
    const text = `${'前'.repeat(100)}台北ＡＢＣ${'後'.repeat(100)}`;
    const out = snippet(text, ['臺北abc'], 5);
    expect(out).toContain('台北ＡＢＣ');
    expect(out.startsWith('…')).toBe(true);
  });

  it('is empty for empty text', () => {
    expect(snippet('', ['x'])).toBe('');
  });

  it('defaults to a radius of 60', () => {
    const text = `${'前'.repeat(100)}關${'後'.repeat(200)}`;
    const out = snippet(text, ['關']);
    expect(out).toBe(`…${'前'.repeat(60)}關${'後'.repeat(119)}…`);
  });
});

describe('parseNumber', () => {
  it('reads ASCII digits', () => {
    expect(parseNumber('5')).toBe(5);
    expect(parseNumber('105')).toBe(105);
    expect(parseNumber('007')).toBe(7);
  });

  it('reads single Chinese digits, including the alternative zero and two', () => {
    expect(parseNumber('五')).toBe(5);
    expect(parseNumber('零')).toBe(0);
    expect(parseNumber('〇')).toBe(0);
    expect(parseNumber('○')).toBe(0);
    expect(parseNumber('兩')).toBe(2);
  });

  it('reads tens, hundreds and thousands', () => {
    expect(parseNumber('十')).toBe(10);
    expect(parseNumber('十五')).toBe(15);
    expect(parseNumber('二十')).toBe(20);
    expect(parseNumber('二十三')).toBe(23);
    expect(parseNumber('一百零五')).toBe(105);
    expect(parseNumber('百')).toBe(100);
    expect(parseNumber('一千二百三十四')).toBe(1234);
    expect(parseNumber('兩百')).toBe(200);
  });

  it('reads digit-by-digit numbers with no unit', () => {
    expect(parseNumber('一○五')).toBe(105);
    expect(parseNumber('一〇五')).toBe(105);
    expect(parseNumber('二零二五')).toBe(2025);
  });

  it('is NaN for anything else', () => {
    expect(parseNumber('')).toBeNaN();
    expect(parseNumber('abc')).toBeNaN();
    expect(parseNumber('五x')).toBeNaN();
    expect(parseNumber('1.5')).toBeNaN();
    expect(parseNumber('-3')).toBeNaN();
  });

  it('does not NFKC-fold: full-width digits are not read here (articleKey folds before calling)', () => {
    expect(parseNumber('１２')).toBeNaN();
  });
});

describe('articleKey', () => {
  it('gives every way of writing an article one key', () => {
    const key = '條10-1';
    expect(articleKey('第 10 條之 1')).toBe(key);
    expect(articleKey('第十條之一')).toBe(key);
    expect(articleKey('10-1')).toBe(key);
    expect(articleKey('第10-1條')).toBe(key);
    expect(articleKey('第１０條之１')).toBe(key);
  });

  it('treats a bare number as an article', () => {
    expect(articleKey('6')).toBe('條6');
    expect(articleKey('第六條')).toBe('條6');
    expect(articleKey('六')).toBe('條6');
  });

  it('keys headings by their unit', () => {
    expect(articleKey('第 二 章')).toBe('章2');
    expect(articleKey('第2章')).toBe('章2');
    expect(articleKey('第三節')).toBe('節3');
    expect(articleKey('第一編')).toBe('編1');
    expect(articleKey('第四款')).toBe('款4');
  });

  it('accepts different dash characters between the parts', () => {
    expect(articleKey('10‐1')).toBe('條10-1');
    expect(articleKey('10－1')).toBe('條10-1');
    expect(articleKey('10—1')).toBe('條10-1');
    expect(articleKey('第十之二條')).toBe('條10-2');
  });

  it('returns null for text that names no article', () => {
    expect(articleKey('')).toBeNull();
    expect(articleKey('第')).toBeNull();
    expect(articleKey('總則')).toBeNull();
    expect(articleKey('第x條')).toBeNull();
    expect(articleKey('條')).toBeNull();
  });

  it('keeps the part after the unit: 第三條之二 is 條3-2', () => {
    expect(articleKey('第三條之二')).toBe('條3-2');
  });
});

describe('Taipei dates', () => {
  it('taipeiDate formats an instant in Taiwan time (UTC+8), not in the process time zone', () => {
    expect(taipeiDate(new Date('2025-03-04T16:00:00Z'))).toBe('2025-03-05');
    expect(taipeiDate(new Date('2025-03-04T15:59:59Z'))).toBe('2025-03-04');
    // Midnight Taiwan time, which is how a law's amendment date is stored.
    expect(taipeiDate(new Date('2025-03-03T16:00:00Z'))).toBe('2025-03-04');
  });

  it('taipeiDateTime formats YYYY-MM-DD HH:mm in Taiwan time', () => {
    expect(taipeiDateTime(new Date('2025-03-04T16:30:00Z'))).toBe('2025-03-05 00:30');
    expect(taipeiDateTime(new Date('2025-12-31T23:59:00Z'))).toBe('2026-01-01 07:59');
  });

  it('both are null for a missing or invalid date', () => {
    expect(taipeiDate(null)).toBeNull();
    expect(taipeiDate(undefined)).toBeNull();
    expect(taipeiDate(new Date('nope'))).toBeNull();
    expect(taipeiDateTime(null)).toBeNull();
    expect(taipeiDateTime(undefined)).toBeNull();
    expect(taipeiDateTime(new Date('nope'))).toBeNull();
  });

  it('parseTaipeiDate gives the instant a Taiwan date starts', () => {
    expect(parseTaipeiDate('2025-03-04')?.toISOString()).toBe('2025-03-03T16:00:00.000Z');
    expect(parseTaipeiDate('2025-3-4')?.toISOString()).toBe('2025-03-03T16:00:00.000Z');
    expect(parseTaipeiDate(' 2025-03-04 ')?.toISOString()).toBe('2025-03-03T16:00:00.000Z');
  });

  it('parseTaipeiDate round-trips through taipeiDate', () => {
    expect(taipeiDate(parseTaipeiDate('2024-02-29'))).toBe('2024-02-29');
  });

  it('parseTaipeiDate is null for anything that is not YYYY-MM-DD', () => {
    expect(parseTaipeiDate('')).toBeNull();
    expect(parseTaipeiDate('2025/03/04')).toBeNull();
    expect(parseTaipeiDate('25-03-04')).toBeNull();
    expect(parseTaipeiDate('2025-03-04T00:00')).toBeNull();
    expect(parseTaipeiDate('tomorrow')).toBeNull();
  });

  it('parseTaipeiDate does not validate the calendar: 2025-02-31 rolls over to March (NOTE: possible bug)', () => {
    // NOTE (possible bug): Date.UTC rolls an impossible day or month over instead of refusing it, so search_documents with
    // since: '2025-02-31' silently means 2025-03-03 rather than "format is YYYY-MM-DD".
    expect(taipeiDate(parseTaipeiDate('2025-02-31'))).toBe('2025-03-03');
    expect(taipeiDate(parseTaipeiDate('2025-13-01'))).toBe('2026-01-01');
  });
});
