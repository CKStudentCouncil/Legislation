import { describe, expect, it } from 'vitest';
import type { LegislationContent, LegislationHistory } from 'src/ts/models.ts';
import { ContentType } from 'src/ts/models.ts';
import {
  articleHistories,
  chooseVersions,
  clauseRange,
  compareContent,
  compareLines,
  CURRENT,
  diffSegments,
  foldLines,
  isRewrite,
  noteOf,
  versionsOf,
} from 'src/ts/legislation-compare.ts';

function clause(title: string, content: string, more: Partial<LegislationContent> = {}): LegislationContent {
  return { title, content, subtitle: '', deleted: false, index: 0, type: ContentType.Clause, ...more };
}

const chapter = (title: string, subtitle: string): LegislationContent => clause(title, '', { subtitle, type: ContentType.Chapter });

const summary = (entries: ReturnType<typeof compareContent>) => entries.map((e) => `${(e.after ?? e.before)!.title} ${e.status}`);

// 主席副主席選舉罷免法 第 67 條, before and after the 2026/03/31 amendment.
const ART_67_OLD = [
  '選舉或罷免無效之訴，經評議委員會判決無效確定者，其選舉或罷免無效，並定期重行選舉或罷免。若選舉或罷免無效成立，選舉委員自判決確定當日起視同解職，經由該次選舉當選之正副主席亦同。原選舉委員應於下任選舉委員上任前交付選舉相關報告予班代大會。',
  '其違法屬選舉無效者，原候選人登記無效，應重行登記；其違法屬罷免無效者，原提議人之領銜人應重行提案。',
  '前項提案不受本法第五十一條第四款規定之限制。',
].join('\n');
const ART_67_NEW = [
  '選舉或罷免無效之訴，評議委員會得為下列判決：',
  '一、選舉或罷免無效，並定期重行選舉或罷免。',
  '二、選舉或罷免投票無效，應定期再行投票。',
  '如為第一項第一款之判決，選舉委員自判決確定當日起視同解職，經由該次選舉當選之正副主席亦同；原選舉委員應於下任選舉委員上任前交付選舉相關報告予班代大會，不受本法第五十一條第四款規定之限制。',
  '第一項第一款判決，選舉無效者，原候選人登記無效，應重行登記；罷免無效者，原提議人之領銜人應重行提案。',
  '如為第一項第二款之判決，選舉委員會應於判決確定後兩周內辦理再行投票，經由原投票當選之正副主席視同解職。',
].join('\n');

describe('diffSegments', () => {
  it('marks only what changed', () => {
    expect(diffSegments('開票所應置選監委至少三人。', '開票所應置選監委至少二人。')).toEqual([
      { kind: 'same', text: '開票所應置選監委至少' },
      { kind: 'removed', text: '三' },
      { kind: 'added', text: '二' },
      { kind: 'same', text: '人。' },
    ]);
  });

  it('folds a coincidence of one or two characters into the edits around it', () => {
    const segments = diffSegments('甲方應即通知', '乙方得即公告');
    expect(segments.filter((s) => s.kind === 'same')).toEqual([]);
    expect(segments).toEqual([
      { kind: 'removed', text: '甲方應即通知' },
      { kind: 'added', text: '乙方得即公告' },
    ]);
  });

  it('leaves two separate insertions apart', () => {
    expect(diffSegments('主席得召開', '班聯會主席得依法召開').map((s) => s.kind)).toEqual(['added', 'same', 'added', 'same']);
  });
});

describe('compareLines', () => {
  it('pairs each line with the one most like it, not the one in the same place', () => {
    const lines = compareLines('本會設主席一人。\n主席任期半年。', '本會置副主席一人，由會員選舉之。\n主席任期一年。');
    const edited = lines.find((l) => l.before === '主席任期半年。');
    expect(edited?.after).toBe('主席任期一年。');
  });

  it('numbers paragraphs on each side and never a numbered item', () => {
    const lines = compareLines('有下列情形者：\n一、甲\n二、乙\n前項情形準用之。', '有下列情形者：\n一、甲\n前項情形準用之。');
    expect(lines.map((l) => [l.beforeNumber, l.afterNumber, l.item])).toEqual([
      [1, 1, false],
      [undefined, undefined, true],
      [undefined, undefined, true],
      [2, 2, false],
    ]);
  });

  it('does not number a clause of a single paragraph', () => {
    expect(compareLines('主席任期半年。', '主席任期一年。')[0]).not.toHaveProperty('afterNumber');
  });
});

describe('foldLines', () => {
  it('gathers runs of unchanged paragraphs and items separately, and leaves a single one alone', () => {
    const before = '引言\n一、甲\n二、乙\n三、丙\n結語舊';
    const blocks = foldLines(compareLines(before, before.replace('結語舊', '結語新')));
    expect(blocks.map((b) => (b.fold ? `${b.lines.length} ${b.unit}` : b.line.after))).toEqual(['引言', '3 款', '結語新']);
  });
});

