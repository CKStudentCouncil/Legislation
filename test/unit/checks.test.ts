import { describe, expect, it } from 'vitest';
import { isReign, isUrl, optionalDate, parseDateInput } from 'src/ts/checks.ts';

// These are Quasar field rules: a rule returns `true` when the value is fine, or the message to show.
describe('isUrl', () => {
  it.each([
    ['https://law.cksc.tw'],
    ['http://example.com/path?q=1#frag'],
    ['https://www.example.co.uk/a/b'],
    ['https://sub.domain.example.org:8080/x'],
  ])('accepts %s', (value) => {
    expect(isUrl(value)).toBe(true);
  });

  it.each([[''], ['law.cksc.tw'], ['ftp://example.com'], ['http://localhost'], ['not a url'], ['https://']])(
    'rejects %j with the message',
    (value) => {
      expect(isUrl(value)).toBe('請輸入有效的網址');
    },
  );
});

describe('parseDateInput', () => {
  it('parses YYYY/MM/DD as local midnight', () => {
    const date = parseDateInput('2026/01/05');
    expect(date).toBeInstanceOf(Date);
    expect([date!.getFullYear(), date!.getMonth(), date!.getDate(), date!.getHours(), date!.getMinutes()]).toEqual([2026, 0, 5, 0, 0]);
  });

  it('parses the end of the day when asked', () => {
    const date = parseDateInput('2026/01/05', true);
    expect([date!.getFullYear(), date!.getMonth(), date!.getDate(), date!.getHours(), date!.getMinutes(), date!.getSeconds()]).toEqual([
      2026, 0, 5, 23, 59, 59,
    ]);
  });

  it.each([[undefined], [null], [''], ['2026/01/0'], ['2026/1/05'], ['2026-01-05'], ['2026/01'], ['abc'], ['2026/19/39'], ['2026/00/00x']])(
    'gives null for %j: half-typed or impossible input never reaches Firestore',
    (value) => {
      expect(parseDateInput(value)).toBeNull();
    },
  );

  it('lets the JavaScript date parser roll an impossible day over (documented quirk)', () => {
    // The regex only checks the shape; `new Date('2026/02/31')` is 3 March. Pinned so a change is a conscious one.
    const date = parseDateInput('2026/02/31');
    expect([date!.getMonth(), date!.getDate()]).toEqual([2, 3]);
  });
});

describe('optionalDate', () => {
  it('accepts an empty value and a valid date', () => {
    expect(optionalDate('')).toBe(true);
    expect(optionalDate('2026/01/05')).toBe(true);
  });

  it('rejects anything else with the message', () => {
    expect(optionalDate('2026/01/0')).toBe('請輸入有效的日期');
    expect(optionalDate('hello')).toBe('請輸入有效的日期');
  });
});

describe('isReign', () => {
  it.each([['79-1'], ['80-2'], ['100-1']])('accepts %s', (value) => {
    expect(isReign(value)).toBe(true);
  });

  it.each([[''], ['79'], ['79-'], ['-1'], ['79-12'], ['a-1'], ['79-1 ']])('rejects %j', (value) => {
    expect(isReign(value)).toBe('請輸入有效的屆次');
  });
});
