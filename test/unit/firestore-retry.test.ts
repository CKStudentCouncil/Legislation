import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readWithRetry } from 'src/ts/firestore-retry.ts';

const unavailable = () => Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' });
const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

describe('readWithRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('in the browser', () => {
    it('reads once and hands any failure straight to the caller', async () => {
      const read = vi.fn().mockRejectedValue(unavailable());
      await expect(readWithRetry(read)).rejects.toMatchObject({ code: 'unavailable' });
      expect(read).toHaveBeenCalledTimes(1);
    });

    it('returns the value', async () => {
      await expect(readWithRetry(() => Promise.resolve(42))).resolves.toBe(42);
    });
  });

  describe('on the server', () => {
    beforeEach(() => {
      vi.stubEnv('QUASAR_SERVER', 'true');
    });

    it('does not wait or retry when the first read works', async () => {
      const read = vi.fn().mockResolvedValue('ok');
      await expect(readWithRetry(read)).resolves.toBe('ok');
      expect(read).toHaveBeenCalledTimes(1);
    });

    it('runs the read again after one second when the connection was down', async () => {
      const read = vi.fn().mockRejectedValueOnce(unavailable()).mockResolvedValue('ok');
      const result = readWithRetry(read);
      await vi.advanceTimersByTimeAsync(999);
      expect(read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBe('ok');
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('waits one second and then two before the third attempt', async () => {
      const read = vi.fn().mockRejectedValueOnce(unavailable()).mockRejectedValueOnce(unavailable()).mockResolvedValue('ok');
      const result = readWithRetry(read);
      await vi.advanceTimersByTimeAsync(1000);
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1999);
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBe('ok');
      expect(read).toHaveBeenCalledTimes(3);
    });

    it('gives up after the third attempt and surfaces the error', async () => {
      const read = vi.fn().mockRejectedValue(unavailable());
      const result = readWithRetry(read);
      const settled = expect(result).rejects.toMatchObject({ code: 'unavailable' });
      await vi.advanceTimersByTimeAsync(3000);
      await settled;
      expect(read).toHaveBeenCalledTimes(3);
    });

    it('throws anything that is not a dropped connection immediately', async () => {
      const read = vi.fn().mockRejectedValue(denied());
      await expect(readWithRetry(read)).rejects.toMatchObject({ code: 'permission-denied' });
      expect(read).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('treats the connection wording of a message as transient too', async () => {
      const read = vi.fn().mockRejectedValueOnce(new Error('Connection failed.')).mockResolvedValue('ok');
      const result = readWithRetry(read);
      await vi.advanceTimersByTimeAsync(1000);
      await expect(result).resolves.toBe('ok');
    });
  });
});
