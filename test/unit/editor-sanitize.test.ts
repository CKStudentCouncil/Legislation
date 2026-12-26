// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeEditorHtml, stripTextColors } from 'src/ts/editor-sanitize.ts';

// What a browser would find to run in `html`: the elements and attributes that carry script, read from the parsed DOM rather than guessed at from the
// text (an `onerror=` that sits inside a quoted attribute value is inert and must not count).
function hazards(html: string): string[] {
  const container = document.createElement('div');
  container.innerHTML = html;
  const found: string[] = [];
  for (const el of Array.from(container.querySelectorAll('*'))) {
    const tag = el.localName.toLowerCase();
    if (['script', 'noscript', 'base'].includes(tag)) found.push(`<${tag}>`);
    for (const attr of Array.from(el.attributes)) {
      const value = attr.value
        .replace(/[\t\n\r]/g, '')
        .trim()
        .toLowerCase();
      if (attr.name.toLowerCase().startsWith('on')) found.push(`${tag}[${attr.name}]`);
      else if (/^(?:javascript|vbscript):/.test(value) && ['href', 'xlink:href', 'src', 'action', 'formaction'].includes(attr.name.toLowerCase())) {
        found.push(`${tag}[${attr.name}=${attr.value}]`);
      }
    }
  }
  return found;
}

// sanitizeEditorHtml() cleans stored HTML before QEditor writes it back into the page with innerHTML. It needs a real DOM parser, hence jsdom.
// (jsdom's parser is not a browser's: in particular it reads <noscript> as markup or as text differently, so the mutation-XSS cases below prove the
// algorithm's convergence, not browser-for-browser parity.)
describe('sanitizeEditorHtml', () => {
  describe('leaves clean input exactly as it was', () => {
    it.each([
      [''],
      ['<p>hello <b>world</b></p>'],
      ['<div style="text-align:center">置中</div>'],
      ['<a href="https://law.cksc.tw/legislation/CH003">連結</a>'],
      ['<a href="mailto:a@b.co">mail</a>'],
      ['<img src="data:image/png;base64,AAAA" alt="x">'],
      ['<ul><li>一</li><li>二</li></ul>'],
      ['<p>第一條　本法依憲章制定 &amp; 公布</p>'],
    ])('%j', (html) => {
      expect(sanitizeEditorHtml(html)).toBe(html);
    });
  });

  describe('removes elements that must never be in document text', () => {
    it('drops <script> with its content', () => {
      expect(sanitizeEditorHtml('<p>a</p><script>alert(1)</script>')).toBe('<p>a</p>');
    });

    it('drops <noscript>, which the inert parser and the live page read differently (a mutation-XSS gadget)', () => {
      const out = sanitizeEditorHtml('<noscript><p title="</noscript><img src=x onerror=alert(1)>">x</p></noscript>after');
      expect(out).not.toMatch(/noscript/i);
      expect(hazards(out)).toEqual([]);
      expect(out).toContain('after');
    });

    it('drops <base>, which would re-point every relative URL', () => {
      expect(sanitizeEditorHtml('<base href="https://evil.example/"><p>a</p>')).toBe('<p>a</p>');
    });

    it('drops <meta http-equiv=refresh> but not other meta', () => {
      expect(sanitizeEditorHtml('<meta http-equiv="refresh" content="0;url=https://evil.example"><p>a</p>')).toBe('<p>a</p>');
      expect(sanitizeEditorHtml('<meta http-equiv=" Refresh "><p>a</p>')).toBe('<p>a</p>');
      expect(sanitizeEditorHtml('<meta name="x" content="y"><p>a</p>')).toBe('<meta name="x" content="y"><p>a</p>');
    });

    it('drops SVG animation that rewrites a link or handler', () => {
      const out = sanitizeEditorHtml('<svg><a href="#"><animate attributeName="href" values="javascript:alert(1)"></animate></a></svg>');
      expect(out).not.toMatch(/animate|javascript:/i);
      const set = sanitizeEditorHtml('<svg><a><set attributeName="onmouseover" to="alert(1)"></set></a></svg>');
      expect(set).not.toMatch(/<set/i);
      // …while an animation of something harmless stays.
      expect(sanitizeEditorHtml('<svg><circle r="1"><animate attributeName="r" values="1;2"></animate></circle></svg>')).toContain('<animate');
    });
  });

  describe('removes attributes that run script', () => {
    it.each([
      ['<p onclick="alert(1)">a</p>', '<p>a</p>'],
      ['<p ONMOUSEOVER="alert(1)" class="k">a</p>', '<p class="k">a</p>'],
      ['<a href="javascript:alert(1)">x</a>', '<a>x</a>'],
      ['<a href="  JaVaScRiPt:alert(1)">x</a>', '<a>x</a>'],
      ['<a href="java\tscript:alert(1)">x</a>', '<a>x</a>'],
      ['<a href="\u0001javascript:alert(1)">x</a>', '<a>x</a>'],
      ['<a href="vbscript:msgbox(1)">x</a>', '<a>x</a>'],
      ['<form action="javascript:alert(1)"><button formaction="javascript:alert(2)">b</button></form>', '<form><button>b</button></form>'],
    ])('%j', (html, expected) => {
      expect(sanitizeEditorHtml(html)).toBe(expected);
    });

    it('treats a data: URL as unsafe only where it becomes a document', () => {
      expect(sanitizeEditorHtml('<iframe src="data:text/html,<script>alert(1)</script>"></iframe>')).toBe('<iframe></iframe>');
      expect(sanitizeEditorHtml('<object data="data:text/html,x"></object>')).toBe('<object></object>');
      expect(sanitizeEditorHtml('<embed src="javascript:alert(1)">')).toBe('<embed>');
      // As a link or an image it cannot script this origin, so it is kept.
      expect(sanitizeEditorHtml('<a href="data:text/plain,hi">x</a>')).toBe('<a href="data:text/plain,hi">x</a>');
    });

    it('drops srcdoc from embedding elements', () => {
      expect(sanitizeEditorHtml('<iframe srcdoc="<script>alert(1)</script>"></iframe>')).toBe('<iframe></iframe>');
    });

    it('drops an SVG <use> that points at a data: document', () => {
      const out = sanitizeEditorHtml('<svg><use href="data:image/svg+xml,x"></use><use xlink:href="data:image/svg+xml,y"></use></svg>');
      expect(out).not.toMatch(/data:/);
    });

    it('keeps embeds themselves, only stripping the dangerous forms', () => {
      expect(sanitizeEditorHtml('<iframe src="https://www.youtube.com/embed/x"></iframe>')).toBe(
        '<iframe src="https://www.youtube.com/embed/x"></iframe>',
      );
    });
  });

  describe('looks inside <template>, whose content a plain query does not reach', () => {
    it('cleans the template content too', () => {
      const out = sanitizeEditorHtml('<template><script>alert(1)</script><a href="javascript:x">y</a></template>');
      expect(out).not.toMatch(/script|javascript:/i);
      expect(out).toContain('<template>');
    });
  });

  describe('is stable', () => {
    const corpus = [
      '<p>a</p><script>alert(1)</script>',
      '<a href="javascript:alert(1)" onclick="x()">x</a>',
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>',
      '<svg><a><animate attributeName="href" values="javascript:alert(1)"></animate></a></svg>',
      '<template><a href="javascript:x">y</a></template>',
      '<table><tr><td><form><input onfocus=alert(1) autofocus></form></td></tr></table>',
      '<p>未閉合<b>粗體',
      '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
    ];

    it.each(corpus.map((html) => [html]))('cleaning %j twice changes nothing the second time', (html) => {
      const once = sanitizeEditorHtml(html);
      expect(sanitizeEditorHtml(once)).toBe(once);
    });

    it.each(corpus.map((html) => [html]))('leaves nothing that runs script in the result of %j', (html) => {
      expect(hazards(sanitizeEditorHtml(html))).toEqual([]);
    });

    it('has a hazards() helper that really does see them (so the checks above can fail)', () => {
      expect(hazards('<p onclick="x()">a</p><script>1</script><a href=" java\tscript:1">x</a>')).toEqual([
        'p[onclick]',
        '<script>',
        'a[href= java\tscript:1]',
      ]);
      expect(hazards('<img title="onerror=alert(1)">')).toEqual([]);
    });
  });
});

