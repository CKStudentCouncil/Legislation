// What changed between two versions of a 公文, field by field, for the history viewer (DocumentHistoryDialog). It reads a document as Firestore
// stores it (enum keys, not instances), which is what a history snapshot and a read without the converter both give. A time may be a Timestamp,
// a Date or epoch milliseconds (listDocumentHistory sends the last).
//
// Every stored field is compared. One this file does not name is still listed, under 其他欄位 by its key, so that a field added to Document later
// shows in the history before anyone remembers to name it here. Only HISTORY_IGNORED_FIELDS, which make no version, are left out.
//
// Comparing a body needs DOMParser, so this is for the browser (and jsdom).
import { DocumentConfidentiality, DocumentSpecificIdentity, DocumentType } from './models.ts';
import type { Attachment } from './models.ts';
import { HISTORY_IGNORED_FIELDS, REVERT_KEPT_FIELDS, formatDocumentId, hasOwn } from './shared-utils.ts';
import { formatDateTime } from './text-utils.ts';

export type StoredDocument = Record<string, unknown>;

export type ChangeSection = 'content' | 'attachments' | 'audience' | 'issue' | 'meeting' | 'status' | 'access' | 'other';

/** The sections in the order they are read, with their headings. */
export const CHANGE_SECTIONS: { section: ChangeSection; title: string }[] = [
  { section: 'content', title: '內容' },
  { section: 'attachments', title: '附件' },
  { section: 'audience', title: '受文' },
  { section: 'issue', title: '發文' },
  { section: 'meeting', title: '會議' },
  { section: 'status', title: '發布與保密' },
  { section: 'access', title: '權限' },
  { section: 'other', title: '其他欄位' },
];

export interface ListEntry {
  text: string;
  state: 'kept' | 'added' | 'removed';
}

export interface AttachmentChange {
  state: 'added' | 'removed' | 'changed' | 'moved';
  /** Where it stands in the newer list, counted from 1; for a removed one, where it stood in the older. */
  position: number;
  /** Where it stood before, when it was moved. */
  from?: number;
  before?: Attachment;
  after?: Attachment;
  urls: ListEntry[];
}

interface Change {
  key: string;
  label: string;
  section: ChangeSection;
  /** The short name a list of versions shows. */
  tag: string;
}

export type FieldChange = Change &
  (
    | { kind: 'value' | 'text'; before: string; after: string }
    | { kind: 'list'; entries: ListEntry[]; reordered: boolean }
    // `before` and `after` are the body as plain lines; the HTML is kept for showing what the lines cannot, such as formatting.
    | { kind: 'body'; before: string; after: string; beforeHtml: string; afterHtml: string }
    | { kind: 'attachments'; items: AttachmentChange[]; unchanged: number }
  );

/* ------------------------------------------------------------------ reading stored values */

// One spelling for the ways the same value reaches us: absent, null, '' and [] are all nothing (some writes leave an empty field out and others
// store it), every kind of time is epoch milliseconds, and the keys of a map are in order.
function normalize(value: unknown): unknown {
  if (value === undefined || value === null || value === '' || typeof value === 'function') return null;
  if (typeof value !== 'object') return value;
  if (typeof (value as { toMillis?: unknown }).toMillis === 'function') return (value as { toMillis: () => number }).toMillis();
  if (value instanceof Date) return value.getTime();
  if (Array.isArray(value)) return value.length ? value.map(normalize) : null;
  const entries = Object.entries(value)
    .map(([key, entry]) => [key, normalize(entry)] as const)
    .filter(([, entry]) => entry !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.length ? Object.fromEntries(entries) : null;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function text(value: unknown): string {
  const plain = normalize(value);
  if (plain === null) return '';
  return typeof plain === 'string' ? plain : JSON.stringify(plain);
}

function texts(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.map(text).filter(Boolean);
}

// A key nothing registers (a retired identity, say) is shown as it is stored rather than as nothing.
function enumName(values: Record<string, { translation: string }>, key: string): string {
  return hasOwn(values, key) ? values[key]!.translation : key;
}

const identityName = (key: string) => enumName(DocumentSpecificIdentity.VALUES, key);

function time(value: unknown, withSeconds = false): string {
  const plain = normalize(value);
  if (typeof plain !== 'number') return text(plain);
  // Taipei is a whole number of hours from UTC, so the seconds of the minute are the same in both.
  return withSeconds ? `${formatDateTime(plain)}:${String(Math.floor(plain / 1000) % 60).padStart(2, '0')}` : formatDateTime(plain);
}

function attachmentsOf(value: unknown): Attachment[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry: Partial<Attachment> | null | undefined) => ({
    description: text(entry?.description),
    urls: entry?.urls ? texts(entry.urls) : [],
  }));
}

