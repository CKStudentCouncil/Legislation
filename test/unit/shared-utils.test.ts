import { describe, expect, it } from 'vitest';
import {
  canNameDocument,
  convertToChineseDay,
  formatDocumentId,
  generateHistoryContentId,
  getCurrentReign,
  getReign,
  hasOwn,
  historyDatePrefix,
  isLawsuitKey,
  LEGISLATION_LISTING_STAMP,
  listingChanged,
  PUBLIC_CONTENT_STAMP,
  randomChars,
} from 'src/ts/shared-utils.ts';

// shared-utils.ts is part of the contract shared with the Cloud Functions, so a behaviour change here is a behaviour change there too.

describe('getReign', () => {
  // A reign is a school term of the Republic-of-China calendar: 80-1 is Aug 2025 .. Jan 2026, 80-2 is Feb .. Jul 2026.
  it.each([
    ['1 Aug 2025 (first day of term 1)', new Date(2025, 7, 1), '80-1'],
    ['31 Dec 2025', new Date(2025, 11, 31), '80-1'],
    ['1 Jan 2026 (term 1 runs into January)', new Date(2026, 0, 1), '80-1'],
    ['31 Jan 2026 23:59 (last moment of term 1)', new Date(2026, 0, 31, 23, 59, 59), '80-1'],
    ['1 Feb 2026 (first day of term 2)', new Date(2026, 1, 1), '80-2'],
    ['31 Jul 2026 23:59 (last moment of term 2)', new Date(2026, 6, 31, 23, 59, 59), '80-2'],
    ['1 Aug 2026 (next year begins)', new Date(2026, 7, 1), '81-1'],
    ['mid-term, 15 Mar 2024', new Date(2024, 2, 15), '78-2'],
  ])('%s -> %s', (_label, date, expected) => {
    expect(getReign(date)).toBe(expected);
  });

  it('getCurrentReign is getReign(now)', () => {
    expect(getCurrentReign()).toBe(getReign(new Date()));
  });
});

describe('randomChars', () => {
  it('returns the requested number of alphanumeric characters', () => {
    expect(randomChars(0)).toBe('');
    const value = randomChars(64);
    expect(value).toHaveLength(64);
    expect(value).toMatch(/^[A-Za-z0-9]{64}$/);
  });
});

describe('convertToChineseDay', () => {
  it('maps getDay() to the Chinese weekday, with 7 also meaning Sunday', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(convertToChineseDay)).toEqual(['日', '一', '二', '三', '四', '五', '六', '日']);
    expect(convertToChineseDay(8)).toBeUndefined();
  });
});

describe('hasOwn', () => {
  it('sees own properties only, never the prototype chain', () => {
    expect(hasOwn({ a: 1 }, 'a')).toBe(true);
    expect(hasOwn({ a: 1 }, 'constructor')).toBe(false);
    expect(hasOwn({ a: 1 }, 'toString')).toBe(false);
    expect(hasOwn({ a: 1 }, '__proto__')).toBe(false);
  });

  it('works on objects without a prototype and with symbol keys', () => {
    const bare = Object.create(null) as Record<string, number>;
    bare['x'] = 1;
    expect(hasOwn(bare, 'x')).toBe(true);
    const key = Symbol('k');
    expect(hasOwn({ [key]: 1 }, key)).toBe(true);
  });
});

describe('isLawsuitKey', () => {
  it('accepts a non-empty string of at most 200 characters', () => {
    expect(isLawsuitKey('政字第1號')).toBe(true);
    expect(isLawsuitKey('x'.repeat(200))).toBe(true);
  });

  it('rejects everything else', () => {
    expect(isLawsuitKey('')).toBe(false);
    expect(isLawsuitKey('x'.repeat(201))).toBe(false);
    expect(isLawsuitKey(undefined)).toBe(false);
    expect(isLawsuitKey(null)).toBe(false);
    expect(isLawsuitKey(12)).toBe(false);
    expect(isLawsuitKey(['政字第1號'])).toBe(false);
  });
});

describe('canNameDocument', () => {
  it('allows ordinary IDs, including the Chinese ones the app really uses', () => {
    for (const id of ['建班主公字第0801001號', '政字第1號', '釋字第10號', 'a..b', '_x_', 'a b']) {
      expect(canNameDocument(id), id).toBe(true);
    }
  });

  it('refuses what Firestore itself rejects', () => {
    for (const id of ['a/b', '/', '.', '..', '__x__', '____', '__name__']) {
      expect(canNameDocument(id), id).toBe(false);
    }
  });

  it('only reserves the double-underscore form once it has both ends', () => {
    // `__…__` needs four underscores minimum, so a bare `__` and a half-open `__x` are nameable.
    expect(canNameDocument('__')).toBe(true);
    expect(canNameDocument('__x')).toBe(true);
    expect(canNameDocument('x__')).toBe(true);
  });
});

