import { describe, expect, it } from 'vitest';
import { ContentType, DocumentType, LegislationCategory } from 'src/ts/models.ts';
import { makeClause as clause, makeDocument as doc, makeLegislation as law } from './helpers/fixtures.ts';
import { documentJsonLd, itemListJsonLd, ldJsonScript, legislationJsonLd, organizationNode, SITE } from 'src/ts/structured-data.ts';

type Node = Record<string, any>;
const graphOf = (ld: Record<string, unknown>) => ld['@graph'] as Node[];
const mainEntityOf = (ld: Record<string, unknown>) => ld['mainEntity'] as Node;

describe('ldJsonScript', () => {
  it('describes a JSON-LD script element', () => {
    expect(ldJsonScript({ a: 1 })).toEqual({ type: 'application/ld+json', innerHTML: '{"a":1}' });
  });

  it('escapes < so user-authored text can never close the <script> element', () => {
    const { innerHTML } = ldJsonScript({ text: '</script><script>alert(1)</script><!--' });
    expect(innerHTML).not.toContain('<');
    expect(innerHTML).toContain('\\u003c/script>');
    // …and it is still the same JSON once parsed.
    expect(JSON.parse(innerHTML)).toEqual({ text: '</script><script>alert(1)</script><!--' });
  });
});

describe('organizationNode', () => {
  it('is the student council, identified by a stable @id', () => {
    const org = organizationNode();
    expect(org['@id']).toBe(`${SITE}/#organization`);
    expect(org['@type']).toBe('Organization');
    expect(org['url']).toBe(`${SITE}/`);
  });
});

describe('itemListJsonLd', () => {
  it('numbers the items from 1 and counts them', () => {
    const ld = itemListJsonLd(
      [
        { name: 'A', url: `${SITE}/a` },
        { name: 'B', url: `${SITE}/b` },
      ],
      { name: '法令', url: `${SITE}/legislation` },
    );
    expect(ld['@type']).toBe('CollectionPage');
    expect(mainEntityOf(ld).numberOfItems).toBe(2);
    expect(mainEntityOf(ld).itemListElement.map((i: Node) => [i.position, i.name])).toEqual([
      [1, 'A'],
      [2, 'B'],
    ]);
  });

  it('copes with an empty list', () => {
    const ld = itemListJsonLd([], { name: 'x', url: `${SITE}/x` });
    expect(ld['mainEntity']).toMatchObject({ numberOfItems: 0, itemListElement: [] });
  });
});

