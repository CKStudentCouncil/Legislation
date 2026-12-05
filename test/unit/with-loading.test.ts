import { beforeEach, describe, expect, it, vi } from 'vitest';

const show = vi.fn();
const hide = vi.fn();
const notifyError = vi.fn();
vi.mock('quasar', () => ({ Loading: { show, hide } }));
vi.mock('src/ts/utils.ts', () => ({ notifyError }));

const { withLoading } = await import('src/ts/with-loading.ts');

beforeEach(() => vi.clearAllMocks());

describe('withLoading', () => {
  it('shows the spinner, runs the task, hides the spinner and answers true', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    expect(await withLoading(task, '失敗')).toBe(true);
    expect(task).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith(undefined);
    expect(hide).toHaveBeenCalledOnce();
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('shows the spinner before the task starts and hides it only after the task ends', async () => {
    const order: string[] = [];
    show.mockImplementation(() => order.push('show'));
    hide.mockImplementation(() => order.push('hide'));
    await withLoading(() => {
      order.push('task');
      return Promise.resolve();
    }, '失敗');
    expect(order).toEqual(['show', 'task', 'hide']);
  });

  it('passes the spinner text on', async () => {
    await withLoading(() => undefined, '失敗', { message: '更改公開狀態' });
    expect(show).toHaveBeenCalledWith({ message: '更改公開狀態' });
  });

  it('accepts a task that is not async', async () => {
    expect(await withLoading(() => 1, '失敗')).toBe(true);
  });

  it('toasts the failure message with the error, hides the spinner and answers false when the task throws', async () => {
    const error = new Error('boom');
    expect(await withLoading(() => Promise.reject(error), '編輯失敗')).toBe(false);
    expect(notifyError).toHaveBeenCalledWith('編輯失敗', error);
    expect(hide).toHaveBeenCalledOnce();
  });

  it('also catches a task that throws synchronously', async () => {
    expect(
      await withLoading(() => {
        throw new Error('sync');
      }, '失敗'),
    ).toBe(false);
    expect(hide).toHaveBeenCalledOnce();
  });

  it('lets an explain function choose the toast text and whether the failure is reported', async () => {
    const error = new Error('offline');
    const explain = vi.fn().mockReturnValue({ message: '網路不穩', report: false });
    await withLoading(
      () => {
        throw error;
      },
      '發布失敗',
      { explain },
    );
    expect(explain).toHaveBeenCalledWith(error, '發布失敗');
    expect(notifyError).toHaveBeenCalledWith('網路不穩', error, { report: false });
  });

  it('answers false without a toast of its own when the task stops on purpose by resolving to false', async () => {
    expect(await withLoading(() => Promise.resolve(false), '失敗')).toBe(false);
    expect(notifyError).not.toHaveBeenCalled();
    expect(hide).toHaveBeenCalledOnce();
  });

  it('does not take any other falsy result for a stop', async () => {
    for (const result of [undefined, null, 0, '']) expect(await withLoading(() => result, '失敗')).toBe(true);
  });
});
