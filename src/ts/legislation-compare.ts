// Comparing two versions of a law, article by article: which article became which, what changed inside it, and how far to fold what did not.
// Pure, so it can be tested without a page. The three comparison views and the amendment drafter's preview are drawn from what is here.
import { diffArrays, diffChars } from 'diff';
import type { LegislationContent, LegislationHistory } from './models.ts';

export interface Segment {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

// An unchanged run this short between two edits is noise in Chinese text, where one character is often a word of its own.
const NOISE = 2;

type Hunk = { same: string } | { removed: string; added: string };

/** The character differences between two texts, with the confetti of one- and two-character coincidences folded into the edits around it. */
export function diffSegments(before: string, after: string): Segment[] {
  const hunks: Hunk[] = [];
  for (const part of diffChars(before, after)) {
    const last = hunks[hunks.length - 1];
    if (!part.added && !part.removed) hunks.push({ same: part.value });
    else if (last && 'removed' in last) {
      if (part.removed) last.removed += part.value;
      else last.added += part.value;
    } else hunks.push({ removed: part.removed ? part.value : '', added: part.added ? part.value : '' });
  }

  const merged: Hunk[] = [];
  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i]!;
    const previous = merged[merged.length - 1];
    const next = hunks[i + 1];
    if (
      'same' in hunk &&
      hunk.same.length <= NOISE &&
      !hunk.same.includes('\n') &&
      previous &&
      'removed' in previous &&
      next &&
      'removed' in next &&
      // two plain insertions (or two plain removals) with a word between them read better left as they are
      (previous.removed || next.removed) &&
      (previous.added || next.added)
    ) {
      previous.removed += hunk.same + next.removed;
      previous.added += hunk.same + next.added;
      i++;
    } else merged.push({ ...hunk });
  }

  return merged.flatMap((hunk): Segment[] => {
    if ('same' in hunk) return [{ kind: 'same', text: hunk.same }];
    const segments: Segment[] = [];
    if (hunk.removed) segments.push({ kind: 'removed', text: hunk.removed });
    if (hunk.added) segments.push({ kind: 'added', text: hunk.added });
    return segments;
  });
}

/** How much of two texts is shared, from 0 to 1. */
export function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  const same = diffSegments(a, b).reduce((sum, s) => sum + (s.kind === 'same' ? s.text.length : 0), 0);
  return (2 * same) / (a.length + b.length);
}

/** A numbered item (款, 目), as opposed to a paragraph (項) of its own. */
export const ITEM = /^[(（]?[一二三四五六七八九十]+[)）、]/;

export interface ComparedLine {
  /** Missing when the line is new. */
  before?: string;
  /** Missing when the line was removed. */
  after?: string;
  item: boolean;
  /** The paragraph's number on each side, where that side has more than one paragraph. Items have none. */
  beforeNumber?: number;
  afterNumber?: number;
}

export function isUnchangedLine(line: ComparedLine): boolean {
  return line.before === line.after;
}

// Two lines less alike than this are shown as one removed and one added, not as one edited.
const PAIRABLE = 0.4;

type LinePair = Pick<ComparedLine, 'before' | 'after'>;

/** Pairs the lines of a changed block with the lines most like them, keeping both in order. */
function pairBlock(removed: string[], added: string[]): LinePair[] {
  const rows: LinePair[] = [];
  let next = 0;
  for (const line of removed) {
    let best = -1;
    let bestScore = PAIRABLE;
    for (let j = next; j < added.length; j++) {
      const score = similarity(line, added[j]!);
      if (score > bestScore) {
        best = j;
        bestScore = score;
      }
    }
    if (best === -1) rows.push({ before: line });
    else {
      for (; next < best; next++) rows.push({ after: added[next]! });
      rows.push({ before: line, after: added[best]! });
      next = best + 1;
    }
  }
  for (; next < added.length; next++) rows.push({ after: added[next]! });
  return rows;
}