/**
 * A body as lines of plain text, keeping what a reader can see besides the words: list markers, the cells of a table, where a link goes and
 * which pictures are there.
 */
export function htmlToLines(html: unknown): string {
  if (typeof html !== 'string' || !html) return '';
  const BLOCKS = new Set(
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION DD DIV DL DT FIGURE H1 H2 H3 H4 H5 H6 HR LI OL P PRE SECTION TABLE TR UL'.split(' '),
  );
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      out += (node.textContent ?? '').replace(/\s+/g, ' ');
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as Element;
    const tag = element.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE') return;
    if (tag === 'BR') {
      out += '\n';
      return;
    }
    if (tag === 'IMG' || tag === 'IFRAME' || tag === 'VIDEO') {
      const source = element.getAttribute('src') ?? '';
      // An image pasted into the editor is stored as its own bytes, which no one can read.
      const name = element.getAttribute('alt') || (source.startsWith('data:') ? '' : source);
      out += `［${tag === 'IMG' ? '圖片' : '嵌入內容'}${name ? `：${name}` : ''}］`;
      return;
    }
    const block = BLOCKS.has(tag);
    if (block) out += '\n';
    if (tag === 'LI') {
      const list = element.parentElement;
      out += list?.tagName === 'OL' ? `${Array.from(list.children).indexOf(element) + 1}. ` : '• ';
    }
    if ((tag === 'TD' || tag === 'TH') && element.previousElementSibling) out += ' ｜ ';
    element.childNodes.forEach(walk);
    if (tag === 'A') {
      const href = element.getAttribute('href');
      if (href && href !== element.textContent?.trim()) out += `（${href}）`;
    }
    if (block) out += '\n';
  };
  new DOMParser().parseFromString(html, 'text/html').body.childNodes.forEach(walk);
  return (
    out
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      // A list item that holds a paragraph would otherwise leave its marker on a line of its own.
      .replace(/^(•|\d+\.)\n/gm, '$1 ')
  );
}

/* ------------------------------------------------------------------ comparing lists */

/** Two lists compared as collections: the newer one in its order, then what it no longer has, and whether what both have changed places. */
export function diffList(before: string[], after: string[]): { entries: ListEntry[]; reordered: boolean } {
  const unmatched = new Map<string, number>();
  for (const item of before) unmatched.set(item, (unmatched.get(item) ?? 0) + 1);
  const matched = new Map<string, number>();
  const entries = after.map((item): ListEntry => {
    const left = unmatched.get(item) ?? 0;
    if (!left) return { text: item, state: 'added' };
    unmatched.set(item, left - 1);
    matched.set(item, (matched.get(item) ?? 0) + 1);
    return { text: item, state: 'kept' };
  });
  const keptBefore: string[] = [];
  const removed: ListEntry[] = [];
  for (const item of before) {
    const left = matched.get(item) ?? 0;
    if (left) {
      matched.set(item, left - 1);
      keptBefore.push(item);
    } else removed.push({ text: item, state: 'removed' });
  }
  const keptAfter = entries.filter((e) => e.state === 'kept').map((e) => e.text);
  return { entries: [...entries, ...removed], reordered: JSON.stringify(keptBefore) !== JSON.stringify(keptAfter) };
}

