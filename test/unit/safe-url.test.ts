import { describe, expect, it } from 'vitest';
import { safeUrl } from 'src/ts/safe-url.ts';

// safeUrl() guards every href/window.open bound to stored data. A script-running scheme must never get through, in any of the spellings a browser
// accepts; everything else must come back byte-for-byte unchanged.
describe('safeUrl', () => {
  describe('drops schemes that run script in this origin', () => {
    it.each([
      ['javascript:alert(1)'],
      ['JAVASCRIPT:alert(1)'],
      ['JavaScript:alert(1)'],
      ['  javascript:alert(1)'],
      ['\u0001javascript:alert(1)'],
      ['\u0000\u001f javascript:alert(1)'],
      ['java\tscript:alert(1)'],
      ['java\nscript:alert(1)'],
      ['java\r\nscript:alert(1)'],
      ['\t\n javascript:alert(1)'],
      ['vbscript:msgbox(1)'],
      ['VBScript:msgbox(1)'],
      ['data:text/html,<script>alert(1)</script>'],
      ['DATA:text/html;base64,PHNjcmlwdD4='],
    ])('%j', (value) => {
      expect(safeUrl(value)).toBeUndefined();
    });
  });

  describe('returns every other string untouched', () => {
    it.each([
      ['https://law.cksc.tw/legislation/CH003'],
      ['http://example.com/?q=javascript:alert(1)'],
      ['mailto:someone@example.com'],
      ['tel:+886212345678'],
      ['/document/政字第1號'],
      ['legislation/CH003?c=3'],
      ['#clause-3'],
      ['?c=3'],
      [''],
      [' https://example.com/ '],
      ['javascript'],
      ['javascripts:alert(1)'],
      // A space is not stripped by browsers inside a scheme, so this is a relative URL rather than a script one.
      ['java script:alert(1)'],
    ])('%j', (value) => {
      expect(safeUrl(value)).toBe(value);
    });
  });

  it('drops values that are not strings', () => {
    for (const value of [undefined, null, 42, true, {}, ['javascript:alert(1)'], ['https://example.com']]) {
      expect(safeUrl(value)).toBeUndefined();
    }
  });
});