function linesOf(text: string): string[] {
  return text.split('\n').filter((line) => line.trim() !== '');
}

/** The two texts of a clause, lined up paragraph by paragraph. */
export function compareLines(before: string, after: string): ComparedLine[] {
  const pairs: LinePair[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    pairs.push(...pairBlock(removed, added));
    removed = [];
    added = [];
  };
  for (const part of diffArrays(linesOf(before), linesOf(after))) {
    if (part.removed) removed.push(...part.value);
    else if (part.added) added.push(...part.value);
    else {
      flush();
      for (const line of part.value) pairs.push({ before: line, after: line });
    }
  }
  flush();

  const lines: ComparedLine[] = pairs.map((pair) => ({ ...pair, item: ITEM.test((pair.after ?? pair.before)!) }));
  for (const side of ['before', 'after'] as const) {
    const paragraphs = lines.filter((line) => line[side] !== undefined && !ITEM.test(line[side]));
    if (paragraphs.length > 1) paragraphs.forEach((line, i) => (line[side === 'before' ? 'beforeNumber' : 'afterNumber'] = i + 1));
  }
  return lines;
}

export type LineBlock = { fold: false; line: ComparedLine } | { fold: true; lines: ComparedLine[]; unit: '項' | '款' };

/** The lines with every run of two or more unchanged ones of a kind gathered up, to be shown as one "N 項未修正". */
export function foldLines(lines: ComparedLine[]): LineBlock[] {
  const blocks: LineBlock[] = [];
  let run: ComparedLine[] = [];
  const flush = () => {
    if (run.length > 1) blocks.push({ fold: true, lines: run, unit: run[0]!.item ? '款' : '項' });
    else blocks.push(...run.map((line): LineBlock => ({ fold: false, line })));
    run = [];
  };
  for (const line of lines) {
    if (!isUnchangedLine(line)) {
      flush();
      blocks.push({ fold: false, line });
      continue;
    }
    if (run.length && run[0]!.item !== line.item) flush();
    run.push(line);
  }
  flush();
  return blocks;
}

/** `noted`: the text stands, and only the resolutions linked to it or its freeze changed. */
export type ChangeStatus = 'unchanged' | 'modified' | 'added' | 'removed' | 'noted';

export interface ComparedEntry {
  /** Unique within one comparison. */
  key: string;
  status: ChangeStatus;
  before?: LegislationContent;
  after?: LegislationContent;
}

export function isClause(content: LegislationContent): boolean {
  return content.type.firebase === 'Clause' || content.type.firebase === 'SpecialClause';
}

/** `第 19 條【不得登記為候選人】`, or `第 一 章 總則` for a heading. */
export function headingOf(content: LegislationContent): string {
  if (!content.subtitle) return content.title;
  return isClause(content) ? `${content.title}【${content.subtitle}】` : `${content.title} ${content.subtitle}`;
}

/** The text a content item has in force: a deleted one has none. */
export function textOf(content: LegislationContent | undefined): string {
  return content && !content.deleted ? (content.content ?? '') : '';
}

function marksOf(content: LegislationContent): string {
  return JSON.stringify([content.frozenBy ?? '', (content.resolutionUrls ?? []).map((r) => [r.title, r.url])]);
}

/** What became of one item between two versions, either of which may not have had it. */
export function statusOf(before: LegislationContent | undefined, after: LegislationContent | undefined): ChangeStatus {
  if (!before) return 'added';
  if (!after) return 'removed';
  if (!!before.deleted !== !!after.deleted) return after.deleted ? 'removed' : 'added';
  const differs = !after.deleted && (headingOf(before).trim() !== headingOf(after).trim() || textOf(before).trim() !== textOf(after).trim());
  if (differs) return 'modified';
  return marksOf(before) !== marksOf(after) ? 'noted' : 'unchanged';
}

