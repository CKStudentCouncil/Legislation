// Builders for schema.org JSON-LD structured data, injected server-side via the
// Quasar Meta plugin `script` channel (see SingleLegislationPage / SingleDocumentPage).
// Treated primarily as an AEO/GEO signal: it gives answer/generative engines explicit
// entity grounding (issuer, dates, identifiers, clause structure) for a primary-source
// legal corpus. Note: schema.org `Legislation` has no Google rich result — the value is
// machine understanding and LLM citation accuracy, not SERP enhancements.

import type { Document, Legislation } from './models.ts';
import { stripHtml } from './text-utils.ts';

export const SITE = 'https://law.cksc.tw';
const ORG_ID = `${SITE}/#organization`;
const WEBSITE_ID = `${SITE}/#website`;
const LANG = 'zh-Hant-TW';

type Json = Record<string, unknown>;

function toIso(d: Date | null | undefined): string | undefined {
  if (!d) return undefined;
  const date = d instanceof Date ? d : new Date(d);
  return isNaN(date.valueOf()) ? undefined : date.toISOString();
}

/** The site's image (1200×630): the Organization's logo, and the image of documents and meetings, which have none of their own. */
const SITE_IMAGE = `${SITE}/og-image.png`;

/** The school's postal address (臺北市中正區南海路56號): where the council sits and its meetings are held. */
const SCHOOL_ADDRESS: Json = {
  '@type': 'PostalAddress',
  streetAddress: '南海路56號',
  addressLocality: '中正區',
  addressRegion: '臺北市',
  addressCountry: 'TW',
};

/** The student council, used as publisher/author/legislationPassedBy across the site. `index.html` carries the same node on
 *  every page under the same `@id`, so the two must agree field for field (a test compares them): two different values for
 *  one `@id` merge into a node with both. */
export function organizationNode(): Json {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: '建國中學班聯會',
    alternateName: '臺北市立建國高級中學班聯會',
    url: `${SITE}/`,
    logo: SITE_IMAGE,
    address: SCHOOL_ADDRESS,
    parentOrganization: {
      '@type': 'EducationalOrganization',
      name: '臺北市立建國高級中學',
      address: SCHOOL_ADDRESS,
    },
  };
}

/** The council written out in place, for properties Google reads from the node itself (an Event's organizer). */
function organizationRef(): Json {
  return { '@type': 'Organization', '@id': ORG_ID, name: '建國中學班聯會', url: `${SITE}/` };
}

/** CollectionPage + ItemList for an SSR listing page (公文/法令 index). Gives answer
 *  engines an explicit, ordered set of the page's primary entities. */
export function itemListJsonLd(items: { name: string; url: string }[], list: { name: string; url: string }): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': list.url,
    url: list.url,
    name: list.name,
    inLanguage: LANG,
    isPartOf: { '@id': WEBSITE_ID },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items.map((it, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: it.name,
        url: it.url,
      })),
    },
  };
}

/** A name that is never blank. `subject` / `name` are free text with no validation behind them, and
 *  an unnamed record reaches us as `''` (what the converter coerces a malformed value to) or
 *  `undefined` (the converter drops empty fields, and JSON.stringify then drops the key). Search
 *  Console treats both as a missing `name` and flags the breadcrumb as a critical issue, so fall
 *  back to the record's identifier — the same label the document list already uses. */
function nameOr(name: string | null | undefined, fallback: string): string {
  return (typeof name === 'string' ? name.trim() : '') || fallback;
}

function breadcrumbNode(items: { name: string; url: string }[]): Json {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: it.url,
    })),
  };
}

/** Wrap a JSON-LD object into a Quasar useMeta `script` descriptor, escaping `<`
 *  so user-authored content can never break out of the <script> element. */
export function ldJsonScript(obj: unknown): { type: string; innerHTML: string } {
  return {
    type: 'application/ld+json',
    innerHTML: JSON.stringify(obj).replace(/</g, '\\u003c'),
  };
}

export function legislationJsonLd(l: Legislation, id: string): Json {
  const url = `${SITE}/legislation/${id}`;
  const name = nameOr(l.name, id);
  const sorted = [...l.history].sort((a, b) => new Date(a.amendedAt).valueOf() - new Date(b.amendedAt).valueOf());
  const published = toIso(sorted[0]?.amendedAt ?? l.createdAt);
  const modified = toIso(sorted[sorted.length - 1]?.amendedAt ?? l.createdAt);
  const clauses = l.content
    .filter((c) => !c.deleted && c.content)
    .map((c) => ({
      '@type': 'Legislation',
      name: [c.title, c.subtitle].filter(Boolean).join(' ').trim(),
      legislationType: c.type.translation,
      text: c.content,
      position: c.index,
    }));
  const node: Json = {
    '@type': 'Legislation',
    '@id': url,
    url,
    name,
    legislationType: l.category.type.translation, // 憲章 / 法律 / 命令
    about: { '@type': 'Thing', name: l.category.translation },
    legislationIdentifier: id,
    inLanguage: LANG,
    datePublished: published,
    dateModified: modified,
    legislationLegalForce: l.frozenBy ? 'https://schema.org/PartiallyInForce' : 'https://schema.org/InForce',
    legislationPassedBy: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
    isPartOf: { '@id': WEBSITE_ID },
  };
  if (l.preface) node.abstract = l.preface;
  if (clauses.length) node.hasPart = clauses;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationNode(),
      node,
      breadcrumbNode([
        { name: '首頁', url: `${SITE}/` },
        { name: '法令', url: `${SITE}/legislation` },
        { name, url },
      ]),
    ],
  };
}

