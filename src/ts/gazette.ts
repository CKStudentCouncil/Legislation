// The monthly gazette (公報): what an issue holds, how it is numbered and how its entries are ranked into sections.
//
// SSR-safe and shared with Cloud Functions (functions/src/gazette), like shared-utils.ts: pure functions and types only, and the import below carries
// no `.ts` extension because functions/tsconfig.json does not allow one.

export const GAZETTE_NAME = '臺北市立建國高級中學班聯會公報';
export const GAZETTE_SHORT_NAME = '班聯會公報';

/** The first month the archive holds. Earlier months are built by hand from the manage page. */
export const GAZETTE_ARCHIVE_START = '2026-11';
/** The first month whose issue is mailed to subscribers. Issues before it are web-only, however they were built. */
export const GAZETTE_EMAIL_START = '2026-12';

export type GazetteLawAction = '制定' | '修正' | '全文修正' | '廢止';

export interface GazetteLawEntry {
  lawId: string;
  name: string;
  /** A LegislationCategory key. */
  category: string;
  action: GazetteLawAction;
  /** The history line as the law records it. */
  brief: string;
  date: number;
  /** The 公文 that promulgated the change, when the history names one. */
  link?: string;
}

export interface GazetteDocumentEntry {
  id: string;
  /** A DocumentType key. */
  type: string;
  subject: string;
  /** The issuer's title, already translated (主席, 議長 …). */
  from: string;
  fromName?: string;
  /** The first lines of the body, as plain text. */
  excerpt: string;
  date: number;
}

/** One month's issue, as stored in `gazettes/{period}`. It holds public information only. */
export interface GazetteIssue {
  /** `YYYY-MM`, the month the issue records. Also the document's key. */
  period: string;
  /** When the entries were collected. A document withdrawn or corrected after this is followed (functions/src/gazette/sync.ts). */
  assembledAt: number;
  laws: GazetteLawEntry[];
  documents: GazetteDocumentEntry[];
}

/* ------------------------------------------------------------------ periods (calendar months in Taiwan, which is UTC+8 all year) */

const TAIPEI_OFFSET = 8 * 60 * 60 * 1000;
const pad = (n: number) => n.toString().padStart(2, '0');

export function isPeriod(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function periodOf(time: number | Date): string {
  const taipei = new Date(new Date(time).getTime() + TAIPEI_OFFSET);
  return `${taipei.getUTCFullYear()}-${pad(taipei.getUTCMonth() + 1)}`;
}

export function periodParts(period: string) {
  return { year: Number(period.slice(0, 4)), month: Number(period.slice(5, 7)) };
}

export function shiftPeriod(period: string, months: number): string {
  const { year, month } = periodParts(period);
  const at = new Date(Date.UTC(year, month - 1 + months, 1));
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}`;
}

/** The first instant of the month, and the first instant after it. */
export function periodRange(period: string): { start: number; end: number } {
  const { year, month } = periodParts(period);
  return { start: Date.UTC(year, month - 1, 1) - TAIPEI_OFFSET, end: Date.UTC(year, month, 1) - TAIPEI_OFFSET };
}

/* ------------------------------------------------------------------ how an issue is named */

/** The 屆 a month belongs to. A school year starts in August. */
export function issueReign(period: string): number {
  const { year, month } = periodParts(period);
  return month >= 8 ? year - 1945 : year - 1946;
}

/** August is the first issue of a 屆 and July the twelfth, so that a month's number never depends on which other months have been built. */
export function issueOrdinal(period: string): number {
  return ((periodParts(period).month + 4) % 12) + 1;
}

export function issueLabel(period: string): string {
  return `第 ${issueReign(period)} 屆第 ${issueOrdinal(period)} 號`;
}

export function chineseMonth(period: string): string {
  return ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][periodParts(period).month - 1] + '月';
}

/** `中華民國 115 年 11 月` */
export function rocMonth(period: string): string {
  const { year, month } = periodParts(period);
  return `中華民國 ${year - 1911} 年 ${month} 月`;
}

/** The day an issue is dated: the first of the month after the one it records. */
export function issueDate(period: string): string {
  const { year, month } = periodParts(shiftPeriod(period, 1));
  return `中華民國 ${year - 1911} 年 ${month} 月 1 日`;
}

/** `11/12`, the day of an entry inside its issue. */
export function entryDay(time: number): string {
  const taipei = new Date(time + TAIPEI_OFFSET);
  return `${taipei.getUTCMonth() + 1}/${taipei.getUTCDate()}`;
}

/* ------------------------------------------------------------------ what a law's history line says happened */

export function lawAction(entry: { brief: string; totalAmendment?: boolean }, isFirst: boolean): GazetteLawAction {
  const { brief } = entry;
  if (brief.includes('廢止')) return '廢止';
  if (entry.totalAmendment || /全文修正|修正全文/.test(brief)) return '全文修正';
  if (!brief.includes('修正') && (isFirst || /制定|訂定/.test(brief))) return '制定';
  return '修正';
}

/* ------------------------------------------------------------------ sections */

export type GazetteSectionKey = 'laws' | 'announcements' | 'orders' | 'messages' | 'judicial' | 'others';

// In the order an issue ranks them. 'others' is the index at the back: routine and procedural papers, one line each.
const SECTIONS: { key: GazetteSectionKey; title: string; types: string[] }[] = [
  { key: 'laws', title: '法規', types: [] },
  { key: 'announcements', title: '公告', types: ['Announcement'] },
  { key: 'orders', title: '命令', types: ['Order'] },
  { key: 'messages', title: '咨', types: ['Message'] },
  {
    key: 'judicial',
    title: '評議委員會文書',
    types: ['JudicialCommitteeDecision', 'JudicialCommitteeExplanation', 'CourtVerdict', 'CourtIndictment'],
  },
  { key: 'others', title: '其他公文', types: [] },
];

const ORDINALS = ['壹、', '貳、', '參、', '肆、', '伍、', '陸、'];

export interface GazetteSection {
  key: GazetteSectionKey;
  title: string;
  /** 壹、貳、…: numbered over the sections the issue has, so none is skipped. */
  ordinal: string;
  laws: GazetteLawEntry[];
  documents: GazetteDocumentEntry[];
}

function sectionOfType(type: string): GazetteSectionKey {
  return SECTIONS.find((s) => s.types.includes(type))?.key ?? 'others';
}

/** The issue's sections that have something in them, ranked and numbered. */
export function issueSections(issue: Pick<GazetteIssue, 'laws' | 'documents'>): GazetteSection[] {
  return SECTIONS.map(({ key, title }) => ({
    key,
    title,
    laws: key === 'laws' ? issue.laws : [],
    documents: issue.documents.filter((d) => sectionOfType(d.type) === key),
  }))
    .filter((s) => s.laws.length + s.documents.length > 0)
    .map((s, i) => ({ ...s, ordinal: ORDINALS[i]! }));
}

/** `法規 3、公告 8、其他公文 12`, the line that says what an issue holds. */
export function issueSummary(issue: Pick<GazetteIssue, 'laws' | 'documents'>): string {
  return issueSections(issue)
    .map((s) => `${s.title} ${s.laws.length + s.documents.length}`)
    .join('、');
}
