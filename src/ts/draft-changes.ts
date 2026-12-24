// What the two amendment editors (就地修正 and 分步引導) share: whether a clause has been changed, what a new one is called, and which parts
// of a long law can be folded away. Pure, so it can be tested without a page.
import type { DraftContent } from 'src/stores/draft-amendment.ts';
import type { ContentType, LegislationContent } from './models.ts';
import { generateContentTitle, normalizeClauseSubtitle, normalizeClauseText } from './legislation-editing.ts';
import { clauseNumber, isClause } from './legislation-compare.ts';

function sameContent(a: LegislationContent, b: LegislationContent): boolean {
  return (
    a.type.firebase === b.type.firebase &&
    a.title === b.title &&
    (a.subtitle ?? '') === (b.subtitle ?? '') &&
    (a.content ?? '') === (b.content ?? '') &&
    !!a.deleted === !!b.deleted
  );
}

/** Marks a clause `modified` or `unchanged` by whether it still reads as the law does. Added and deleted items keep their status. */
export function refreshStatus(item: DraftContent): void {
  if (item.status === 'added' || item.status === 'deleted' || !item.originalContent || !item.current) return;
  const status = sameContent(item.current, item.originalContent) ? 'unchanged' : 'modified';
  if (item.status !== status) item.status = status;
}

/**
 * Tidies what was typed, as the law editor does, but only in a field the drafter changed: a law has old punctuation of its own, and opening
 * a clause must not turn it into an amendment.
 */
export function tidyContent(current: LegislationContent, original?: LegislationContent): void {
  if (current.content !== undefined && current.content !== original?.content) current.content = normalizeClauseText(current.content);
  if (current.subtitle !== undefined && current.subtitle !== original?.subtitle) current.subtitle = normalizeClauseSubtitle(current.subtitle);
}

/**
 * The title suggested for a new item put after `position` (-1: at the start). An article between two others takes the number before it
 * with `-1`, `-2`…; anything else takes the next number after the highest.
 */
export function suggestTitle(contents: LegislationContent[], position: number, type: ContentType): string {
  const next = generateContentTitle(contents, type);
  if (!type.arabicOrdinal || !contents.slice(position + 1).some(isClause)) return next;
  const previous = contents
    .slice(0, position + 1)
    .reverse()
    .find(isClause);
  if (!previous) return next;
  const base = clauseNumber(previous.title).split('-')[0]!;
  const taken = new Set(contents.filter(isClause).map((c) => clauseNumber(c.title)));
  let part = 1;
  while (taken.has(`${base}-${part}`)) part++;
  return `第 ${base}-${part} ${type.translation}`;
}

export interface Run {
  /** The IDs of the items folded together, in order. */
  ids: string[];
}

/**
 * The stretches worth folding away when a draft that already has changes is opened: at least three untouched items in a row, none within
 * `context` of a change. A draft without changes folds nothing, since the drafter is still looking for what to change.
 */
export function foldableRuns(items: DraftContent[], context = 2): Run[] {
  const changed = items.map((item) => item.status !== 'unchanged');
  if (!changed.includes(true)) return [];
  const runs: Run[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 3) runs.push({ ids: run });
    run = [];
  };
  items.forEach((item, i) => {
    const near = changed.slice(Math.max(0, i - context), i + context + 1).includes(true);
    if (near) flush();
    else run.push(item.id);
  });
  flush();
  return runs;
}

/** Whether a clause's number, subtitle or text holds what was typed in the search box. */
export function matchesClause(content: LegislationContent, query: string): boolean {
  const needle = query.replace(/\s+/g, '').toLowerCase();
  if (!needle) return true;
  return [content.title, content.subtitle, content.content ?? ''].some((text) => (text ?? '').replace(/\s+/g, '').toLowerCase().includes(needle));
}

/** The changes of a partial draft, in the law's order. */
export function changedItems(items: DraftContent[]): DraftContent[] {
  return items.filter((item) => item.status !== 'unchanged');
}

export function lacksReason(item: DraftContent): boolean {
  return item.status !== 'unchanged' && !item.comment?.trim();
}

/** The articles a full-text amendment would leave in force: what its promulgation order and its line of legislative history count. */
export function clauseCount(contents: LegislationContent[]): number {
  return contents.filter((content) => isClause(content) && !content.deleted).length;
}

export const CHANGE_LABELS: Record<Exclude<DraftContent['status'], 'unchanged'>, string> = {
  modified: '修正',
  added: '新增',
  deleted: '刪除',
};
