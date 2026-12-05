import { describe, expect, it } from 'vitest';
import { ContentType } from 'src/ts/models.ts';
import { generateContentTitle, nextLegislationId, normalizeClauseSubtitle, normalizeClauseText } from 'src/ts/legislation-editing.ts';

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
