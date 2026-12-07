import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import SafeHtml from 'components/SafeHtml.vue';

// The point of SafeHtml sanitising synchronously is that the document body is in the server-rendered HTML that crawlers and answer engines read.
// So this renders it the way the SSR server does (no DOM, no Quasar): renderToString over createSSRApp.
const render = (content: string) => renderToString(createSSRApp(SafeHtml, { content }));

describe('SafeHtml (server render)', () => {
  it('puts the sanitised content in the HTML', async () => {
    expect(await render('<p>第一條　本法依憲章制定</p>')).toBe('<div><p>第一條　本法依憲章制定</p></div>');
  });

  it('removes script before it reaches the page', async () => {
    const html = await render('<p>hi</p><script>alert(1)</script><img src=x onerror=alert(1)>');
    expect(html).toBe('<div><p>hi</p></div>');
  });

  it('removes event handlers and script URLs but keeps the link text', async () => {
    const html = await render('<a href="javascript:alert(1)" onclick="x()">link</a>');
    expect(html).toBe('<div><a>link</a></div>');
  });

  it('keeps an ordinary link', async () => {
    expect(await render('<a href="https://law.cksc.tw/">x</a>')).toBe('<div><a href="https://law.cksc.tw/">x</a></div>');
  });

  it('renders an empty div for empty content', async () => {
    expect(await render('')).toBe('<div></div>');
  });
});
