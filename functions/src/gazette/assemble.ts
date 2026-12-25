// Collects one month's issue from the live data: the laws whose history gained a line that month, and the public 公文 published in it.
import { convert } from 'html-to-text';
import { isPublicDocument } from '../access';
import { db } from '../firebase';
import { DocumentSpecificIdentity } from '../../../src/ts/models';
import { lawAction, periodRange } from '../../../src/ts/gazette';
import type { GazetteDocumentEntry, GazetteIssue, GazetteLawEntry } from '../../../src/ts/gazette';

const EXCERPT_LENGTH = 140;

/** A stored time as milliseconds: a Timestamp from Firestore, a Date in tests; null for anything else. */
export function toMillis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  const timestamp = value as { toMillis?: () => number } | null | undefined;
  return typeof timestamp?.toMillis === 'function' ? timestamp.toMillis() : null;
}

export function excerptOf(html: unknown): string {
  if (typeof html !== 'string' || html === '') return '';
  const text = convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'skip' },
      // html-to-text shouts headings in capitals by default.
      ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((selector) => ({ selector, options: { uppercase: false } })),
    ],
  })
    .replace(/\s+/g, ' ')
    .trim();
  const characters = Array.from(text); // by code point, so that a rare character is never cut in half
  return characters.length > EXCERPT_LENGTH ? `${characters.slice(0, EXCERPT_LENGTH).join('')}…` : text;
}

/** A published public 公文 as an issue lists it. Fields are copied by name: a stored document also holds e-mail addresses. */
export function documentEntry(id: string, data: Record<string, unknown>): GazetteDocumentEntry {
  const from = DocumentSpecificIdentity.VALUES[data.fromSpecific as string]?.translation ?? '';
  const entry: GazetteDocumentEntry = {
    id,
    type: String(data.type),
    subject: String(data.subject ?? ''),
    from,
    excerpt: excerptOf(data.content),
    date: toMillis(data.publishedAt)!,
  };
  if (typeof data.fromName === 'string' && data.fromName !== '') entry.fromName = data.fromName;
  return entry;
}

/** The lines a law's history gained between `start` and `end`. */
export function lawEntries(lawId: string, data: Record<string, unknown>, start: number, end: number): GazetteLawEntry[] {
  const history = (Array.isArray(data.history) ? data.history : []) as Record<string, unknown>[];
  const times = history.map((h) => toMillis(h.amendedAt)).filter((t): t is number => t !== null);
  const first = Math.min(...times);
  return history.flatMap((line) => {
    const date = toMillis(line.amendedAt);
    if (date === null || date < start || date >= end) return [];
    const brief = String(line.brief ?? '');
    const entry: GazetteLawEntry = {
      lawId,
      name: String(data.name ?? ''),
      category: String(data.category ?? ''),
      action: lawAction({ brief, totalAmendment: line.totalAmendment === true }, date === first),
      brief,
      date,
    };
    // It becomes an href on the page and in the mail: web addresses only.
    if (typeof line.link === 'string' && /^https?:\/\//i.test(line.link)) entry.link = line.link;
    return [entry];
  });
}

export function byDate<T extends { date: number }>(a: T, b: T) {
  return a.date - b.date;
}

export async function assembleIssue(period: string, now: number = Date.now()): Promise<GazetteIssue> {
  const { start, end } = periodRange(period);
  const [published, laws] = await Promise.all([
    db.collection('documents').where('publishedAt', '>=', new Date(start)).where('publishedAt', '<', new Date(end)).get(),
    db.collection('legislation').get(),
  ]);
  return {
    period,
    assembledAt: now,
    laws: laws.docs.flatMap((law) => lawEntries(law.id, law.data(), start, end)).sort(byDate),
    documents: published.docs
      .filter((d) => isPublicDocument(d.data()))
      .map((d) => documentEntry(d.id, d.data()))
      .sort(byDate),
  };
}
