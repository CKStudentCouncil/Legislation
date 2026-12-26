import { describe, expect, it } from 'vitest';
import {
  chineseMonth,
  entryDay,
  isPeriod,
  issueDate,
  issueLabel,
  issueOrdinal,
  issueSections,
  issueSummary,
  lawAction,
  periodOf,
  periodRange,
  rocMonth,
  shiftPeriod,
} from 'src/ts/gazette.ts';
import type { GazetteDocumentEntry, GazetteLawEntry } from 'src/ts/gazette.ts';

describe('periods are months in Taiwan', () => {
  it('turns at midnight in Taipei, not in UTC', () => {
    expect(periodOf(Date.parse('2026-10-31T15:59:59Z'))).toBe('2026-10');
    expect(periodOf(Date.parse('2026-10-31T16:00:00Z'))).toBe('2026-11');
    expect(periodRange('2026-11')).toEqual({ start: Date.parse('2026-10-31T16:00:00Z'), end: Date.parse('2026-11-30T16:00:00Z') });
    expect(entryDay(Date.parse('2026-11-11T16:00:00Z'))).toBe('11/12');
  });

  it('steps across years', () => {
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01');
    expect(shiftPeriod('2027-01', -1)).toBe('2026-12');
    expect(shiftPeriod('2026-11', -14)).toBe('2025-09');
  });

  it('accepts only a month', () => {
    expect(isPeriod('2026-11')).toBe(true);
    for (const value of ['2026-13', '2026-1', '__proto__', 'constructor', '', 202611]) expect(isPeriod(value)).toBe(false);
  });
});

describe('the name of an issue', () => {
  it('counts 屆 from August', () => {
    expect(issueLabel('2026-08')).toBe('第 81 屆第 1 號');
    expect(issueLabel('2026-11')).toBe('第 81 屆第 4 號');
    expect(issueLabel('2027-07')).toBe('第 81 屆第 12 號');
    expect(issueOrdinal('2027-08')).toBe(1);
  });

  it('records one month and is dated the first of the next', () => {
    expect(chineseMonth('2026-11')).toBe('十一月');
    expect(rocMonth('2026-11')).toBe('中華民國 115 年 11 月');
    expect(issueDate('2026-12')).toBe('中華民國 116 年 1 月 1 日');
  });
});

describe('lawAction', () => {
  it.each([
    ['公布全文共 16 條', true, '制定'],
    ['制定全文', false, '制定'],
    ['修正第三條', true, '修正'],
    ['增訂第五條', false, '修正'],
    ['全文修正', false, '全文修正'],
    ['修正全文', false, '全文修正'],
    ['廢止', false, '廢止'],
  ])('reads %s (first line: %s) as %s', (brief, isFirst, action) => {
    expect(lawAction({ brief }, isFirst)).toBe(action);
  });

  it('takes the law’s own flag over the wording', () => {
    expect(lawAction({ brief: '修正', totalAmendment: true }, false)).toBe('全文修正');
  });
});

describe('issueSections', () => {
  const document = (id: string, type: string) => ({ id, type }) as GazetteDocumentEntry;
  const law = { lawId: 'SC001' } as GazetteLawEntry;
  const issue = {
    laws: [law],
    documents: [
      document('letter', 'Letter'),
      document('verdict', 'CourtVerdict'),
      document('order', 'Order'),
      document('notice', 'MeetingNotice'),
      document('announcement', 'Announcement'),
    ],
  };

  it('ranks law changes first and routine papers last, numbering only what there is', () => {
    expect(issueSections(issue).map((s) => [s.ordinal, s.title, s.documents.map((d) => d.id)])).toEqual([
      ['壹、', '法規', []],
      ['貳、', '公告', ['announcement']],
      ['參、', '命令', ['order']],
      ['肆、', '評議委員會文書', ['verdict']],
      ['伍、', '其他公文', ['letter', 'notice']],
    ]);
    expect(issueSummary(issue)).toBe('法規 1、公告 1、命令 1、評議委員會文書 1、其他公文 2');
  });

  it('is empty for an empty month', () => {
    expect(issueSections({ laws: [], documents: [] })).toEqual([]);
  });
});