describe('listingChanged', () => {
  const law = { name: '憲章', category: 'Constitution', content: [{ index: 1 }] };

  it('is false when nothing exists before or after', () => {
    expect(listingChanged(undefined, undefined)).toBe(false);
  });

  it('is true when a law appears or disappears', () => {
    expect(listingChanged(undefined, law)).toBe(true);
    expect(listingChanged(law, undefined)).toBe(true);
  });

  it('is true when the name or the category changes', () => {
    expect(listingChanged(law, { ...law, name: '新名稱' })).toBe(true);
    expect(listingChanged(law, { ...law, category: 'Chairman' })).toBe(true);
  });

  it('is false when only the articles change', () => {
    expect(listingChanged(law, { ...law, content: [{ index: 1 }, { index: 2 }] })).toBe(false);
  });
});

describe('public stamps', () => {
  it('live under legislation/_listing so the existing public-read rule covers them', () => {
    expect(LEGISLATION_LISTING_STAMP).toEqual({ path: 'legislation/_listing/state/version', field: 'at' });
    expect(PUBLIC_CONTENT_STAMP).toEqual({ path: 'legislation/_listing/state/content', field: 'at' });
  });
});

describe('formatDocumentId', () => {
  it('is prefix 第 number 號, which is also the Firestore key', () => {
    expect(formatDocumentId('建班主公字', '0801001')).toBe('建班主公字第0801001號');
    expect(formatDocumentId('政啟字', 12)).toBe('政啟字第12號');
  });

  it('does not validate or trim what it is given', () => {
    expect(formatDocumentId('', '')).toBe('第號');
    expect(formatDocumentId(' x ', ' 1 ')).toBe(' x 第 1 號');
  });
});

// One function for the three places that used to carry a copy of it (the law editor, the amendment workflow, the 公文 history trigger).
describe('historyDatePrefix', () => {
  it('is the Taiwan (UTC+8) calendar day as YYYYMMDD', () => {
    expect(historyDatePrefix(new Date('2025-03-04T00:00:00Z'))).toBe('20250304');
    // 16:00 UTC is already the next day in Taiwan.
    expect(historyDatePrefix(new Date('2025-03-04T15:59:59Z'))).toBe('20250304');
    expect(historyDatePrefix(new Date('2025-03-04T16:00:00Z'))).toBe('20250305');
    expect(historyDatePrefix(new Date('2025-12-31T16:00:00Z'))).toBe('20260101');
  });

  it('pads the month and day to two digits', () => {
    expect(historyDatePrefix(new Date('2025-01-02T00:00:00Z'))).toBe('20250102');
  });

  it('does not depend on the machine time zone', () => {
    // The suite pins TZ=Asia/Taipei; an instant must give the same answer whatever it is, as the Functions run in UTC.
    const before = process.env.TZ;
    try {
      for (const tz of ['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
        process.env.TZ = tz;
        expect(historyDatePrefix(new Date('2025-03-04T16:00:00Z')), tz).toBe('20250305');
      }
    } finally {
      process.env.TZ = before;
    }
  });
});

describe('generateHistoryContentId', () => {
  it('is the day prefix followed by a counter from 1', () => {
    expect(generateHistoryContentId(new Date('2025-03-04T00:00:00Z'), [])).toBe('202503041');
    expect(generateHistoryContentId(new Date('2025-03-04T16:00:00Z'), [])).toBe('202503051');
  });

  it('takes the first counter not already used that day, and ignores other days', () => {
    const date = new Date('2025-03-04T00:00:00Z');
    expect(generateHistoryContentId(date, ['202503041'])).toBe('202503042');
    expect(generateHistoryContentId(date, ['202503041', '202503042', '202503043'])).toBe('202503044');
    expect(generateHistoryContentId(date, ['202503042'])).toBe('202503041');
    expect(generateHistoryContentId(date, ['202503031', '202503051'])).toBe('202503041');
  });

  it('counts past nine without padding', () => {
    const date = new Date('2025-03-04T00:00:00Z');
    const nine = Array.from({ length: 9 }, (_, i) => `20250304${i + 1}`);
    expect(generateHistoryContentId(date, nine)).toBe('2025030410');
  });
});