// The values of a longest increasing subsequence: the ones that can be said to have stayed where they were while the rest were moved.
function stayedPut(positions: number[]): Set<number> {
  const runs: number[][] = [];
  positions.forEach((position, i) => {
    let best: number[] = [];
    for (let j = 0; j < i; j++) if (positions[j]! < position && runs[j]!.length > best.length) best = runs[j]!;
    runs.push([...best, position]);
  });
  return new Set(runs.reduce<number[]>((longest, run) => (run.length > longest.length ? run : longest), []));
}

/** Which attachment became which: first by being the same, then by its links, then by its description. */
export function diffAttachments(before: Attachment[], after: Attachment[]): { items: AttachmentChange[]; unchanged: number } {
  const sameUrls = (a: Attachment, b: Attachment) => JSON.stringify(a.urls) === JSON.stringify(b.urls);
  const passes: ((a: Attachment, b: Attachment) => boolean)[] = [
    (a, b) => a.description === b.description && sameUrls(a, b),
    (a, b) => a.urls.length > 0 && sameUrls(a, b),
    (a, b) => a.urls.some((url) => b.urls.includes(url)),
    (a, b) => !!a.description && a.description === b.description,
  ];
  const cameFrom: (number | undefined)[] = after.map(() => undefined);
  const taken = new Set<number>();
  for (const same of passes) {
    after.forEach((item, i) => {
      if (cameFrom[i] !== undefined) return;
      const j = before.findIndex((old, at) => !taken.has(at) && same(old, item));
      if (j < 0) return;
      cameFrom[i] = j;
      taken.add(j);
    });
  }

  const stable = stayedPut(cameFrom.filter((j) => j !== undefined));
  const items: AttachmentChange[] = [];
  let unchanged = 0;
  after.forEach((item, i) => {
    const j = cameFrom[i];
    if (j === undefined) {
      items.push({ state: 'added', position: i + 1, after: item, urls: item.urls.map((url) => ({ text: url, state: 'added' })) });
      return;
    }
    const old = before[j]!;
    const moved = !stable.has(j);
    const edited = old.description !== item.description || !sameUrls(old, item);
    if (!moved && !edited) {
      unchanged++;
      return;
    }
    items.push({
      state: edited ? 'changed' : 'moved',
      position: i + 1,
      ...(moved && { from: j + 1 }),
      before: old,
      after: item,
      urls: diffList(old.urls, item.urls).entries,
    });
  });
  before.forEach((old, j) => {
    if (!taken.has(j)) items.push({ state: 'removed', position: j + 1, before: old, urls: old.urls.map((url) => ({ text: url, state: 'removed' })) });
  });
  return { items, unchanged };
}

/* ------------------------------------------------------------------ the fields */

interface Field {
  key: string;
  /** The stored fields it shows. */
  stored: string[];
  section: ChangeSection;
  /** A label may depend on the 公文類別: a meeting has 出席人 where a letter has 受文者. */
  label: string | ((type: string) => string);
  tag?: string | ((after: StoredDocument) => string);
  kind: 'value' | 'text' | 'time' | 'list' | 'body' | 'attachments';
  read?: (doc: StoredDocument) => string | string[];
}

const isMeeting = (type: string) => type === DocumentType.MeetingNotice.firebase || type === DocumentType.Record.firebase;
const isNotice = (type: string) => type === DocumentType.MeetingNotice.firebase;

type Extra = Partial<Pick<Field, 'kind' | 'read' | 'tag'>>;

function field(key: string, section: ChangeSection, label: Field['label'], extra: Extra = {}): Field {
  return { key, stored: [key], section, label, kind: 'value', read: (doc) => text(doc[key]), ...extra };
}
const identity = (key: string, section: ChangeSection, label: Field['label']) =>
  field(key, section, label, { read: (doc) => identityName(text(doc[key])) });
