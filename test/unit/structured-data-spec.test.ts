// Guards the structured data against the specs it is read by, so that a field Google asks for cannot go missing unnoticed and a
// property that schema.org does not define cannot slip in. Every document type, a law and a listing are built and checked:
//  - Google's required and recommended properties for the rich results the site can show (Event, Article, BreadcrumbList),
//    see https://developers.google.com/search/docs/appearance/structured-data/event (and /article, /breadcrumb);
//  - that each property is one schema.org defines for its type (SCHEMA_ORG_PROPERTIES below, checked against the schema.org
//    vocabulary when added; a new property must be checked and added there too);
//  - that enumeration values are full schema.org URLs;
//  - that the Organization in index.html, on every page under the same @id, is the one the pages build.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DocumentType } from 'src/ts/models.ts';
import { makeClause as clause, makeDocument as doc, makeLegislation as law } from './helpers/fixtures.ts';
import { documentJsonLd, itemListJsonLd, legislationJsonLd, organizationNode, SITE } from 'src/ts/structured-data.ts';

type Node = Record<string, any>;

/** The schema.org properties each type may carry (its own and its supertypes'), limited to those the site uses. */
const SCHEMA_ORG_PROPERTIES: Record<string, string[]> = {
  Organization: ['name', 'alternateName', 'url', 'logo', 'address', 'parentOrganization'],
  EducationalOrganization: ['name', 'address'],
  PostalAddress: ['streetAddress', 'addressLocality', 'addressRegion', 'addressCountry'],
  Article: [
    'url',
    'headline',
    'name',
    'identifier',
    'inLanguage',
    'datePublished',
    'dateModified',
    'articleBody',
    'genre',
    'image',
    'author',
    'publisher',
    'isPartOf',
  ],
  Legislation: [
    'url',
    'name',
    'legislationType',
    'about',
    'legislationIdentifier',
    'inLanguage',
    'datePublished',
    'dateModified',
    'legislationLegalForce',
    'legislationPassedBy',
    'publisher',
    'isPartOf',
    'abstract',
    'hasPart',
    'text',
    'position',
  ],
  Thing: ['name'],
  Event: [
    'url',
    'name',
    'description',
    'startDate',
    'endDate',
    'eventStatus',
    'eventAttendanceMode',
    'image',
    'offers',
    'performer',
    'organizer',
    'location',
  ],
  Place: ['name', 'address'],
  Offer: ['price', 'priceCurrency', 'availability', 'url', 'validFrom'],
  Person: ['name', 'jobTitle'],
  BreadcrumbList: ['itemListElement'],
  ItemList: ['numberOfItems', 'itemListElement'],
  ListItem: ['position', 'name', 'item', 'url'],
  CollectionPage: ['url', 'name', 'inLanguage', 'isPartOf', 'mainEntity'],
};
// Report is an Article in schema.org.
SCHEMA_ORG_PROPERTIES['Report'] = SCHEMA_ORG_PROPERTIES['Article']!;

/** Properties whose values are schema.org enumeration members, written as full URLs. */
const ENUMERATIONS = ['eventStatus', 'eventAttendanceMode', 'availability', 'legislationLegalForce'];

/** Every typed node in a JSON-LD value, with the path to it. */
function typedNodes(value: unknown, path = '$'): [string, Node][] {
  if (Array.isArray(value)) return value.flatMap((v, i) => typedNodes(v, `${path}[${i}]`));
  if (!value || typeof value !== 'object') return [];
  const node = value as Node;
  const own: [string, Node][] = typeof node['@type'] === 'string' ? [[path, node]] : [];
  return own.concat(Object.entries(node).flatMap(([k, v]) => typedNodes(v, `${path}.${k}`)));
}

/** The value at a dotted path, or undefined. */
const at = (node: Node, path: string) => path.split('.').reduce<any>((v, k) => (v == null ? undefined : Array.isArray(v) ? v[0]?.[k] : v[k]), node);
const filled = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