/** Why a `noted` entry is listed. */
export function noteOf(entry: ComparedEntry): string {
  const notes: string[] = [];
  const before = entry.before?.resolutionUrls ?? [];
  const after = entry.after?.resolutionUrls ?? [];
  const added = after.filter((r) => !before.some((b) => b.url === r.url));
  if (added.length) notes.push(`增列相關決議：${added.map((r) => r.title).join('、')}`);
  else if (before.length !== after.length) notes.push('相關決議有增刪');
  if (entry.after?.frozenBy && !entry.before?.frozenBy) notes.push('標示凍結或失效');
  else if (entry.before?.frozenBy && !entry.after?.frozenBy) notes.push('解除凍結或失效標示');
  return notes.join('；') || '相關標示有變動';
}

// Which item of `before` each item of `after` was, by position in `before`.
function pairContent(before: LegislationContent[], after: LegislationContent[]): (number | undefined)[] {
  const pairs: (number | undefined)[] = after.map(() => undefined);
  const taken = new Set<number>();
  const group = (c: LegislationContent) => (isClause(c) ? 'Clause' : c.type.firebase);
  const passes: ((a: LegislationContent, b: LegislationContent) => boolean)[] = [
    // the same item as it was
    (a, b) => a.title === b.title && a.subtitle === b.subtitle && (a.content ?? '') === (b.content ?? ''),
    // the same text under a new number
    (a, b) => !!a.content && a.content === b.content,
    // the same number with new text
    (a, b) => a.title === b.title,
  ];
  for (const same of passes) {
    after.forEach((item, i) => {
      if (pairs[i] !== undefined) return;
      let best: number | undefined;
      before.forEach((old, j) => {
        if (taken.has(j) || group(old) !== group(item) || !same(old, item)) return;
        // a title such as 第 一 章 comes round again in every 編: take the nearest
        if (best === undefined || Math.abs(j - i) < Math.abs(best - i)) best = j;
      });
      if (best === undefined) return;
      pairs[i] = best;
      taken.add(best);
    });
  }
  return pairs;
}

/** Every item of either version, in the newer one's order, with what was removed standing where it stood. */
export function compareContent(before: LegislationContent[], after: LegislationContent[]): ComparedEntry[] {
  const pairs = pairContent(before, after);
  const paired = new Set(pairs);
  const entries: ComparedEntry[] = [];
  const entry = (old: LegislationContent | undefined, item: LegislationContent | undefined, key: string): ComparedEntry => ({
    key,
    status: statusOf(old, item),
    ...(old && { before: old }),
    ...(item && { after: item }),
  });

  let emitted = 0;
  const removedUpTo = (limit: number) => {
    for (; emitted < limit; emitted++) if (!paired.has(emitted)) entries.push(entry(before[emitted], undefined, `b${emitted}`));
  };
  after.forEach((item, i) => {
    const j = pairs[i];
    if (j !== undefined) removedUpTo(j);
    entries.push(entry(j === undefined ? undefined : before[j], item, `a${i}`));
  });
  removedUpTo(before.length);
  return entries;
}

// A clause mostly written anew is shown as two whole texts: marked character by character it cannot be read. What counts is how much of
// the old text is still there in a paragraph that reads much as it did, so that adding paragraphs to a clause never makes it a rewrite.
const SAME_PARAGRAPH = 0.65;
const REWRITTEN = 0.5;

export function isRewrite(entry: ComparedEntry): boolean {
  if (entry.status !== 'modified') return false;
  const before = textOf(entry.before);
  const after = textOf(entry.after);
  if (before.length < 40 || after.length < 40) return false;
  const lines = compareLines(before, after).filter((line) => line.before !== undefined);
  const survived = lines.reduce(
    (sum, line) => sum + (line.after !== undefined && similarity(line.before!, line.after) >= SAME_PARAGRAPH ? line.before!.length : 0),
    0,
  );
  return survived < REWRITTEN * lines.reduce((sum, line) => sum + line.before!.length, 0);
}