// What is saved, and what the editor is opened with: pasted text loses the colours of the page it was copied from.
describe('stripTextColors', () => {
  it.each([
    ['<div style="color: rgb(241, 242, 244); font-size: 17px;">t</div>', '<div style="font-size: 17px;">t</div>'],
    ['<b style="color: white;">t</b>', '<b>t</b>'],
    ['<span style="background-color: rgb(37, 41, 46); color: rgb(245, 245, 245);">t</span>', '<span>t</span>'],
    ['<font size="3" color="#ffffff">t</font>', '<font size="3">t</font>'],
    ['<div><p><span style="color: #fff;">deep</span></p></div>', '<div><p><span>deep</span></p></div>'],
  ])('%s', (html, expected) => {
    expect(stripTextColors(html)).toBe(expected);
    expect(sanitizeEditorHtml(html)).toBe(expected);
  });

  it.each([[''], ['<p>一<br>二</p>'], ['<div style="text-align:center">color: white</div>']])('leaves %j byte-for-byte', (html) => {
    expect(stripTextColors(html)).toBe(html);
  });

  it('removes colour only, never the content', () => {
    expect(stripTextColors('<iframe src="https://www.youtube.com/embed/x"></iframe><font color="red">t</font>')).toBe(
      '<iframe src="https://www.youtube.com/embed/x"></iframe><font>t</font>',
    );
  });
});
