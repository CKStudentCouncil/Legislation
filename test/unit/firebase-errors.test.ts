import { describe, expect, it } from 'vitest';
import {
  errorCode,
  explainAuthError,
  explainFunctionError,
  explainQueryError,
  explainSearchError,
  explainWriteError,
  isTransientNetworkError,
} from 'src/ts/firebase-errors.ts';

const NETWORK = '網路連線不穩，請確認網路後再試一次';
const err = (code: string, message = '') => Object.assign(new Error(message), { code });

describe('errorCode', () => {
  it('prefers `code`, falls back to `name`, and is empty for anything else', () => {
    expect(errorCode(err('permission-denied'))).toBe('permission-denied');
    expect(errorCode({ name: 'AbortError' })).toBe('AbortError');
    expect(errorCode({ code: 5, name: 'X' })).toBe('X');
    expect(errorCode('permission-denied')).toBe('');
    expect(errorCode(null)).toBe('');
    expect(errorCode(undefined)).toBe('');
    expect(errorCode({})).toBe('');
  });
});

describe('isTransientNetworkError', () => {
  it.each([
    ['unavailable'],
    ['deadline-exceeded'],
    ['cancelled'],
    ['auth/network-request-failed'],
    ['functions/unavailable'],
    ['functions/deadline-exceeded'],
  ])('is true for code %s', (code) => {
    expect(isTransientNetworkError(err(code))).toBe(true);
  });

  it.each([
    ['Connection failed.'],
    ['TypeError: Failed to fetch'],
    ['NetworkError when attempting to fetch resource.'],
    ['Load failed'],
    ['A network error occurred'],
  ])('is true for the message %j', (message) => {
    expect(isTransientNetworkError(new Error(message))).toBe(true);
    expect(isTransientNetworkError(message)).toBe(true);
  });

  it('tells a dropped connection (internal [0]) from a handler that threw (internal [500])', () => {
    expect(isTransientNetworkError(err('functions/internal', 'internal [0]'))).toBe(true);
    expect(isTransientNetworkError(err('functions/internal', 'internal [500]'))).toBe(false);
    expect(isTransientNetworkError(err('functions/internal', 'internal'))).toBe(false);
  });

  it('is false for real failures and for junk', () => {
    expect(isTransientNetworkError(err('permission-denied', 'Missing or insufficient permissions.'))).toBe(false);
    expect(isTransientNetworkError(null)).toBe(false);
    expect(isTransientNetworkError(undefined)).toBe(false);
    expect(isTransientNetworkError(42)).toBe(false);
  });
});

describe('explainAuthError', () => {
  it.each([
    ['auth/popup-blocked', false],
    ['auth/popup-closed-by-user', false],
    ['auth/cancelled-popup-request', false],
    ['auth/admin-restricted-operation', false],
    ['auth/user-disabled', false],
    ['auth/network-request-failed', false],
    ['auth/too-many-requests', false],
    ['auth/web-storage-unsupported', false],
    ['auth/operation-not-supported-in-this-environment', false],
    ['auth/unauthorized-domain', true],
    ['auth/operation-not-allowed', true],
  ])('%s -> report=%s and a message for the reader', (code, report) => {
    const explained = explainAuthError(err(code));
    expect(explained.report).toBe(report);
    expect(explained.message.length).toBeGreaterThan(0);
    expect(explained.message).not.toBe('登入失敗，請稍後再試');
  });

  it("reads a blocked helper script (customData is an error Event) as the visitor's side", () => {
    const e = Object.assign(err('auth/internal-error'), { customData: { type: 'error' } });
    expect(explainAuthError(e)).toEqual({ message: expect.stringContaining('無法載入 Google 登入所需的元件'), report: false });
  });

  it('reports a genuine internal error and anything unknown', () => {
    const genuine = Object.assign(err('auth/internal-error'), { customData: { appName: '[DEFAULT]' } });
    expect(explainAuthError(genuine)).toEqual({ message: '登入失敗，請稍後再試', report: true });
    expect(explainAuthError(err('auth/something-new'))).toEqual({ message: '登入失敗，請稍後再試', report: true });
    expect(explainAuthError(undefined)).toEqual({ message: '登入失敗，請稍後再試', report: true });
  });
});

describe('explainFunctionError', () => {
  it('explains a dropped connection without reporting it', () => {
    expect(explainFunctionError(err('functions/unavailable'), '上傳失敗')).toEqual({ message: NETWORK, report: false });
  });

  it('explains being signed out or lacking the role without reporting it', () => {
    expect(explainFunctionError(err('functions/unauthenticated'), 'x')).toEqual({ message: '請先登入後再試一次', report: false });
    expect(explainFunctionError(err('functions/permission-denied'), 'x')).toEqual({ message: '您的帳號沒有執行此操作的權限', report: false });
  });

  it("reports the rest under the caller's own sentence", () => {
    expect(explainFunctionError(err('functions/internal', 'internal [500]'), '上傳失敗')).toEqual({ message: '上傳失敗', report: true });
    expect(explainFunctionError('boom', '上傳失敗')).toEqual({ message: '上傳失敗', report: true });
  });
});

describe('explainWriteError', () => {
  it('does not report a Firestore permission-denied: the rules answered correctly', () => {
    const explained = explainWriteError(err('permission-denied'), '起草失敗');
    expect(explained.report).toBe(false);
    expect(explained.message).toContain('尚未登入');
  });

  it('otherwise behaves as explainFunctionError', () => {
    expect(explainWriteError(err('unavailable'), '起草失敗')).toEqual({ message: NETWORK, report: false });
    expect(explainWriteError(err('functions/permission-denied'), '起草失敗').report).toBe(false);
    expect(explainWriteError(new Error('x'), '起草失敗')).toEqual({ message: '起草失敗', report: true });
  });
});

describe('explainQueryError', () => {
  it('explains a dropped connection without reporting it', () => {
    expect(explainQueryError(err('unavailable'), '載入失敗')).toEqual({ message: NETWORK, report: false });
  });

  it('asks the reader to narrow a filter that expands past 30 disjunctions, without reporting it', () => {
    const e = err('invalid-argument', 'too many disjunctions in the query');
    const explained = explainQueryError(e, '載入失敗');
    expect(explained.report).toBe(false);
    expect(explained.message).toContain('篩選條件的組合過多');
    // …but only for that message.
    expect(explainQueryError(err('invalid-argument', 'something else'), '載入失敗')).toEqual({ message: '載入失敗', report: true });
  });

  it('reports what is ours to fix', () => {
    expect(explainQueryError(err('resource-exhausted'), 'x')).toEqual({ message: '系統忙碌中，請稍後再試', report: true });
    expect(explainQueryError(err('failed-precondition'), 'x')).toEqual({ message: '系統尚未支援此篩選組合，已通報班聯會資訊組', report: true });
    // A permission-denied on a public list query means the rules and the query drifted apart.
    expect(explainQueryError(err('permission-denied'), '載入失敗')).toEqual({ message: '載入失敗', report: true });
  });
});

describe('explainSearchError', () => {
  it('treats an Algolia RetryError (all hosts unreachable) as the connection', () => {
    expect(explainSearchError({ name: 'RetryError' })).toEqual({ message: NETWORK, report: false });
    expect(explainSearchError(new Error('Failed to fetch'))).toEqual({ message: NETWORK, report: false });
  });

  it('reports a refused request', () => {
    expect(explainSearchError({ name: 'ApiError', status: 403 })).toEqual({ message: '搜尋失敗，請稍後再試', report: true });
  });
});