describe('legislationJsonLd', () => {
  it('builds the law node with its category and identifier', () => {
    const node = graphOf(legislationJsonLd(law(), 'CH003'))[1] as Node;
    expect(node).toMatchObject({
      '@type': 'Legislation',
      '@id': `${SITE}/legislation/CH003`,
      name: '主席副主席就職條例',
      legislationType: '法律',
      about: { '@type': 'Thing', name: '主席與副主席' },
      legislationIdentifier: 'CH003',
      legislationLegalForce: 'https://schema.org/InForce',
    });
  });

  it('maps a law of another type through its category', () => {
    const node = graphOf(legislationJsonLd(law({ category: LegislationCategory.Constitution }), 'CO001'))[1] as Node;
    expect(node['legislationType']).toBe('憲章');
  });

  it('is only partially in force when something is frozen', () => {
    const node = graphOf(legislationJsonLd(law({ frozenBy: '決議' }), 'CH003'))[1] as Node;
    expect(node['legislationLegalForce']).toBe('https://schema.org/PartiallyInForce');
  });

  it('dates the law from its first and last amendment, and from creation when it has none', () => {
    const amended = law({
      history: [
        { brief: 'later', amendedAt: new Date('2024-05-01T00:00:00Z') },
        { brief: 'first', amendedAt: new Date('2021-03-01T00:00:00Z') },
      ],
    });
    const node = graphOf(legislationJsonLd(amended, 'CH003'))[1] as Node;
    expect(node['datePublished']).toBe('2021-03-01T00:00:00.000Z');
    expect(node['dateModified']).toBe('2024-05-01T00:00:00.000Z');

    const fresh = graphOf(legislationJsonLd(law(), 'CH003'))[1] as Node;
    expect(fresh['datePublished']).toBe('2020-01-01T00:00:00.000Z');
    expect(fresh['dateModified']).toBe('2020-01-01T00:00:00.000Z');
  });

  it('lists live clauses with content only, in the order given', () => {
    const l = law({
      content: [
        clause({ index: 1 }),
        clause({ index: 2, deleted: true, content: '已刪除' }),
        clause({ index: 3, content: '' }),
        clause({ index: 4, type: ContentType.Chapter, title: '第一章', subtitle: '', content: undefined }),
        clause({ index: 5, title: '第 5 條', subtitle: '', content: '五' }),
      ],
    });
    const parts = (graphOf(legislationJsonLd(l, 'CH003'))[1] as Node)['hasPart'] as Node[];
    expect(parts.map((p) => [p.position, p.name, p.text])).toEqual([
      [1, '第 1 條 依據', '本法依憲章制訂之。'],
      [5, '第 5 條', '五'],
    ]);
  });

  it('omits hasPart and abstract when there is nothing to say', () => {
    const node = graphOf(legislationJsonLd(law({ content: [] }), 'CH003'))[1] as Node;
    expect(node).not.toHaveProperty('hasPart');
    expect(node).not.toHaveProperty('abstract');
    expect((graphOf(legislationJsonLd(law({ preface: '前言' }), 'CH003'))[1] as Node)['abstract']).toBe('前言');
  });

  it('never leaves the name blank: falls back to the identifier', () => {
    for (const name of ['', '   ', undefined as unknown as string]) {
      const ld = legislationJsonLd(law({ name }), 'CH003');
      const [, node, breadcrumb] = graphOf(ld) as [Node, Node, Node];
      expect(node['name']).toBe('CH003');
      expect(breadcrumb['itemListElement'][2].name).toBe('CH003');
    }
  });

  it('ends the breadcrumb at the law', () => {
    const breadcrumb = graphOf(legislationJsonLd(law(), 'CH003'))[2] as Node;
    expect(breadcrumb['itemListElement'].map((i: Node) => i.name)).toEqual(['首頁', '法令', '主席副主席就職條例']);
    expect(breadcrumb['itemListElement'][2].item).toBe(`${SITE}/legislation/CH003`);
  });
});

