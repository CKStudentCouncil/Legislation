import { initializeApp } from 'firebase/app';
import { and, collection, getFirestore, or, orderBy, query, queryEqual, where } from 'firebase/firestore';
import type { Query, QueryCompositeFilterConstraint, QueryOrderByConstraint } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { DocumentGeneralIdentity, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { documentQueryParts, filterableGenerics, specificIdentitiesOf, startsWith } from 'src/ts/document-query.ts';
import type { DocumentFilters, DocumentQueryContext } from 'src/ts/document-query.ts';

// An offline Firestore: building a query never touches the network, and queryEqual says whether two queries are the same query. Each test
// states the query it expects in the plain where()/orderBy() terms of the Firestore SDK, so the builder is pinned to what it asks for.
const documents = collection(getFirestore(initializeApp({ projectId: 'demo-document-query' }, 'document-query-test')), 'documents');

const NONE: DocumentFilters = {
  docId: null,
  reign: null,
  before: null,
  after: null,
  type: null,
  fromGeneric: null,
  fromSpecific: [],
  toGeneric: null,
  toSpecific: [],
  published: null,
};
const PUBLIC_INDEX: DocumentQueryContext = { manage: false, manageScope: '我起草的公文', filterType: null, email: undefined, roles: [] };
const manage = (manageScope: string, who: Partial<DocumentQueryContext> = {}): DocumentQueryContext => ({
  manage: true,
  manageScope,
  filterType: null,
  email: undefined,
  roles: [],
  ...who,
});

function built(f: Partial<DocumentFilters>, ctx: DocumentQueryContext): Query {
  const { filters, orderBys } = documentQueryParts({ ...NONE, ...f }, ctx);
  return filters.length > 0 ? query(documents, and(...filters), ...orderBys) : query(documents, ...orderBys);
}

const LIST_ORDER = [orderBy('published', 'asc'), orderBy('publishedAt', 'desc'), orderBy('createdAt', 'desc')];
const PUBLIC_ONLY = [where('published', '==', true), where('confidentiality', '==', 'Public')];
const expectQuery = (actual: Query, filter: QueryCompositeFilterConstraint, ...orders: QueryOrderByConstraint[]) =>
  expect(queryEqual(actual, query(documents, filter, ...orders))).toBe(true);

describe('documentQueryParts: the public index', () => {
  it('lists only published, Public documents, drafts-first then newest-first, when nothing is chosen', () => {
    expectQuery(built({}, PUBLIC_INDEX), and(...PUBLIC_ONLY), ...LIST_ORDER);
  });

  it('adds the chosen reign, type and published state ahead of the public restriction', () => {
    expectQuery(
      built({ reign: '80-1', type: DocumentType.Order, published: true }, PUBLIC_INDEX),
      and(where('reign', '==', '80-1'), where('type', '==', 'Order'), where('published', '==', true), ...PUBLIC_ONLY),
      ...LIST_ORDER,
    );
  });

  it('keeps published == false as a filter, not as "no filter"', () => {
    expectQuery(built({ published: false }, PUBLIC_INDEX), and(where('published', '==', false), ...PUBLIC_ONLY), ...LIST_ORDER);
  });

  it('narrows to the senders chosen, and to documents addressed to any recipient chosen', () => {
    expectQuery(
      built(
        { fromSpecific: [DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker], toSpecific: [DocumentSpecificIdentity.Chairman] },
        PUBLIC_INDEX,
      ),
      and(where('fromSpecific', 'in', ['Chairman', 'Speaker']), where('toSpecific', 'array-contains-any', ['Chairman']), ...PUBLIC_ONLY),
      ...LIST_ORDER,
    );
  });

  it('lets a department stand for all of its senders and recipients', () => {
    const members = Object.values(DocumentSpecificIdentity.VALUES)
      .filter((i) => i.generic.firebase === DocumentGeneralIdentity.JudicialCommittee.firebase)
      .map((i) => i.firebase);
    expect(members.length).toBeGreaterThan(0);
    expectQuery(
      built({ fromGeneric: DocumentGeneralIdentity.JudicialCommittee, toGeneric: DocumentGeneralIdentity.JudicialCommittee }, PUBLIC_INDEX),
      and(where('fromSpecific', 'in', members), where('toSpecific', 'array-contains-any', members), ...PUBLIC_ONLY),
      ...LIST_ORDER,
    );
  });

  it('prefers the senders chosen over the department they belong to', () => {
    expectQuery(
      built({ fromGeneric: DocumentGeneralIdentity.JudicialCommittee, fromSpecific: [DocumentSpecificIdentity.Chairman] }, PUBLIC_INDEX),
      and(where('fromSpecific', 'in', ['Chairman']), ...PUBLIC_ONLY),
      ...LIST_ORDER,
    );
  });

  it('never sends Firestore an empty list: a department with no senders left asks for nothing', () => {
    expect(specificIdentitiesOf(DocumentGeneralIdentity.SpecialCommittee)).toEqual([]);
    expect(filterableGenerics).not.toContain(DocumentGeneralIdentity.SpecialCommittee);
    expectQuery(
      built({ fromGeneric: DocumentGeneralIdentity.SpecialCommittee, toGeneric: DocumentGeneralIdentity.SpecialCommittee }, PUBLIC_INDEX),
      and(...PUBLIC_ONLY),
      ...LIST_ORDER,
    );
  });

  it('offers every department that still has a sender, and only those', () => {
    for (const generic of filterableGenerics) expect(specificIdentitiesOf(generic).length).toBeGreaterThan(0);
    for (const generic of Object.values(DocumentGeneralIdentity.VALUES)) {
      expect(filterableGenerics.includes(generic)).toBe(specificIdentitiesOf(generic).length > 0);
    }
  });

  describe('the publish-date range', () => {
    it('covers up to the end of the "after" day and from the start of the "before" day', () => {
      expectQuery(
        built({ before: '2025/09/01', after: '2025/08/01' }, PUBLIC_INDEX),
        and(
          where('publishedAt', '<=', new Date('2025/09/01')),
          where('publishedAt', '>=', new Date('2025/08/01 23:59:59')),
          ...PUBLIC_ONLY,
        ),
        ...LIST_ORDER,
      );
    });

    it('ignores a date that is only half typed or cannot exist, rather than failing the whole page', () => {
      for (const text of ['2026/01/0', '2026/19/39', '2026-01-01', 'abc']) {
        expectQuery(built({ before: text, after: text }, PUBLIC_INDEX), and(...PUBLIC_ONLY), ...LIST_ORDER);
      }
    });
  });

  describe('a type the page is fixed to', () => {
    it('filters on it when the reader chose none', () => {
      expectQuery(built({}, { ...PUBLIC_INDEX, filterType: 'CourtVerdict' }), and(where('type', '==', 'CourtVerdict'), ...PUBLIC_ONLY), ...LIST_ORDER);
    });

    it('yields to the type the reader chose', () => {
      expectQuery(
        built({ type: DocumentType.Order }, { ...PUBLIC_INDEX, filterType: 'CourtVerdict' }),
        and(where('type', '==', 'Order'), ...PUBLIC_ONLY),
        ...LIST_ORDER,
      );
    });
  });
});

describe('documentQueryParts: the manage list', () => {
  it('"公開公文" lists published, Public documents and does not add the public restriction twice', () => {
    expectQuery(built({}, manage('公開公文')), and(...PUBLIC_ONLY), ...LIST_ORDER);
  });

  describe('"我起草的公文"', () => {
    it('lists what the signed-in reader wrote', () => {
      expectQuery(built({}, manage('我起草的公文', { email: 'a@cksc.tw' })), and(where('authorEmail', '==', 'a@cksc.tw')), ...LIST_ORDER);
    });

    it('lists nothing — an author nobody has — for a reader who is not signed in, with the public pair that the rules need to see', () => {
      expectQuery(built({}, manage('我起草的公文')), and(where('authorEmail', '==', '___NONE___'), ...PUBLIC_ONLY), ...LIST_ORDER);
    });
  });

  describe('"分享給我的密件"', () => {
    it('lists the published confidential documents shared with one of the reader’s roles', () => {
      expectQuery(
        built({}, manage('分享給我的密件', { roles: ['Chairman', 'Speaker'] })),
        and(
          where('published', '==', true),
          where('confidentiality', '==', 'Confidential'),
          where('viewers', 'array-contains-any', ['Chairman', 'Speaker']),
        ),
        ...LIST_ORDER,
      );
    });

    it('lists nothing for a reader with no roles', () => {
      expectQuery(built({}, manage('分享給我的密件')), and(where('authorEmail', '==', '___NONE___'), ...PUBLIC_ONLY), ...LIST_ORDER);
    });
  });

  describe('"所有我能檢視的公文"', () => {
    const authored = where('authorEmail', '==', 'a@cksc.tw');
    const published = and(...PUBLIC_ONLY);
    const shared = and(where('published', '==', true), where('confidentiality', '==', 'Confidential'), where('viewers', 'array-contains-any', ['Chairman']));

    it('is any of: written by the reader, published and Public, or shared with one of their roles', () => {
      expectQuery(built({}, manage('所有我能檢視的公文', { email: 'a@cksc.tw', roles: ['Chairman'] })), or(authored, published, shared), ...LIST_ORDER);
    });

    it('drops the branch the reader cannot have: no roles, no shared branch; no email, no authored branch', () => {
      expectQuery(built({}, manage('所有我能檢視的公文', { email: 'a@cksc.tw' })), or(authored, published), ...LIST_ORDER);
      expectQuery(built({}, manage('所有我能檢視的公文', { roles: ['Chairman'] })), or(published, shared), ...LIST_ORDER);
    });

    it('is the public branch alone, with no or(), for a reader who has nothing else (or() needs two)', () => {
      expectQuery(built({}, manage('所有我能檢視的公文')), published, ...LIST_ORDER);
    });
  });

  it('combines the scope with the filters chosen', () => {
    expectQuery(
      built({ reign: '80-1' }, manage('我起草的公文', { email: 'a@cksc.tw' })),
      and(where('reign', '==', '80-1'), where('authorEmail', '==', 'a@cksc.tw')),
      ...LIST_ORDER,
    );
  });
});

describe('documentQueryParts: the 字號 box', () => {
  const idQuery = (docId: string) => built({ docId }, PUBLIC_INDEX);

  it('ignores a box that is empty or only spaces', () => {
    expectQuery(idQuery('   '), and(...PUBLIC_ONLY), ...LIST_ORDER);
  });

  describe('a whole 字號 (it contains 第)', () => {
    it('matches the prefix and the number as fields, never the document key, and so needs no sort', () => {
      expectQuery(
        idQuery('建班主令字第07910000001號'),
        and(...PUBLIC_ONLY, where('idPrefix', '==', '建班主令字'), where('idNumber', '==', '07910000001')),
      );
    });

    it('accepts the number without its 號, or with several', () => {
      for (const text of ['建班主令字第07910000001', '建班主令字第07910000001號號']) {
        expectQuery(idQuery(text), and(...PUBLIC_ONLY, where('idPrefix', '==', '建班主令字'), where('idNumber', '==', '07910000001')));
      }
    });

    it('matches on the prefix alone, sorted by number, when no number has been typed yet', () => {
      expectQuery(idQuery('建班主令字第'), and(...PUBLIC_ONLY, where('idPrefix', '==', '建班主令字')), orderBy('idNumber', 'asc'));
    });

    it('matches on the number alone, under every prefix, when there is no prefix', () => {
      expectQuery(idQuery('第07910000001號'), and(...PUBLIC_ONLY, where('idNumber', '==', '07910000001')));
    });

    it('trims the box', () => {
      expectQuery(idQuery('  建班主令字第001號  '), and(...PUBLIC_ONLY, where('idPrefix', '==', '建班主令字'), where('idNumber', '==', '001')));
    });
  });

  it('treats digits as the start of a number, under every prefix', () => {
    expectQuery(idQuery('0811'), and(...PUBLIC_ONLY, where('idNumber', '>=', '0811'), where('idNumber', '<', '0812')), orderBy('idNumber', 'asc'));
  });

  it('treats anything else as the start of a prefix, however short', () => {
    // 主 is U+4E3B, so the range ends before U+4E3C.
    const end = '建班' + String.fromCharCode(0x4e3c);
    expectQuery(
      idQuery('建班主'),
      and(...PUBLIC_ONLY, where('idPrefix', '>=', '建班主'), where('idPrefix', '<', end)),
      orderBy('idPrefix', 'asc'),
      orderBy('idNumber', 'asc'),
    );
  });
});

describe('startsWith', () => {
  it('spans from the text up to, not including, the text with its last character moved on by one', () => {
    const [from, to] = startsWith('idNumber', '0811');
    expect(queryEqual(query(documents, and(from!, to!)), query(documents, and(where('idNumber', '>=', '0811'), where('idNumber', '<', '0812'))))).toBe(
      true,
    );
  });
});
