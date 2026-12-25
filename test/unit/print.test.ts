// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { offerHeldConnection } from 'src/ts/held-connection.ts';
import { usePrint } from 'src/ts/print.ts';

vi.mock('src/ts/utils.ts', () => ({ notifyError: vi.fn() }));

const calls: string[] = [];

/** Press 列印 on a page whose browser finishes the print at once. */
async function print() {
  const content = document.body.appendChild(document.createElement('div'));
  const { handlePrint } = effectScope().run(() => usePrint({ content }))!;
  const printing = handlePrint();
  await vi.runAllTimersAsync();
  await printing;
}

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('print', () => {
    calls.push('print');
    window.dispatchEvent(new Event('afterprint'));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('printing and the connection the page holds open', () => {
  // WebKit does not print while a request is open, and Firestore's stays open as long as anything listens.
  it('drops it before printing, and restores it afterwards', async () => {
    offerHeldConnection({
      drop: () => Promise.resolve(void calls.push('drop')),
      restore: () => Promise.resolve(void calls.push('restore')),
    });

    await print();

    expect(calls).toEqual(['drop', 'print', 'restore']);
  });

  it('prints all the same when the connection will not drop', async () => {
    offerHeldConnection({
      drop: () => Promise.reject(new Error('terminated')),
      restore: () => Promise.resolve(void calls.push('restore')),
    });

    await print();

    expect(calls).toEqual(['print', 'restore']);
  });
});