const timestamp = (key: string, section: ChangeSection, label: string) => field(key, section, label, { kind: 'time', read: (doc) => time(doc[key]) });
const list = (key: string, label: Field['label'], name: (item: string) => string = (item) => item) =>
  field(key, 'audience', label, { kind: 'list', read: (doc) => texts(doc[key]).map(name) });
// One tier of collaborators: the roles that hold it, then the addresses.
function grant(key: string, roles: string, emails: string, label: string): Field {
  const read = (doc: StoredDocument) => [...texts(doc[roles]).map(identityName), ...texts(doc[emails])];
  return { key, stored: [roles, emails], section: 'access', label, tag: '權限', kind: 'list', read };
}

const FIELDS: Field[] = [
  field('subject', 'content', (type) => (isMeeting(type) ? '會議名稱' : '主旨'), { kind: 'text' }),
  field('content', 'content', '內文', { kind: 'body' }),
  field('attachments', 'attachments', '附件', { kind: 'attachments' }),

  list('toSpecific', (type) => (isNotice(type) ? '出席人' : '受文者'), identityName),
  list('toOther', (type) => (isNotice(type) ? '其他出席人' : '其他受文者')),
  list('ccSpecific', (type) => (isNotice(type) ? '列席人' : '副本受文者'), identityName),
  list('ccOther', (type) => (isNotice(type) ? '其他列席人' : '其他副本受文者')),

  {
    key: 'documentId',
    stored: ['idPrefix', 'idNumber'],
    section: 'issue',
    label: '公文字號',
    tag: '字號',
    kind: 'value',
    read: (doc) => (doc.idPrefix || doc.idNumber ? formatDocumentId(text(doc.idPrefix), text(doc.idNumber)) : ''),
  },
  field('renamedFrom', 'issue', '原公文字號', { tag: '字號' }),
  field('type', 'issue', '公文類別', { read: (doc) => enumName(DocumentType.VALUES, text(doc.type)) }),
  field('reign', 'issue', '屆期'),
  identity('fromSpecific', 'issue', (type) => (type === DocumentType.Record.firebase ? '會議主席' : '發文者')),
  field('fromName', 'issue', (type) => (isMeeting(type) ? '會議主席姓名' : '發文者姓名')),
  identity('secretarySpecific', 'issue', '會議紀錄'),
  field('secretaryName', 'issue', '會議紀錄姓名'),
  field('prosecutionId', 'issue', '案號'),
  field('plaintiff', 'issue', '原告'),
  field('Defendant', 'issue', '被告'),

  timestamp('meetingTime', 'meeting', '會議時間'),
  field('location', 'meeting', '會議地點'),
  field('AbsentMeeting1', 'meeting', '缺席欄位一'),
  field('AbsentMeeting2', 'meeting', '缺席欄位二'),
  field('AbsentMeeting3', 'meeting', '缺席欄位三'),

  field('published', 'status', '發布狀態', {
    tag: (after) => (after.published ? '發布' : '撤回'),
    read: (doc) => (doc.published ? '已發布' : '草稿'),
  }),
  timestamp('publishedAt', 'status', '發布時間'),
  field('confidentiality', 'status', '密等', { read: (doc) => enumName(DocumentConfidentiality.VALUES, text(doc.confidentiality)) }),
  timestamp('declassifyAt', 'status', '解密時間'),
  timestamp('createdAt', 'status', '建立時間'),

  field('authorEmail', 'access', '所有者', { tag: '權限' }),
  grant('viewer', 'viewers', 'viewerEmails', '檢視者'),
  grant('editor', 'editorRoles', 'editorEmails', '編輯者'),
  grant('manager', 'managerRoles', 'managerEmails', '管理者'),
];

const NAMED = new Set([...FIELDS.flatMap((f) => f.stored), ...HISTORY_IGNORED_FIELDS]);