const meetingTime = new Date('2025-10-01T06:00:00Z');
const everyDocument = Object.values(DocumentType.VALUES).flatMap((type) => [
  [`${type.firebase}`, documentJsonLd(doc({ type, meetingTime, location: '會議室', fromName: '王小明' }), '建班主公字第0801001號')] as const,
  [
    `${type.firebase} (bare)`,
    documentJsonLd(doc({ type, meetingTime, location: undefined, fromName: undefined, content: '' }), '建班主公字第0801001號'),
  ] as const,
]);
const everyPage = [
  ...everyDocument,
  ['law', legislationJsonLd(law({ preface: '前言', frozenBy: '決議', content: [clause()] }), 'CH003')] as const,
  ['listing', itemListJsonLd([{ name: '公告事項', url: `${SITE}/document/x` }], { name: '公文', url: `${SITE}/document` })] as const,
];

describe('structured data against schema.org', () => {
  it.each(everyPage)('%s uses only properties schema.org defines for each type', (_, ld) => {
    for (const [path, node] of typedNodes(ld)) {
      const allowed = SCHEMA_ORG_PROPERTIES[node['@type']];
      expect(allowed, `${path}: ${node['@type']} is not a checked type`).toBeDefined();
      for (const key of Object.keys(node).filter((k) => !k.startsWith('@'))) expect(allowed, `${path}.${key} on ${node['@type']}`).toContain(key);
    }
  });

  it.each(everyPage)('%s writes enumeration values as schema.org URLs', (_, ld) => {
    for (const [path, node] of typedNodes(ld))
      for (const key of ENUMERATIONS.filter((k) => k in node)) expect(node[key], `${path}.${key}`).toMatch(/^https:\/\/schema\.org\/[A-Z]\w+$/);
  });
});

describe("structured data against Google's documentation", () => {
  const EVENT_REQUIRED = ['name', 'startDate', 'location', 'location.address', 'location.address.streetAddress'];
  const EVENT_RECOMMENDED = [
    'description',
    'endDate',
    'eventStatus',
    'image',
    'location.name',
    'offers',
    'offers.availability',
    'offers.price',
    'offers.priceCurrency',
    'offers.url',
    'offers.validFrom',
    'organizer',
    'organizer.name',
    'organizer.url',
    'performer',
    'performer.name',
  ];
  const ARTICLE_RECOMMENDED = ['author', 'author.name', 'author.url', 'dateModified', 'datePublished', 'headline', 'image'];

  it.each(everyDocument.filter(([name]) => name.startsWith('MeetingNotice')))('%s: the Event has every required and recommended field', (_, ld) => {
    const event = (ld['@graph'] as Node[]).find((n) => n['@type'] === 'Event')!;
    expect(event).toBeDefined();
    for (const path of [...EVENT_REQUIRED, ...EVENT_RECOMMENDED]) expect(filled(at(event, path)), path).toBe(true);
  });

  it.each(everyDocument)('%s: the Article or Report has every recommended field', (_, ld) => {
    const article = (ld['@graph'] as Node[])[1]!;
    expect(['Article', 'Report']).toContain(article['@type']);
    for (const path of ARTICLE_RECOMMENDED) expect(filled(at(article, path)), path).toBe(true);
  });

  it.each(everyPage.filter(([name]) => name !== 'listing'))('%s: every breadcrumb has a position, a name and an item', (_, ld) => {
    const breadcrumb = (ld['@graph'] as Node[]).find((n) => n['@type'] === 'BreadcrumbList')!;
    breadcrumb['itemListElement'].forEach((item: Node, i: number) => {
      expect(item['position']).toBe(i + 1);
      for (const key of ['name', 'item']) expect(filled(item[key]), `item ${i + 1}.${key}`).toBe(true);
    });
  });
});

describe('index.html', () => {
  it('carries the same Organization the pages build', () => {
    const html = readFileSync('index.html', 'utf8');
    const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!;
    const graph = JSON.parse(json)['@graph'] as Node[];
    expect(graph.find((n) => n['@type'] === 'Organization')).toEqual(organizationNode());
  });
});
