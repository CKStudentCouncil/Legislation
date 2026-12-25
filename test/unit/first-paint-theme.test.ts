// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The script index.html runs before the first paint. Nothing imports it, so it is read out of the file and run as the browser runs it.
const html = readFileSync('index.html', 'utf8');
const script = /<script>([\s\S]*?)<\/script>/.exec(html.slice(html.indexOf('<body')))![1]!;

function paint(systemDark: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: systemDark }));
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the page's own inline script, evaluated as the browser does
  new Function(script)();
  return document.body.className;
}

beforeEach(() => {
  localStorage.clear();
  // As the server writes it: the light theme, whoever is asking.
  document.body.className = 'desktop body--light';
});

describe('the theme before the app runs', () => {
  it('follows the system when the reader has not chosen', () => {
    expect(paint(true)).toBe('desktop body--dark');
    expect(paint(false)).toBe('desktop body--light');
  });

  // The values are what Quasar's LocalStorage.set writes for a boolean, which is how HeaderSidebar stores the choice.
  it('puts the reader’s choice above the system’s', () => {
    localStorage.setItem('dark', '__q_bool|0');
    expect(paint(true)).toBe('desktop body--light');
    localStorage.setItem('dark', '__q_bool|1');
    expect(paint(false)).toBe('desktop body--dark');
  });

  it('follows the system when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(paint(true)).toBe('desktop body--dark');
  });
});