function compareField(f: Field, before: StoredDocument, after: StoredDocument, type: string): FieldChange | undefined {
  if (f.stored.every((key) => sameValue(before[key], after[key]))) return undefined;
  const label = typeof f.label === 'string' ? f.label : f.label(type);
  const tag = typeof f.tag === 'function' ? f.tag(after) : (f.tag ?? label);
  const change = { key: f.key, label, section: f.section, tag };

  if (f.kind === 'body') {
    const beforeHtml = text(before[f.key]);
    const afterHtml = text(after[f.key]);
    return { ...change, kind: 'body', before: htmlToLines(beforeHtml), after: htmlToLines(afterHtml), beforeHtml, afterHtml };
  }
  if (f.kind === 'attachments') {
    const { items, unchanged } = diffAttachments(attachmentsOf(before[f.key]), attachmentsOf(after[f.key]));
    // Nothing to say about a write that only dropped the stray `index` field old attachments carry.
    return items.length ? { ...change, kind: 'attachments', items, unchanged } : undefined;
  }
  if (f.kind === 'list') {
    const { entries, reordered } = diffList(f.read!(before) as string[], f.read!(after) as string[]);
    if (!reordered && entries.every((e) => e.state === 'kept')) return undefined;
    return { ...change, kind: 'list', entries, reordered };
  }
  let old = f.read!(before) as string;
  let current = f.read!(after) as string;
  // Two times in the same minute would read as no change at all.
  if (f.kind === 'time' && old === current) [old, current] = [time(before[f.key], true), time(after[f.key], true)];
  if (old === current) return undefined;
  return { ...change, kind: f.kind === 'text' ? 'text' : 'value', before: old, after: current };
}

/** Every difference between two versions, in the order the sections are read. */
export function diffDocuments(before: StoredDocument, after: StoredDocument): FieldChange[] {
  const type = text(after.type) || text(before.type);
  let changes = FIELDS.map((f) => compareField(f, before, after, type)).filter((change) => change !== undefined);
  // Where the two numbers differ, 公文字號 already says what 原公文字號 would.
  if (changes.some((c) => c.key === 'documentId')) changes = changes.filter((c) => c.key !== 'renamedFrom');
  const unnamed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !NAMED.has(key)).sort();
  for (const key of unnamed) {
    if (sameValue(before[key], after[key])) continue;
    changes.push({ key, label: key, section: 'other', tag: '其他', kind: 'value', before: text(before[key]), after: text(after[key]) });
  }
  return changes;
}

/** What a list of versions says of one: the fields that changed, by their short names. */
export function summarizeChanges(changes: FieldChange[]): string[] {
  const tags = [...new Set(changes.map((c) => c.tag))];
  // Publishing and retracting set the time too.
  return tags.includes('發布') || tags.includes('撤回') ? tags.filter((tag) => tag !== '發布時間') : tags;
}

/** What `current` would become if `version` were restored: revertDocument (functions/src/history.ts) keeps the live number, owner and grants. */
export function revertedForm(current: StoredDocument, version: StoredDocument): StoredDocument {
  const restored: StoredDocument = { ...version };
  for (const key of REVERT_KEPT_FIELDS) {
    if (key in current) restored[key] = current[key];
    else delete restored[key];
  }
  return restored;
}

/** How a version stood in what its rendering does not show: whether it was out, how secret it was, and who could do what with it. */
export function documentSettings(doc: StoredDocument): { label: string; value: string }[] {
  const grants = FIELDS.filter((f) => f.section === 'access').map((f) => ({
    label: f.label as string,
    value: ([] as string[]).concat(f.read!(doc)).join('、'),
  }));
  return [
    { label: '發布狀態', value: doc.published ? `已發布 ${time(doc.publishedAt)}`.trim() : '草稿' },
    { label: '密等', value: enumName(DocumentConfidentiality.VALUES, text(doc.confidentiality)) },
    { label: '解密時間', value: time(doc.declassifyAt) },
    ...grants,
  ].filter((row) => row.value);
}