describe('documentJsonLd', () => {
  const idOf = '建班主公字第0801001號';

  it('describes an ordinary document as an Article with its text stripped of markup', () => {
    const [, node] = graphOf(documentJsonLd(doc(), idOf)) as [Node, Node];
    expect(node).toMatchObject({
      '@type': 'Article',
      '@id': `${SITE}/document/${idOf}`,
      headline: '公告事項',
      identifier: idOf,
      articleBody: '內容 粗體',
      genre: '公告',
    });
    expect(node['author'].name).toBe('主席');
  });

  it('describes court and judicial-committee documents as a Report', () => {
    for (const type of [DocumentType.CourtVerdict, DocumentType.CourtReviewReport2, DocumentType.JudicialCommitteeDecision]) {
      const [, node] = graphOf(documentJsonLd(doc({ type }), idOf)) as [Node, Node];
      expect(node['@type'], type.firebase).toBe('Report');
    }
    expect((graphOf(documentJsonLd(doc({ type: DocumentType.Order }), idOf))[1] as Node)['@type']).toBe('Article');
  });

  it('dates the document from publication, and from creation when it has no publication date', () => {
    expect((graphOf(documentJsonLd(doc(), idOf))[1] as Node)['datePublished']).toBe('2025-09-02T00:00:00.000Z');
    const draft = graphOf(documentJsonLd(doc({ publishedAt: null }), idOf))[1] as Node;
    expect(draft['datePublished']).toBe('2025-09-01T00:00:00.000Z');
    expect(draft['dateModified']).toBe('2025-09-01T00:00:00.000Z');
  });

  it('never leaves the headline blank', () => {
    for (const subject of ['', '  ', undefined as unknown as string]) {
      const [, node, breadcrumb] = graphOf(documentJsonLd(doc({ subject }), idOf)) as [Node, Node, Node];
      expect(node['headline']).toBe(idOf);
      expect(breadcrumb['itemListElement'][2].name).toBe(idOf);
    }
  });

  it('adds an Event for a meeting notice that has a time', () => {
    const notice = doc({ type: DocumentType.MeetingNotice, meetingTime: new Date('2025-10-01T06:00:00Z'), location: '會議室' });
    const graph = graphOf(documentJsonLd(notice, idOf));
    expect(graph).toHaveLength(4);
    expect(graph[3]).toMatchObject({
      '@type': 'Event',
      name: '公告事項',
      startDate: '2025-10-01T06:00:00.000Z',
      location: { '@type': 'Place', name: '會議室' },
    });
  });

  it('gives the Event the fields Search Console recommends', () => {
    const notice = doc({
      type: DocumentType.MeetingNotice,
      meetingTime: new Date('2025-10-01T06:00:00Z'),
      location: '會議室',
      fromName: '王小明',
      content: '<p>一、議程&nbsp;報告</p>\n<p>二、討論</p>',
    });
    const event = graphOf(documentJsonLd(notice, idOf))[3] as Node;
    expect(event).toMatchObject({
      url: `${SITE}/document/${idOf}`,
      description: '一、議程 報告 二、討論',
      endDate: '2025-10-01T07:00:00.000Z',
      eventStatus: 'https://schema.org/EventScheduled',
      image: [`${SITE}/og-image.png`],
      offers: {
        '@type': 'Offer',
        price: 0,
        priceCurrency: 'TWD',
        availability: 'https://schema.org/InStock',
        url: `${SITE}/document/${idOf}`,
        validFrom: '2025-09-02T00:00:00.000Z',
      },
      performer: { '@type': 'Person', name: '王小明', jobTitle: '主席' },
      location: {
        '@type': 'Place',
        name: '會議室',
        address: {
          '@type': 'PostalAddress',
          streetAddress: '南海路56號',
          addressLocality: '中正區',
          addressRegion: '臺北市',
          addressCountry: 'TW',
        },
      },
    });
  });

  it('names the sending unit as performer when no chair is named, and falls back to the subject for an empty notice', () => {
    const notice = doc({ type: DocumentType.MeetingNotice, meetingTime: new Date('2025-10-01T06:00:00Z'), content: '<p> </p>' });
    const event = graphOf(documentJsonLd(notice, idOf))[3] as Node;
    expect(event['performer']).toMatchObject({ '@type': 'Organization', name: '主席' });
    expect(event['description']).toBe('公告事項');
  });

  it('shortens a long notice to a short description', () => {
    const notice = doc({ type: DocumentType.MeetingNotice, meetingTime: new Date('2025-10-01T06:00:00Z'), content: '議'.repeat(1000) });
    const description = (graphOf(documentJsonLd(notice, idOf))[3] as Node)['description'] as string;
    expect(description).toHaveLength(300);
    expect(description.endsWith('…')).toBe(true);
  });

  it('places an Event with no room at the school, and adds no Event without a time', () => {
    const noPlace = graphOf(documentJsonLd(doc({ type: DocumentType.MeetingNotice, meetingTime: new Date('2025-10-01T06:00:00Z') }), idOf));
    expect(noPlace[3]!['location']).toMatchObject({ '@type': 'Place', name: '臺北市立建國高級中學', address: { streetAddress: '南海路56號' } });
    expect(graphOf(documentJsonLd(doc({ type: DocumentType.MeetingNotice, meetingTime: null }), idOf))).toHaveLength(3);
    expect(graphOf(documentJsonLd(doc({ type: DocumentType.Announcement, meetingTime: new Date() }), idOf))).toHaveLength(3);
  });

  it('survives an invalid date by leaving the field out', () => {
    const [, node] = graphOf(documentJsonLd(doc({ publishedAt: new Date('nope'), createdAt: new Date('nope') }), idOf)) as [Node, Node];
    expect(node['datePublished']).toBeUndefined();
  });
});
