import { describe, expect, it } from 'vitest';
import { ContentType } from 'src/ts/models.ts';
import {
  findOriginalPosition,
  generateContentTitle,
  insertingContent,
  nextLegislationId,
  normalizeClauseSubtitle,
  normalizeClauseText,
  removingContent,
  renumberContent,
  replacingContent,
} from 'src/ts/legislation-editing.ts';

const existing = (type: ContentType, ...titles: string[]) => titles.map((title) => ({ type, title }));

describe('nextLegislationId', () => {
  it('starts at 001 for a category with no law yet', () => {
    expect(nextLegislationId([], 'CH')).toBe('CH001');
    expect(nextLegislationId(['XX005'], 'CH')).toBe('CH001');
  });

  it('takes the number after the highest used, not after the last listed', () => {
    expect(nextLegislationId(['CH003', 'CH010', 'CH002'], 'CH')).toBe('CH011');
  });

  it('only counts IDs that start with the prefix', () => {
    expect(nextLegislationId(['CH002', 'CHX009', 'AB050'], 'CH')).toBe('CH003');
  });

  it('ignores an ID whose rest is not a number, and reads a leading number leniently like parseInt', () => {
    expect(nextLegislationId(['CHabc', 'CH004'], 'CH')).toBe('CH005');
    expect(nextLegislationId(['CH07x'], 'CH')).toBe('CH008');
  });

  it('pads to three digits and grows past them', () => {
    expect(nextLegislationId(['CH009'], 'CH')).toBe('CH010');
    expect(nextLegislationId(['CH999'], 'CH')).toBe('CH1000');
  });

  it('keeps SC (班代大會) apart from SCO (班代大會命令), whose IDs also start with SC', () => {
    const ids = ['SC002', 'SCO007', 'SCO008'];
    expect(nextLegislationId(ids, 'SC')).toBe('SC003');
    expect(nextLegislationId(ids, 'SCO')).toBe('SCO009');
  });
});

describe('generateContentTitle', () => {
  it('starts at 1 when nothing of that type exists, in digits for a clause', () => {
    expect(generateContentTitle([], ContentType.Clause)).toBe('第 1 條');
  });

  it('starts at 一 for a chapter, which is numbered in Chinese numerals', () => {
    expect(generateContentTitle([], ContentType.Chapter)).toBe('第 一 章');
  });

  it('takes the number after the highest used, not after the last listed', () => {
    expect(generateContentTitle(existing(ContentType.Clause, '第 1 條', '第 7 條', '第 3 條'), ContentType.Clause)).toBe('第 8 條');
  });

  it('reads Chinese numerals, including 十 and compound numbers', () => {
    expect(generateContentTitle(existing(ContentType.Chapter, '第 一 章', '第 九 章'), ContentType.Chapter)).toBe('第 十 章');
    expect(generateContentTitle(existing(ContentType.Chapter, '第 十二 章'), ContentType.Chapter)).toBe('第 十三 章');
    expect(generateContentTitle(existing(ContentType.Chapter, '第 二十 章'), ContentType.Chapter)).toBe('第 二十一 章');
  });

  it('counts an inserted clause such as 第 5-1 條 as 5', () => {
    expect(generateContentTitle(existing(ContentType.Clause, '第 4 條', '第 5-1 條'), ContentType.Clause)).toBe('第 6 條');
  });

  it('ignores content of other types, including the clause type that shares the same label', () => {
    expect(
      generateContentTitle([...existing(ContentType.Chapter, '第 五 章'), ...existing(ContentType.SpecialClause, '第 9 條')], ContentType.Clause),
    ).toBe('第 1 條');
  });

  it('ignores a title with no number in it', () => {
    expect(generateContentTitle(existing(ContentType.Clause, '附則'), ContentType.Clause)).toBe('第 1 條');
  });

  it('labels the title with the type it is for', () => {
    expect(generateContentTitle([], ContentType.Section)).toBe('第 一 節');
    expect(generateContentTitle([], ContentType.SpecialClause)).toBe('第 1 條');
  });
});

describe('normalizeClauseText', () => {
  it('turns half-width , ; : into full-width ones and trims the ends', () => {
    expect(normalizeClauseText('  甲,乙;丙:丁  ')).toBe('甲，乙；丙：丁');
  });

  it('leaves text without them alone, and passes undefined through', () => {
    expect(normalizeClauseText('甲，乙')).toBe('甲，乙');
    expect(normalizeClauseText(undefined)).toBeUndefined();
  });
});

