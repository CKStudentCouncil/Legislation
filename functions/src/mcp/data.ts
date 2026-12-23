/**
 * What the MCP tools know about laws and 公文, read through ./firestore (as a signed-out visitor) and reshaped into plain records.
 *
 * Every field is copied in by name. A public document as Firestore hands it to anyone also carries authorEmail, read, viewerEmails,
 * editorEmails, managerEmails and lastEditedBy, which the site never shows, so nothing here spreads a stored record into an output.
 *
 * Stored values are whatever their authors wrote (firestore.rules do not constrain a record's shape), so each one is checked rather than
 * assumed, the way src/ts/model-converters.ts does: one malformed record must not fail a search over all of them.
 */
import {
  ContentType,
  DocumentGeneralIdentity,
  DocumentSpecificIdentity,
  DocumentType,
  LegislationCategory,
  LegislationType,
  type Attachment,
  type ResolutionUrl,
} from '../../../src/ts/models';
import { PUBLIC_CONTENT_STAMP, hasOwn, isLawsuitKey } from '../../../src/ts/shared-utils';
import { resolveChain } from '../lawsuit-chain';
import { getDocument, queryRows, toDocument, type Fields, type RestDocument, type StoredDocument } from './firestore';
import { normalize, stripHtml } from './text';

export const SITE = 'https://law.cksc.tw';

// A search answers from the collection it read; get_* tools always read live. How a snapshot is kept current is described at Snapshot below.
// How long a snapshot answers before the content stamp is looked at again.
const SNAPSHOT_CHECK_MS = 5 * 60_000;
// The longest a snapshot is kept whatever the stamp says.
const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60_000;
// A snapshot loaded sooner than this after its stamp is not trusted to be complete (see Snapshot).
const SNAPSHOT_SETTLE_MS = 60_000;

/* ---------- reading stored values ---------- */

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const date = (value: unknown): Date | null => (value instanceof Date && !Number.isNaN(value.valueOf()) ? value : null);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Fields => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {});

function lookup<T>(values: Record<string, T>, key: unknown): T | undefined {
  return typeof key === 'string' && hasOwn(values, key) ? values[key] : undefined;
}

function attachments(value: unknown): Attachment[] {
  return list(value)
    .map(record)
    .map((a) => ({ description: str(a.description), urls: list(a.urls).map(str).filter(Boolean) }))
    .filter((a) => a.urls.length > 0);
}

function resolutionUrls(value: unknown): ResolutionUrl[] {
  return list(value)
    .map(record)
    .map((r) => ({ title: str(r.title), url: str(r.url) }))
    .filter((r) => r.url);
}

