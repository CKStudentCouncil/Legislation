import sanitizeHtml from 'sanitize-html';
import { describe, expect, it } from 'vitest';
import { customSanitize } from 'src/ts/sanitize.ts';

// customSanitize() is what stands between user-authored HTML (stored raw) and v-html, on the server render pass and in the browser.
describe('customSanitize', () => {
  describe('removes script-carrying markup', () => {
    it('drops <script> together with its content', () => {
      expect(customSanitize('<p>hi</p><script>alert(1)</script>')).toBe('<p>hi</p>');
    });

    it('drops event-handler attributes', () => {
      expect(customSanitize('<p onclick="alert(1)" onmouseover="x()">hi</p>')).toBe('<p>hi</p>');
    });

    it('drops javascript: and data: links but keeps the text', () => {
      const out = customSanitize('<a href="javascript:alert(1)">a</a><a href="data:text/html;base64,AAAA">b</a>');
      expect(out).not.toMatch(/javascript:/i);
      expect(out).not.toMatch(/data:/i);
      expect(out).toContain('a</a>');
      expect(out).toContain('b</a>');
    });

    it('keeps ordinary http(s) and mailto links', () => {
      expect(customSanitize('<a href="https://law.cksc.tw/">x</a>')).toBe('<a href="https://law.cksc.tw/">x</a>');
      expect(customSanitize('<a href="mailto:a@b.co">x</a>')).toBe('<a href="mailto:a@b.co">x</a>');
    });

    it.each([
      ['<iframe src="https://evil.example"></iframe>'],
      ['<object data="x"></object>'],
      ['<embed src="x">'],
      ['<style>p{}</style>'],
      ['<form action="x"></form>'],
    ])('drops %s', (html) => {
      expect(customSanitize(html)).toBe('');
    });

    it('drops <img> (not in the allow-list), so onerror payloads never exist', () => {
      expect(customSanitize('<img src=x onerror=alert(1)>')).toBe('');
    });

    it('does not let an unclosed or malformed tag smuggle a handler through', () => {
      const out = customSanitize('<p/onclick=alert(1)>x<svg/onload=alert(1)>');
      expect(out).not.toMatch(/onclick|onload|<svg/i);
    });
  });

  describe('the editor features it deliberately allows', () => {
    it('keeps <font color size> and nothing else on <font>', () => {
      expect(customSanitize('<font color="#ff0000" size="5" face="Comic Sans" onclick="x()">t</font>')).toBe(
        '<font color="#ff0000" size="5">t</font>',
      );
    });

    it('keeps a whitelisted style on <div>', () => {
      expect(customSanitize('<div style="text-align: center">t</div>')).toBe('<div style="text-align:center">t</div>');
    });

    it('strips styles that are not on the list', () => {
      const out = customSanitize('<div style="position:fixed;top:0;left:0;text-align:right">t</div>');
      expect(out).toBe('<div style="text-align:right">t</div>');
    });

    it('accepts hex and rgb colours, refuses anything that is not one', () => {
      expect(customSanitize('<div style="color:#1a2B3c">t</div>')).toContain('color:#1a2B3c');
      expect(customSanitize('<div style="color:rgb(1, 2, 3)">t</div>')).toContain('color:rgb(1, 2, 3)');
      expect(customSanitize('<div style="color:expression(alert(1))">t</div>')).toBe('<div>t</div>');
      expect(customSanitize('<div style="color:red">t</div>')).toBe('<div>t</div>');
    });

    it('accepts px/em/% and keyword font sizes on <div>, nothing else', () => {
      expect(customSanitize('<div style="font-size:12px">t</div>')).toContain('font-size:12px');
      expect(customSanitize('<div style="font-size:2em">t</div>')).toContain('font-size:2em');
      expect(customSanitize('<div style="font-size:large">t</div>')).toContain('font-size:large');
      expect(customSanitize('<div style="font-size:calc(1px + 2px)">t</div>')).toBe('<div>t</div>');
    });

    it('keeps a style attribute on <div> only', () => {
      // `style` is an allowed *attribute* on <div> alone, and allowedStyles only filters an attribute that survived, so the whole style attribute is
      // dropped from <p> (and from <span>) before any style rule runs. (sanitize.ts used to carry a `p: { font-size }` style rule that this made
      // dead; the editor writes <div style> and <font>, which is why nobody noticed. It is gone, and this output is what it always was.)
      expect(customSanitize('<p style="font-size:12px">t</p>')).toBe('<p>t</p>');
      expect(customSanitize('<span style="color:#fff">t</span>')).toBe('<span>t</span>');
    });
  });

  describe('plain content', () => {
    it('keeps the structural tags the documents use', () => {
      const html =
        '<h1>t</h1><p>a<br>b</p><ul><li>x</li></ul><ol><li>y</li></ol><table><tbody><tr><td>c</td></tr></tbody></table><strong>s</strong><em>e</em>';
      // sanitize-html serialises a void element self-closed.
      expect(customSanitize(html)).toBe(html.replace('<br>', '<br />'));
    });

    it('keeps Chinese text and entities intact', () => {
      expect(customSanitize('<p>第一條　本法依憲章制定 &amp; 公布</p>')).toBe('<p>第一條　本法依憲章制定 &amp; 公布</p>');
    });

    it('turns an empty string into an empty string', () => {
      expect(customSanitize('')).toBe('');
    });
  });

  describe('global state', () => {
    it("never mutates sanitize-html's shared defaults (a process-wide side effect on the SSR server)", () => {
      const defaults = (sanitizeHtml as unknown as { defaults: { allowedTags: string[]; allowedAttributes: Record<string, string[]> } }).defaults;
      const tagsBefore = [...defaults.allowedTags];
      const attributesBefore = JSON.stringify(defaults.allowedAttributes);
      customSanitize('<font color="#fff">x</font><div style="text-align:left">y</div>');
      customSanitize('<p>z</p>');
      expect(defaults.allowedTags).toEqual(tagsBefore);
      expect(defaults.allowedTags).not.toContain('font');
      expect(JSON.stringify(defaults.allowedAttributes)).toBe(attributesBefore);
      expect(defaults.allowedAttributes['font']).toBeUndefined();
    });

    it('gives the same answer every time it is called', () => {
      const html = '<font color="#fff" size="2">x</font><div style="text-align:center;color:#000">y</div>';
      expect(customSanitize(html)).toBe(customSanitize(html));
    });
  });
});