/** The later of two dates, ignoring a missing or invalid one. */
function latest(a: Date | null | undefined, b: Date | null | undefined): Date | undefined {
  const valid = [a, b].filter((d): d is Date => d instanceof Date && !isNaN(d.valueOf()));
  return valid.length ? new Date(Math.max(...valid.map((d) => d.valueOf()))) : (a ?? undefined);
}

/** The unit that sent a document, as an Organization within the council. Its `url` is the 公文 list filtered to that sender:
 *  the one page the site has about it. */
function senderNode(doc: Document): Json {
  return {
    '@type': 'Organization',
    name: doc.fromSpecific.translation,
    url: `${SITE}/document?fromSpecific=${encodeURIComponent(doc.fromSpecific.firebase)}`,
    parentOrganization: { '@id': ORG_ID },
  };
}

export function documentJsonLd(doc: Document, id: string): Json {
  const url = `${SITE}/document/${id}`;
  const subject = nameOr(doc.subject, id);
  const fb = doc.type.firebase;
  const isReport = fb.startsWith('Court') || fb.startsWith('JudicialCommittee');
  const published = toIso(doc.publishedAt ?? doc.createdAt);
  const node: Json = {
    '@type': isReport ? 'Report' : 'Article',
    '@id': url,
    url,
    headline: subject,
    name: subject,
    identifier: doc.getFullId(),
    inLanguage: LANG,
    datePublished: published,
    dateModified: toIso(latest(doc.publishedAt ?? doc.createdAt, doc.lastEditedAt)),
    articleBody: stripHtml(doc.content),
    genre: doc.type.translation,
    image: [SITE_IMAGE],
    author: senderNode(doc),
    publisher: { '@id': ORG_ID },
    isPartOf: { '@id': WEBSITE_ID },
  };
  const graph: Json[] = [
    organizationNode(),
    node,
    breadcrumbNode([
      { name: '首頁', url: `${SITE}/` },
      { name: '公文', url: `${SITE}/document` },
      { name: subject, url },
    ]),
  ];
  if (fb === 'MeetingNotice' && doc.meetingTime) graph.push(meetingEventNode(doc, url, subject));
  return { '@context': 'https://schema.org', '@graph': graph };
}

/** How long a meeting is taken to last. Notices record only a start time; the calendar invite that
 *  `publishDocument` (functions/src/documents.ts) mails out ends the meeting one hour later, so the
 *  structured data says the same. */
const MEETING_DURATION_MS = 60 * 60 * 1000;
/** Longest `description` the Event carries; the whole notice is already the Article's `articleBody`. */
const EVENT_DESCRIPTION_MAX = 300;

/** The Event for a meeting notice, with every property Google's Event documentation requires (location with its address,
 *  name, startDate) and recommends (description, endDate, eventStatus, image, location.name, offers with availability, price,
 *  priceCurrency, url and validFrom, organizer with name and url, performer). `previousStartDate` is left out: it is only for
 *  a rescheduled event, and notices record no earlier date. */
function meetingEventNode(doc: Document, url: string, subject: string): Json {
  const start = doc.meetingTime instanceof Date ? doc.meetingTime : new Date(doc.meetingTime as unknown as string);
  const text = stripHtml(doc.content ?? '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const description = text.length > EVENT_DESCRIPTION_MAX ? `${text.slice(0, EVENT_DESCRIPTION_MAX - 1)}…` : text || subject;
  const node: Json = {
    '@type': 'Event',
    url,
    name: subject,
    description,
    startDate: toIso(start),
    endDate: toIso(new Date(start.valueOf() + MEETING_DURATION_MS)),
    // Notices carry no cancelled/postponed state; a meeting that does not happen is not published.
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    image: [SITE_IMAGE],
    // Council meetings charge nothing and need no ticket, so the one offer is free and always open (Google takes InStock,
    // SoldOut or PreOrder; Search Console flags an offer without one).
    offers: {
      '@type': 'Offer',
      price: 0,
      priceCurrency: 'TWD',
      availability: 'https://schema.org/InStock',
      url,
      ...(toIso(doc.publishedAt ?? doc.createdAt) ? { validFrom: toIso(doc.publishedAt ?? doc.createdAt) } : {}),
    },
    // The meeting is held by the unit that sent the notice, chaired by the person named on it.
    performer: doc.fromName
      ? { '@type': 'Person', name: doc.fromName, jobTitle: doc.fromSpecific.signatureTitle ?? doc.fromSpecific.translation }
      : { '@type': 'Organization', name: doc.fromSpecific.translation, parentOrganization: { '@id': ORG_ID } },
    organizer: organizationRef(),
    // The notice gives only a room, or nothing. The council meets at the school, so the address is the school's, and a notice
    // with no room is placed at the school itself: Google treats an Event without a location as invalid.
    location: {
      '@type': 'Place',
      name: doc.location?.trim() || '臺北市立建國高級中學',
      address: SCHOOL_ADDRESS,
    },
  };
  return node;
}