/** `19` or `80-1`, from `第 19 條`. */
export function clauseNumber(title: string): string {
  return title
    .replace(/^第\s*/, '')
    .replace(/\s*條$/, '')
    .trim();
}

/** `第 1 至 18 條`, for a run of articles. */
export function clauseRange(clauses: LegislationContent[]): string {
  const first = clauseNumber(clauses[0]?.title ?? '');
  const last = clauseNumber(clauses[clauses.length - 1]?.title ?? '');
  return first === last ? `第 ${first} 條` : `第 ${first} 至 ${last} 條`;
}

export interface ArticleHistory {
  /** The article's number as it is now, or as it last was. */
  number: string;
  subtitle: string;
  /** Not in the newest version any more. */
  gone: boolean;
  /** The article in each version, oldest first; undefined where it did not exist. */
  states: (LegislationContent | undefined)[];
  /** The versions whose text of it differs from the version before. */
  changes: number[];
}

/** Every article that has been in any of `versions` (oldest first), followed through them even where it was renumbered. */
export function articleHistories(versions: LegislationContent[][]): ArticleHistory[] {
  const count = versions.length;
  if (!count) return [];
  const blank = () => new Array<LegislationContent | undefined>(count).fill(undefined);
  const tracks = versions[count - 1]!.filter(isClause).map((clause) => {
    const states = blank();
    states[count - 1] = clause;
    return states;
  });
  for (let i = count - 1; i > 0; i--) {
    const entries = compareContent(versions[i - 1]!, versions[i]!);
    const earlier = new Map(entries.filter((e) => e.after).map((e) => [e.after!, e.before]));
    for (const states of tracks) {
      const now = states[i];
      if (now) states[i - 1] = earlier.get(now);
    }
    for (const entry of entries) {
      if (entry.after || !entry.before || !isClause(entry.before)) continue;
      const states = blank();
      states[i - 1] = entry.before;
      tracks.push(states);
    }
  }

  return tracks.map((states) => {
    const latest = [...states].reverse().find((state) => state !== undefined)!;
    const changes: number[] = [];
    for (let i = 1; i < count; i++) {
      const before = states[i - 1];
      const after = states[i];
      if (!before && !after) continue;
      const status = statusOf(before, after);
      if (status !== 'unchanged' && status !== 'noted') changes.push(i);
    }
    return { number: clauseNumber(latest.title), subtitle: latest.subtitle, gone: states[count - 1] === undefined, states, changes };
  });
}

/** The law as it stands, as a version to compare with. */
export const CURRENT = 'current';

export interface LawVersion {
  /** The stored snapshot's ID, or `current`. */
  id: string;
  date?: Date;
  brief: string;
  link?: string;
}

/** What can be compared: every amendment whose full text was stored, oldest first, and the law as it stands. */
export function versionsOf(history: LegislationHistory[]): LawVersion[] {
  const stored = history
    .filter((h) => h.contentId)
    .sort((a, b) => a.amendedAt.valueOf() - b.amendedAt.valueOf())
    .map((h): LawVersion => ({ id: h.contentId!, date: h.amendedAt, brief: h.brief, ...(h.link && { link: h.link }) }));
  return [...stored, { id: CURRENT, brief: '現行條文' }];
}

/**
 * The two versions to show, from what the address asks for. With nothing asked, the latest stored amendment against the one before it;
 * with only an older version, that one against the law as it stands. `from` is undefined when nothing earlier is stored.
 */
export function chooseVersions(versions: LawVersion[], from?: string, to?: string): { from: string | undefined; to: string } {
  const known = (id: string | undefined) => versions.some((v) => v.id === id);
  const latestStored = versions[versions.length - 2]?.id ?? CURRENT;
  const chosenTo = known(to) ? to! : known(from) && from !== CURRENT ? CURRENT : latestStored;
  if (known(from)) return { from, to: chosenTo };
  const position = versions.findIndex((v) => v.id === chosenTo);
  return { from: versions[position - 1]?.id, to: chosenTo };
}