describe('normalizeClauseSubtitle', () => {
  it('removes the 【 】 brackets and nothing else', () => {
    expect(normalizeClauseSubtitle('【立法目的】')).toBe('立法目的');
    expect(normalizeClauseSubtitle('定義 (一)')).toBe('定義 (一)');
  });

  it('passes undefined through', () => {
    expect(normalizeClauseSubtitle(undefined)).toBeUndefined();
  });
});

describe('content by position', () => {
  // As 訴訟典 (JCO002) was stored: a gap after a deletion, then two items sharing an index.
  const law = () => [
    { index: 0, title: '第 3-2-4 條' },
    { index: 2, title: '第 3-2-5 條' },
    { index: 3, title: '第 3-2-6 條' },
    { index: 3, title: '第 三 章' },
  ];

  it('replaces the item at the position, not the one whose stored index equals it, and renumbers', () => {
    const edited = replacingContent(law(), 1, { index: 2, title: '第 3-2-5 條（修正）' });
    expect(edited).toEqual([
      { index: 0, title: '第 3-2-4 條' },
      { index: 1, title: '第 3-2-5 條（修正）' },
      { index: 2, title: '第 3-2-6 條' },
      { index: 3, title: '第 三 章' },
    ]);
  });

  it('inserts after an item and at the end, renumbering', () => {
    expect(insertingContent(law(), 2, { index: -1, title: 'new' }).map((c) => [c.index, c.title])).toEqual([
      [0, '第 3-2-4 條'],
      [1, '第 3-2-5 條'],
      [2, 'new'],
      [3, '第 3-2-6 條'],
      [4, '第 三 章'],
    ]);
    expect(insertingContent(law(), 4, { index: -1, title: 'last' }).at(-1)).toEqual({ index: 4, title: 'last' });
  });

  it('removes by position, leaving no gap', () => {
    expect(removingContent(law(), 0).map((c) => [c.index, c.title])).toEqual([
      [0, '第 3-2-5 條'],
      [1, '第 3-2-6 條'],
      [2, '第 三 章'],
    ]);
  });

  it('leaves the list it was given as it was', () => {
    const items = law();
    replacingContent(items, 0, { index: 9, title: 'x' });
    insertingContent(items, 0, { index: 9, title: 'x' });
    removingContent(items, 0);
    renumberContent(items);
    expect(items).toEqual(law());
  });

  it('refuses a position outside the list', () => {
    expect(() => replacingContent(law(), 4, { index: 0, title: 'x' })).toThrow(RangeError);
    expect(() => removingContent(law(), -1)).toThrow(RangeError);
    expect(() => insertingContent(law(), 5, { index: 0, title: 'x' })).toThrow(RangeError);
  });
});

describe('findOriginalPosition', () => {
  // 訴訟典 (JCO002) before and after the repair: a draft saw 第 3-2-5 條 at index 2, which is 第 3-2-6 條 once the law is renumbered.
  const gapped = [
    { index: 0, title: '第 3-2-4 條' },
    { index: 2, title: '第 3-2-5 條' },
    { index: 3, title: '第 3-2-6 條' },
    { index: 3, title: '第 三 章' },
  ];
  const renumbered = renumberContent(gapped);

  it('uses the number while the item there still has the title', () => {
    expect(findOriginalPosition(gapped, 2, '第 3-2-5 條')).toBe(1);
  });

  it('finds the item by its title once the number points at a neighbour', () => {
    expect(findOriginalPosition(renumbered, 2, '第 3-2-5 條')).toBe(1);
    expect(findOriginalPosition(renumbered, 3, '第 3-2-6 條')).toBe(2);
  });

  it('tells apart two items that shared a number', () => {
    expect(findOriginalPosition(gapped, 3, '第 三 章')).toBe(3);
  });

  it('finds nothing rather than a neighbour when the title is gone or not unique', () => {
    expect(findOriginalPosition(renumbered, 1, '第 3-2-9 條')).toBe(-1);
    expect(findOriginalPosition([...renumbered, { index: 4, title: '第 3-2-5 條' }], 9, '第 3-2-5 條')).toBe(-1);
  });

  it('falls back to the number when there is no title to check', () => {
    expect(findOriginalPosition(renumbered, 2, undefined)).toBe(2);
    expect(findOriginalPosition(renumbered, 9, undefined)).toBe(-1);
  });
});