describe('compareContent', () => {
  it('tells what was modified, added, removed and left alone, each removed item where it stood', () => {
    const entries = compareContent(
      [clause('第 1 條', '甲'), clause('第 2 條', '要廢掉的'), clause('第 3 條', '丙')],
      [clause('第 1 條', '甲'), clause('第 3 條', '丙改'), clause('第 3-1 條', '全新的一條')],
    );
    expect(summary(entries)).toEqual(['第 1 條 unchanged', '第 2 條 removed', '第 3 條 modified', '第 3-1 條 added']);
  });

  it('follows an article to its new number instead of calling every later one rewritten', () => {
    const entries = compareContent(
      [clause('第 1 條', '甲條的內容'), clause('第 2 條', '乙條的內容')],
      [clause('第 1 條', '甲條的內容'), clause('第 2 條', '插入的新內容'), clause('第 3 條', '乙條的內容')],
    );
    expect(entries.map((e) => [e.before?.title, e.after?.title])).toEqual([
      ['第 1 條', '第 1 條'],
      [undefined, '第 2 條'],
      ['第 2 條', '第 3 條'],
    ]);
  });

  it('counts an article marked deleted as removed', () => {
    const [entry] = compareContent([clause('第 1 條', '甲')], [clause('第 1 條', '甲', { deleted: true })]);
    expect(entry!.status).toBe('removed');
  });

  it('notes a clause whose text stands but whose linked resolutions changed', () => {
    const resolutionUrls = [{ title: '就選務人員連署事', url: 'https://law.cksc.tw/document/x' }];
    const [entry] = compareContent([clause('第 30 條', '甲')], [clause('第 30 條', '甲', { resolutionUrls })]);
    expect(entry!.status).toBe('noted');
    expect(noteOf(entry!)).toBe('增列相關決議：就選務人員連署事');
  });

  it('matches a heading that repeats in every part with the nearest one', () => {
    const before = [chapter('第 一 章', '總則'), clause('第 1 條', '甲'), chapter('第 一 章', '罷免'), clause('第 2 條', '乙')];
    const after = [chapter('第 一 章', '總則'), clause('第 1 條', '甲'), chapter('第 一 章', '罷免程序'), clause('第 2 條', '乙')];
    expect(summary(compareContent(before, after))).toEqual(['第 一 章 unchanged', '第 1 條 unchanged', '第 一 章 modified', '第 2 條 unchanged']);
  });
});

describe('isRewrite', () => {
  it('takes a clause mostly written anew for a rewrite', () => {
    const [entry] = compareContent([clause('第 67 條', ART_67_OLD)], [clause('第 67 條', ART_67_NEW)]);
    expect(isRewrite(entry!)).toBe(true);
  });

  it('does not for one that only gained paragraphs', () => {
    const before = '投、開票所各置主任監察員一人，監察員若干人，監察投票、開票工作並作成紀錄送交監督委員會備查。';
    const added = `${before}\n前項紀錄應自投票日起保存六個月，任何會員均得向監督委員會申請閱覽，監督委員會不得拒絕。`;
    const [entry] = compareContent([clause('第 40 條', before)], [clause('第 40 條', added)]);
    expect(isRewrite(entry!)).toBe(false);
  });

  it('does not for one with a few words changed', () => {
    const before = '投、開票所各置主任監察員一人，監察員若干人，監察投票、開票工作。\n投票所應置選監委至少一人，開票所應置選監委至少三人。';
    const [entry] = compareContent([clause('第 40 條', before)], [clause('第 40 條', before.replace('三人', '二人'))]);
    expect(isRewrite(entry!)).toBe(false);
  });
});

describe('clauseRange', () => {
  it('names a run of articles by its ends', () => {
    expect(clauseRange([clause('第 1 條', ''), clause('第 18 條', '')])).toBe('第 1 至 18 條');
    expect(clauseRange([clause('第 80-1 條', '')])).toBe('第 80-1 條');
  });
});

describe('articleHistories', () => {
  const versions = [
    [clause('第 1 條', '甲'), clause('第 2 條', '乙'), clause('第 3 條', '丙')],
    [clause('第 1 條', '甲'), clause('第 2 條', '乙二'), clause('第 3 條', '丙')],
    [clause('第 1 條', '甲'), clause('第 2 條', '乙三'), clause('第 4 條', '丁')],
  ];

  it('counts how often each article changed and keeps one that was dropped', () => {
    const histories = articleHistories(versions);
    expect(histories.map((h) => [h.number, h.changes, h.gone])).toEqual([
      ['1', [], false],
      ['2', [1, 2], false],
      ['4', [2], false],
      ['3', [2], true],
    ]);
  });
});

describe('versionsOf and chooseVersions', () => {
  const amendment = (contentId: string | undefined, month: number): LegislationHistory => ({
    ...(contentId && { contentId }),
    brief: `第 ${month} 次`,
    amendedAt: new Date(2026, month, 1),
  });
  const versions = versionsOf([amendment('b', 2), amendment(undefined, 1), amendment('a', 0)]);

  it('lists stored versions oldest first and ends with the law as it stands', () => {
    expect(versions.map((v) => v.id)).toEqual(['a', 'b', CURRENT]);
  });

  it.each([
    [undefined, undefined, { from: 'a', to: 'b' }],
    [undefined, 'a', { from: undefined, to: 'a' }],
    ['a', undefined, { from: 'a', to: CURRENT }],
    [undefined, CURRENT, { from: 'b', to: CURRENT }],
    ['nonsense', 'nonsense', { from: 'a', to: 'b' }],
  ])('chooses for from=%s to=%s', (from, to, expected) => {
    expect(chooseVersions(versions, from, to)).toEqual(expected);
  });

  it('compares the law with nothing when no amendment was stored', () => {
    expect(chooseVersions(versionsOf([amendment(undefined, 0)]))).toEqual({ from: undefined, to: CURRENT });
  });
});
