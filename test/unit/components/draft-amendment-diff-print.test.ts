// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DraftAmendmentDiffPrint from 'components/legislation/DraftAmendmentDiffPrint.vue';
import type { DraftContent } from 'src/stores/draft-amendment.ts';
import type { LegislationContent } from 'src/ts/models.ts';
import { ContentType } from 'src/ts/models.ts';

function clause(title: string, content: string, subtitle = ''): LegislationContent {
  return { title, subtitle, content, index: 0, type: ContentType.Clause } as LegislationContent;
}

// The first row of the comparison table: [修正條文, 現行條文].
function cells(status: DraftContent['status'], original: LegislationContent | undefined, current: LegislationContent) {
  const change = { id: 'a', status, current, comment: '理由', ...(original && { originalContent: original }) } as DraftContent;
  const wrapper = mount(DraftAmendmentDiffPrint, {
    props: { legislation: undefined, amendmentType: 'partial', partialContent: [change], fullContent: [] },
  });
  const [after, before] = wrapper.findAll('tbody tr')[0]!.findAll('td');
  const marked = (cell: typeof after, tag: string) => cell!.findAll(tag).map((e) => e.text());
  // The paragraph numbers that show: a line that takes none still has its number element, hidden.
  const numbers = (cell: typeof after) =>
    cell!
      .findAll('.diff-line-number')
      .filter((e) => !e.attributes('style')?.includes('hidden'))
      .map((e) => e.text());
  return {
    numbers: { after: numbers(after), before: numbers(before) },
    after: { text: after!.text(), ins: marked(after, 'ins'), del: marked(after, 'del') },
    before: { text: before!.text(), ins: marked(before, 'ins'), del: marked(before, 'del') },
  };
}

describe('DraftAmendmentDiffPrint', () => {
  it('strikes removals in 現行條文 only and underlines additions in 修正條文 only', () => {
    const { after, before } = cells('modified', clause('第一條', '主席得召開會議。'), clause('第一條', '主席應召開會議。'));
    expect(after).toMatchObject({ ins: ['應'], del: [] });
    expect(after.text).toContain('主席應召開會議。');
    expect(before).toMatchObject({ ins: [], del: ['得'] });
    expect(before.text).toContain('主席得召開會議。');
  });

  it('keeps each side to its own lines when a whole paragraph is replaced', () => {
    const { after, before } = cells('modified', clause('第一條', '甲\n乙\n丙'), clause('第一條', '甲\n丙\n丁'));
    expect(after.text).not.toContain('乙');
    expect(after.ins).toEqual(['丁']);
    expect(before.text).not.toContain('丁');
    expect(before.del).toEqual(['乙']);
  });

  it('gives no paragraph number to a removed list item', () => {
    const { numbers } = cells('modified', clause('第一條', '甲\n一、乙\n丙'), clause('第一條', '甲\n丙'));
    expect(numbers).toEqual({ after: ['1', '2'], before: ['1', '2'] });
  });

  it('marks a changed heading', () => {
    const { after, before } = cells('modified', clause('第一條', '甲', '舊名'), clause('第一條', '甲', '新名'));
    expect(after.ins).toEqual(['新']);
    expect(before.del).toEqual(['舊']);
  });

  it('underlines the whole of an added clause', () => {
    const { after, before } = cells('added', undefined, clause('第二條', '全新條文。'));
    expect(after.ins).toEqual(['第二條', '全新條文。']);
    expect(before).toEqual({ text: '（新增）', ins: [], del: [] });
  });

  it('strikes the whole of a deleted clause', () => {
    const live = clause('第三條', '舊條文。');
    const { after, before } = cells('deleted', live, live);
    expect(after).toEqual({ text: '（刪除）', ins: [], del: [] });
    expect(before.del).toEqual(['第三條', '舊條文。']);
  });
});