/** A path segment of a site URL: kept readable (the site's own links are raw Chinese), with only what would break a URL escaped. */
function segment(id: string): string {
  return id.replace(/[%?#\s]/g, encodeURIComponent);
}

export const legislationUrl = (id: string, index?: number) => `${SITE}/legislation/${segment(id)}${index === undefined ? '' : `?c=${index}`}`;
export const documentUrl = (id: string) => `${SITE}/document/${segment(id)}`;
export const lawsuitUrl = (key: string) => `${SITE}/document/judicial/lawsuit/${segment(key)}`;

/* ---------- laws ---------- */

export interface Article {
  index: number;
  type?: ContentType;
  title: string;
  subtitle: string;
  content: string;
  deleted: boolean;
  frozenBy: string;
  resolutionUrls: ResolutionUrl[];
}

export interface Amendment {
  brief: string;
  amendedAt: Date | null;
  link: string;
  versionId: string;
  totalAmendment: boolean;
}

export interface Law {
  id: string;
  name: string;
  category?: LegislationCategory;
  createdAt: Date | null;
  preface: string;
  frozenBy: string;
  content: Article[];
  history: Amendment[];
  addendum: { content: string[]; createdAt: Date | null }[];
  attachments: Attachment[];
  resolutionUrls: ResolutionUrl[];
}

export function parseArticles(value: unknown): Article[] {
  return list(value)
    .map(record)
    .map((c, position) => ({
      index: typeof c.index === 'number' ? c.index : position,
      type: lookup(ContentType.VALUES as Record<string, ContentType>, c.type),
      title: str(c.title),
      subtitle: str(c.subtitle),
      content: str(c.content),
      deleted: c.deleted === true,
      frozenBy: str(c.frozenBy),
      resolutionUrls: resolutionUrls(c.resolutionUrls),
    }))
    .sort((a, b) => a.index - b.index);
}

function parseLaw({ id, fields }: StoredDocument): Law {
  return {
    id,
    name: str(fields.name) || id,
    category: lookup(LegislationCategory.VALUES as Record<string, LegislationCategory>, fields.category),
    createdAt: date(fields.createdAt),
    preface: str(fields.preface),
    frozenBy: str(fields.frozenBy),
    content: parseArticles(fields.content),
    history: list(fields.history)
      .map(record)
      .map((h) => ({
        brief: str(h.brief),
        amendedAt: date(h.amendedAt),
        link: str(h.link),
        versionId: str(h.contentId),
        totalAmendment: h.totalAmendment === true,
      }))
      .sort((a, b) => (a.amendedAt?.valueOf() ?? 0) - (b.amendedAt?.valueOf() ?? 0)),
    addendum: list(fields.addendum)
      .map(record)
      .map((a) => ({ content: list(a.content).map(str).filter(Boolean), createdAt: date(a.createdAt) }))
      .filter((a) => a.content.length > 0),
    attachments: attachments(fields.attachments),
    resolutionUrls: resolutionUrls(fields.resolutionUrls),
  };
}

// Headings by rank: a heading runs until the next one of the same rank or above.
const HEADING_RANK = new Map<ContentType, number>([
  [ContentType.Volume, 0],
  [ContentType.Chapter, 1],
  [ContentType.Section, 2],
  [ContentType.Subsection, 3],
]);

/** The rank of a heading (編 0, 章 1, 節 2, 款 3), or undefined for an article. An unregistered type reads as an article, text and all. */
export const headingRank = (article: Article): number | undefined => (article.type ? HEADING_RANK.get(article.type) : undefined);
export const lawType = (law: Law): LegislationType => law.category?.type ?? LegislationType.Law;

const CATEGORY_ORDER = Object.keys(LegislationCategory.VALUES);

/** The site's order: by category as the enum lists them, then by ID. */
export function compareLaws(a: Law, b: Law): number {
  const ca = a.category ? CATEGORY_ORDER.indexOf(a.category.firebase) : CATEGORY_ORDER.length;
  const cb = b.category ? CATEGORY_ORDER.indexOf(b.category.firebase) : CATEGORY_ORDER.length;
  return ca - cb || a.id.localeCompare(b.id);
}

export async function readLaw(id: string): Promise<Law | null> {
  const doc = await getDocument(['legislation', id]);
  return doc ? parseLaw(doc) : null;
}

/** The articles a law had when the amendment with `versionId` was recorded, or null when no such snapshot exists. */
export async function readLawVersion(id: string, versionId: string): Promise<Article[] | null> {
  const doc = await getDocument(['legislation', id, 'historyContent', versionId]);
  return doc ? parseArticles(doc.fields.content) : null;
}

/* ---------- 公文 ---------- */

export interface PublicDocument {
  // The Firestore key, which is the 字號 a link names. idPrefix/idNumber can disagree with it on a document stranded by an old ID edit.
  id: string;
  type?: DocumentType;
  subject: string;
  reign: string;
  from?: DocumentSpecificIdentity;
  fromName: string;
  secretary?: DocumentSpecificIdentity;
  secretaryName: string;
  to: DocumentSpecificIdentity[];
  toOther: string[];
  cc: DocumentSpecificIdentity[];
  ccOther: string[];
  location: string;
  meetingTime: Date | null;
  publishedAt: Date | null;
  createdAt: Date | null;
  attachments: Attachment[];
  prosecutionId: string;
  lawsuitRoot: string;
  html: string;
}

const identities = (value: unknown) =>
  list(value)
    .map((key) => lookup(DocumentSpecificIdentity.VALUES, key))
    .filter((identity): identity is DocumentSpecificIdentity => !!identity);

/**
 * The document as the public site shows it, or null when the site would not list it. firestore.rules already keep confidential and
 * undeclassified documents from this server; this also drops the legacy author-less drafts the rules let anyone read, so the tools serve
 * the same set the public list and the sitemap do: published and Public.
 */
function parsePublicDocument({ id, fields }: StoredDocument): PublicDocument | null {
  if (fields.published !== true || fields.confidentiality !== 'Public') return null;
  return {
    id,
    type: lookup(DocumentType.VALUES, fields.type),
    subject: str(fields.subject),
    reign: str(fields.reign),
    from: lookup(DocumentSpecificIdentity.VALUES, fields.fromSpecific),
    fromName: str(fields.fromName),
    secretary: lookup(DocumentSpecificIdentity.VALUES, fields.secretarySpecific),
    secretaryName: str(fields.secretaryName),
    to: identities(fields.toSpecific),
    toOther: list(fields.toOther).map(str).filter(Boolean),
    cc: identities(fields.ccSpecific),
    ccOther: list(fields.ccOther).map(str).filter(Boolean),
    location: str(fields.location),
    meetingTime: date(fields.meetingTime),
    publishedAt: date(fields.publishedAt),
    createdAt: date(fields.createdAt),
    attachments: attachments(fields.attachments),
    prosecutionId: str(fields.prosecutionId),
    lawsuitRoot: str(fields.lawsuitRoot),
    html: str(fields.content),
  };
}

export const isJudicial = (doc: PublicDocument) =>
  !!doc.type && (doc.type.firebase.startsWith('Court') || doc.type.firebase.startsWith('JudicialCommittee'));

/** When the document came out: its publish time, or its creation for the few published documents that have none. */
export const issuedAt = (doc: PublicDocument): Date | null => doc.publishedAt ?? doc.createdAt;

export async function readPublicDocument(id: string): Promise<PublicDocument | null> {
  const doc = await getDocument(['documents', id]);
  return doc ? parsePublicDocument(doc) : null;
}

// The only filters under which the rules let a signed-out reader list `documents` (canReadDocument: isPublished() && isPublic()).
const PUBLIC_FILTERS = [
  { field: 'published', value: true },
  { field: 'confidentiality', value: 'Public' },
];

/* ---------- snapshots for search ---------- */

export interface IndexedDocument {
  doc: PublicDocument;
  text: string; // the body's words (stripHtml), for snippets
  haystack: string; // normalized 字號, subject, sender and body, for matching
}

/**
 * When the public content last changed (ms): 0 if it never has since updateIdCache began to record it, null when that cannot be told. The
 * stamp document is read like everything else here, as a signed-out visitor, so one read answers "has anything changed" for the 1,400 a reload
 * costs. A missing document means nothing has changed since the trigger that writes it went live (a trigger that has not is covered by
 * SNAPSHOT_MAX_AGE_MS); an unreadable one means reload, exactly as before the stamp existed.
 */
export async function readContentStamp(): Promise<number | null> {
  const stamp = await getDocument(PUBLIC_CONTENT_STAMP.path.split('/'));
  if (!stamp) return 0;
  const at = stamp.fields[PUBLIC_CONTENT_STAMP.field];
  return date(at)?.valueOf() ?? null;
}

/** What one instance read, for the others: the rows, when they were read from Firestore and the content stamp they were read under. */
export interface SharedCopy<R> {
  stamp: number;
  loadedAt: number;
  rows: R;
}

/** Where a snapshot's copy is kept between instances (./snapshot-store on the deployed server). */
export interface Shared<R> {
  read(): Promise<SharedCopy<R> | null>;
  write(copy: SharedCopy<R>): Promise<void>;
}

/**
 * A collection read once and kept. Every SNAPSHOT_CHECK_MS the next search looks at the content stamp (one read) and keeps the snapshot while
 * the stamp has not moved, instead of reading the whole collection again. It reloads when the stamp moved, when it cannot be read, and
 * at the latest every SNAPSHOT_MAX_AGE_MS, the net under whatever the stamp does not model.
 *
 * The stamp is read BEFORE a load starts and is the one the snapshot is filed under: a change that lands mid-load moves it past that, so the
 * next check reloads. And a snapshot loaded within SNAPSHOT_SETTLE_MS of its stamp is reloaded once more even if the stamp stays put, because
 * the writes a change sets going after it (threadLawsuit re-filing a thread's lawsuitRoot moves no stamp) may land after that load.
 *
 * Instances come and go far more often than the content changes, so what one read is offered to the next through `shared`: an instance takes
 * that copy, instead of reading the collection, when it is filed under the current stamp and passes the same two tests (settled, not too
 * old, both measured from when the rows left Firestore). `build` makes the value from the rows, whichever way they came.
 */
export class Snapshot<R, T = R> {
  private value?: T;
  private loadedAt = 0;
  private checkedAt = 0;
  private stamp: number | null = null; // the stamp this was loaded under; null for none, or one that could not be read
  private pending?: Promise<T>;

  constructor(
    private readonly load: () => Promise<R>,
    private readonly readStamp: () => Promise<number | null> = readContentStamp,
    private readonly now: () => number = Date.now,
    private readonly options: { build?: (rows: R) => T; shared?: Shared<R> } = {},
  ) {}

  get(): Promise<T> {
    if (this.value !== undefined && this.now() - this.checkedAt < SNAPSHOT_CHECK_MS) return Promise.resolve(this.value);
    // Concurrent requests share one check or load; a failed one is not cached, so the next request tries again.
    this.pending ??= this.refresh().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async refresh(): Promise<T> {
    const stamp = await this.readStamp().catch(() => null);
    if (this.value !== undefined && stamp !== null && stamp === this.stamp && this.current(this.loadedAt, stamp)) {
      this.checkedAt = this.now();
      return this.value;
    }
    // An unreadable stamp vouches for no copy: read the collection, and offer that to nobody.
    const copy = stamp === null ? null : await this.options.shared?.read().catch(() => null);
    if (copy && copy.stamp === stamp && this.current(copy.loadedAt, stamp)) return this.keep(copy.rows, stamp, copy.loadedAt);
    const rows = await this.load();
    const loadedAt = this.now();
    const value = this.keep(rows, stamp, loadedAt);
    // Only a copy another instance could use is worth writing. Awaited, since the instance may be frozen once it has answered.
    if (stamp !== null && this.current(loadedAt, stamp)) await this.options.shared?.write({ stamp, loadedAt, rows }).catch(() => undefined);
    return value;
  }

  /** Whether rows read at `loadedAt` may still answer under `stamp`. */
  private current(loadedAt: number, stamp: number): boolean {
    return loadedAt - stamp >= SNAPSHOT_SETTLE_MS && this.now() - loadedAt < SNAPSHOT_MAX_AGE_MS;
  }

  private keep(rows: R, stamp: number | null, loadedAt: number): T {
    const value = this.options.build ? this.options.build(rows) : (rows as unknown as T);
    this.value = value;
    this.loadedAt = loadedAt;
    this.checkedAt = this.now();
    this.stamp = stamp;
    return value;
  }
}

let keeper: ((name: string) => Shared<RestDocument[]>) | undefined;

/** Keeps the search snapshots between instances. Only the deployed server does (./index): tests and a local run read for themselves. */
export function shareSnapshots(make: typeof keeper): void {
  keeper = make;
}

const shared = (name: string): Shared<RestDocument[]> => ({
  read: async () => (await keeper?.(name).read()) ?? null,
  write: async (copy) => {
    await keeper?.(name).write(copy);
  },
});

/** Every law, in the site's order. Fifty-odd records, about 1.7 MB. */
export const allLaws = new Snapshot(() => queryRows('legislation', []), undefined, undefined, {
  build: (rows) => rows.map(toDocument).map(parseLaw).sort(compareLaws),
  shared: shared('legislation'),
});

function indexDocuments(rows: RestDocument[]): IndexedDocument[] {
  const docs = rows
    .map(toDocument)
    .map(parsePublicDocument)
    .filter((d): d is PublicDocument => !!d);
  return docs.map((doc) => {
    const text = stripHtml(doc.html);
    return {
      doc,
      text,
      haystack: normalize([doc.id, doc.subject, doc.from?.translation ?? '', doc.fromName, ...doc.toOther, ...doc.ccOther, text].join('\n')),
    };
  });
}

/** Every public 公文 with its search text. About 1,350 records, 4 MB, read in five pages. */
export const allDocuments = new Snapshot(() => queryRows('documents', PUBLIC_FILTERS), undefined, undefined, {
  build: indexDocuments,
  shared: shared('documents'),
});

/* ---------- lawsuits ---------- */

/** Where following prosecutionId from `key` ends, through `byId`: the walk functions/src/lawsuits.ts makes over the live collection, over the public documents. */
export function walk(byId: Map<string, PublicDocument>, key: string): Promise<string> {
  return resolveChain(async (id) => byId.get(id) ?? null, key);
}

/**
 * The public documents of the lawsuit `key` belongs to (a case number, a 啟字's or 上字's ID, or any document of the thread), and the key
 * the thread is filed under.
 *
 * A document's lawsuitRoot (written by threadLawsuit) is used when it has one; otherwise its prosecutionId chain is followed here, through
 * the documents a visitor can read. The fallback is not a nicety: when this was written no document in production carried lawsuitRoot
 * yet, so the field alone found no thread at all.
 */
export async function findLawsuit(key: string): Promise<{ root: string; docs: PublicDocument[] }> {
  const docs = (await allDocuments.get()).map((entry) => entry.doc);
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const rootOf = async (doc: PublicDocument) => (isLawsuitKey(doc.lawsuitRoot) ? doc.lawsuitRoot : await walk(byId, doc.id));
  const named = byId.get(key);
  const root = named ? await rootOf(named) : await walk(byId, key);
  const roots = await Promise.all(docs.map(rootOf));
  return { root, docs: docs.filter((_doc, i) => roots[i] === root) };
}

/* ---------- enumerations, by key or by name ---------- */

interface Named {
  firebase: string;
  translation: string;
}

/** A refusal the caller can act on (a bad argument, nothing found): sent back as the tool's error text, not reported. */
export class ToolError extends Error {}

/**
 * The members of `values` that `input` names, compared after normalize(): the one whose key (Order) or Chinese name (命令) it is, else
 * every one that has it as an alias from `aliases` (a type's 字, a category's ID prefix), which may be several: types share a 字 (文, 通).
 */
function matchEnum<T extends Named>(values: Record<string, T>, input: string, aliases?: (member: T) => string[]): T[] {
  const wanted = normalize(input);
  const members = Object.values(values);
  const exact = members.find((m) => normalize(m.firebase) === wanted || normalize(m.translation) === wanted);
  if (exact) return [exact];
  return members.filter((m) => (aliases?.(m) ?? []).some((alias) => alias && normalize(alias) === wanted));
}

/** The one member `input` names, or null when it names none or several. */
export function findEnum<T extends Named>(values: Record<string, T>, input: string, aliases?: (member: T) => string[]): T | null {
  const found = matchEnum(values, input, aliases);
  return found.length === 1 ? found[0] : null;
}

/** Like findEnum, but throws a message that says what to write instead, so the AI can correct itself. */
export function resolveEnum<T extends Named>(values: Record<string, T>, input: string, what: string, aliases?: (member: T) => string[]): T {
  const found = matchEnum(values, input, aliases);
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    throw new ToolError(`「${input}」可以指 ${found.map((m) => `${m.firebase}（${m.translation}）`).join('、')}，請寫明是哪一個。`);
  }
  const accepted = Object.values(values)
    .map((m) => `${m.firebase}（${m.translation}）`)
    .join('、');
  throw new ToolError(`找不到${what}「${input}」。可用的值：${accepted}`);
}

export const resolveCategory = (input: string) =>
  resolveEnum(LegislationCategory.VALUES as Record<string, LegislationCategory>, input, '法令類別', (c) => [c.idPrefix]);

export const resolveDocumentType = (input: string) =>
  resolveEnum(DocumentType.VALUES, input, '公文類型', (t) => [
    t.prefix,
    `${t.prefix}字`,
    t.translation.replace(/^評議委員會/, ''),
    t.translation.replace('記錄', '紀錄'),
  ]);

/**
 * The offices `input` names, as DocumentSpecificIdentity keys. A department (行政部門, 班代大會, 評議委員會) names everyone in it, so 行政部門
 * finds what its 股 sent too; any other name is the one office.
 */
export function resolveOffices(input: string): Set<string> {
  const department = findEnum(DocumentGeneralIdentity.VALUES, input);
  if (department) {
    return new Set(
      Object.values(DocumentSpecificIdentity.VALUES)
        // 其他 is filed under 班代大會 in models.ts only because it needs some department; it is nobody's office.
        .filter((office) => office.generic === department && office !== DocumentSpecificIdentity.Other)
        .map((office) => office.firebase),
    );
  }
  return new Set([resolveEnum(DocumentSpecificIdentity.VALUES, input, '機關或職位').firebase]);
}
