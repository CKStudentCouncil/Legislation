import { describe, expect, it } from 'vitest';
import type { DraftContent } from 'src/stores/draft-amendment.ts';
import type { LegislationContent } from 'src/ts/models.ts';
import { ContentType } from 'src/ts/models.ts';
import { clauseCount, foldableRuns, matchesClause, refreshStatus, suggestTitle, tidyContent } from 'src/ts/draft-changes.ts';

function clause(title: string, content = '內容'): LegislationContent {
  return { title, content, subtitle: '', deleted: false, index: 0, type: ContentType.Clause };
}

function item(id: string, status: DraftContent['status'] = 'unchanged', content = '原文'): DraftContent {
  const original = clause(`第 ${id} 條`, '原文');
  return { id, status, originalContent: original, current: { ...original, content }, comment: '' };
}

describe('refreshStatus', () => {
  it('marks a clause modified once it differs, and unchanged again when it is put back', () => {
    const draft = item('1');
    draft.current.content = '新文';
    refreshStatus(draft);
    expect(draft.status).toBe('modified');
    draft.current.content = '原文';
    refreshStatus(draft);
    expect(draft.status).toBe('unchanged');
  });

  it('leaves an added or deleted clause as it is', () => {
    const draft = item('1', 'deleted');
    refreshStatus(draft);
    expect(draft.status).toBe('deleted');
  });

  it('compares a saved draft, whose types are plain objects, with the live clause', () => {
    const draft = item('1');
    draft.current = JSON.parse(JSON.stringify(draft.current)) as LegislationContent;
    refreshStatus(draft);
    expect(draft.status).toBe('unchanged');
  });
});

describe('tidyContent', () => {
  it('widens punctuation and trims what the drafter changed', () => {
    const current = clause('第 1 條', ' 甲,乙 ');
    current.subtitle = '【名稱】';
    tidyContent(current, clause('第 1 條'));
    expect(current).toMatchObject({ content: '甲，乙', subtitle: '名稱' });
  });

  it('leaves untouched text alone, half-width punctuation and all', () => {
    const current = clause('第 1 條', '甲,乙');
    tidyContent(current, clause('第 1 條', '甲,乙'));
    expect(current.content).toBe('甲,乙');
  });
});

describe('suggestTitle', () => {
  const law = [clause('第 39 條'), clause('第 40 條'), clause('第 40-1 條'), clause('第 41 條')];

  it('numbers an article put between two after the one before it', () => {
    expect(suggestTitle(law, 0, ContentType.Clause)).toBe('第 39-1 條');
    expect(suggestTitle(law, 2, ContentType.Clause)).toBe('第 40-2 條');
  });

  it('takes the next number at the end of the law', () => {
    expect(suggestTitle(law, 3, ContentType.Clause)).toBe('第 42 條');
  });

  it('numbers a heading in its own sequence', () => {
    expect(suggestTitle(law, 0, ContentType.Chapter)).toBe('第 一 章');
  });
});

describe('foldableRuns', () => {
  const items = Array.from({ length: 12 }, (_, i) => item(String(i + 1), i === 5 ? 'modified' : 'unchanged'));

  it('folds what is away from the changes', () => {
    expect(foldableRuns(items).map((r) => r.ids)).toEqual([
      ['1', '2', '3'],
      ['9', '10', '11', '12'],
    ]);
  });

  it('folds nothing in a draft that has no changes yet', () => {
    expect(foldableRuns(items.map((i) => ({ ...i, status: 'unchanged' as const })))).toEqual([]);
  });
});

describe('matchesClause', () => {
  it('finds a number or words however they are spaced', () => {
    expect(matchesClause(clause('第 40 條', '投票所監察員'), '第40條')).toBe(true);
    expect(matchesClause(clause('第 40 條', '投票所監察員'), '監察')).toBe(true);
    expect(matchesClause(clause('第 40 條', '投票所監察員'), '罷免')).toBe(false);
  });
});

describe('clauseCount', () => {
  it('counts the articles that stay in force, not the headings or the deleted ones', () => {
    const chapter = { ...clause('第一章', ''), type: ContentType.Chapter };
    const special = { ...clause('第 2 條'), type: ContentType.SpecialClause };
    expect(clauseCount([chapter, clause('第 1 條'), special, { ...clause('第 3 條'), deleted: true }])).toBe(2);
  });
});
