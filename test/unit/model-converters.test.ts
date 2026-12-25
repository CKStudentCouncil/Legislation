import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  ContentType,
  convertContentFromFirebase,
  convertContentToFirebase,
  convertDocumentToFirebase,
  convertHistoryToFirebase,
  convertMailingListEntryToFirebase,
  DocumentConfidentiality,
  DocumentSpecificIdentity,
  DocumentType,
  LegislationCategory,
} from 'src/ts/models.ts';
import { documentConverter, hydrateDocument, legislationConverter, mailingListConverter } from 'src/ts/model-converters.ts';
import { asStored, makeClause, makeDocument, makeLegislation, snapshotOf } from './helpers/fixtures.ts';

const toFirestore = (doc: ReturnType<typeof makeDocument>) => documentConverter.toFirestore(doc) as Record<string, any>;
const fromFirestore = (data: Record<string, unknown> | undefined) =>
  documentConverter.fromFirestore(snapshotOf(data), undefined) as Record<string, any> | null;

describe('documentConverter.toFirestore', () => {
  it('stores enum instances as their firebase key', () => {
    const data = toFirestore(
      makeDocument({
        toSpecific: [DocumentSpecificIdentity.Speaker, DocumentSpecificIdentity.DeputySpeaker],
        ccSpecific: [DocumentSpecificIdentity.StudentCouncil],
        viewers: [DocumentSpecificIdentity.ExecutiveDepartment],
        secretarySpecific: DocumentSpecificIdentity.StudentCouncilSecretary,
        confidentiality: DocumentConfidentiality.Confidential,
        type: DocumentType.Order,
      }),
    );
    expect(data['fromSpecific']).toBe('Chairman');
    expect(data['toSpecific']).toEqual(['Speaker', 'DeputySpeaker']);
    expect(data['ccSpecific']).toEqual(['StudentCouncil']);
    expect(data['viewers']).toEqual(['ExecutiveDepartment']);
    expect(data['secretarySpecific']).toBe('StudentCouncilSecretary');
    expect(data['confidentiality']).toBe('Confidential');
    expect(data['type']).toBe('Order');
  });

  it('cannot persist getFullId(), so it leaves it out', () => {
    expect(toFirestore(makeDocument())).not.toHaveProperty('getFullId');
  });

  it('leaves out empty optional fields to save space', () => {
    const data = toFirestore(makeDocument());
    for (const key of [
      'location',
      'fromName',
      'secretarySpecific',
      'secretaryName',
      'meetingTime',
      'prosecutionId',
      'declassifyAt',
      'authorEmail',
      'viewerEmails',
      'editorRoles',
      'editorEmails',
      'managerRoles',
      'managerEmails',
      'lastEditedBy',
      'lastEditedAt',
    ]) {
      expect(data, key).not.toHaveProperty(key);
    }
  });

  it('keeps the optional fields that have a value', () => {
    const data = toFirestore(
      makeDocument({
        location: '會議室',
        fromName: '某某',
        prosecutionId: '政字第1號',
        authorEmail: 'a@b.co',
        viewerEmails: ['v@b.co'],
        editorRoles: ['Speaker'],
        managerEmails: ['m@b.co'],
        lastEditedBy: { email: 'a@b.co', uid: 'u1', name: 'A' },
      }),
    );
    expect(data).toMatchObject({
      location: '會議室',
      fromName: '某某',
      prosecutionId: '政字第1號',
      authorEmail: 'a@b.co',
      viewerEmails: ['v@b.co'],
      editorRoles: ['Speaker'],
      managerEmails: ['m@b.co'],
      lastEditedBy: { email: 'a@b.co', uid: 'u1', name: 'A' },
    });
  });

  describe('publishedAt is never left out, only null', () => {
    // The document list orders on it, and Firestore omits a document that lacks an orderBy field from the results entirely.
    it('is null for a draft, even one that carries a date', () => {
      expect(toFirestore(makeDocument({ published: false, publishedAt: null }))['publishedAt']).toBeNull();
      expect(toFirestore(makeDocument({ published: false, publishedAt: new Date() }))['publishedAt']).toBeNull();
      expect(Object.keys(toFirestore(makeDocument({ published: false, publishedAt: undefined })))).toContain('publishedAt');
    });

    it('is null for a published document that somehow has no date', () => {
      expect(toFirestore(makeDocument({ published: true, publishedAt: null }))['publishedAt']).toBeNull();
    });

    it('is the date for a published document', () => {
      const at = new Date('2025-09-02T00:00:00Z');
      expect(toFirestore(makeDocument({ published: true, publishedAt: at }))['publishedAt']).toBe(at);
    });
  });

  it('turns declassifyAt and lastEditedAt into Timestamps', () => {
    const data = toFirestore(makeDocument({ declassifyAt: new Date('2030-01-01T00:00:00Z'), lastEditedAt: new Date('2025-09-03T00:00:00Z') }));
    expect(data['declassifyAt']).toBeInstanceOf(Timestamp);
    expect((data['declassifyAt'] as Timestamp).toMillis()).toBe(Date.parse('2030-01-01T00:00:00Z'));
    expect(data['lastEditedAt']).toBeInstanceOf(Timestamp);
  });

  it('does not touch the document it was given: it is usually the live object an open dialog is bound to', () => {
    const original = makeDocument({
      toSpecific: [DocumentSpecificIdentity.Speaker],
      declassifyAt: new Date('2030-01-01T00:00:00Z'),
      lastEditedAt: new Date('2025-09-03T00:00:00Z'),
      viewers: [DocumentSpecificIdentity.Speaker],
    });
    toFirestore(original);
    expect(original.type).toBe(DocumentType.Announcement);
    expect(original.fromSpecific).toBe(DocumentSpecificIdentity.Chairman);
    expect(original.toSpecific).toEqual([DocumentSpecificIdentity.Speaker]);
    expect(original.viewers).toEqual([DocumentSpecificIdentity.Speaker]);
    expect(original.declassifyAt).toBeInstanceOf(Date);
    expect(original.lastEditedAt).toBeInstanceOf(Date);
    expect(typeof original.getFullId).toBe('function');
  });

  it('can be called again on the same object', () => {
    const doc = makeDocument({ declassifyAt: new Date('2030-01-01T00:00:00Z') });
    expect(() => {
      toFirestore(doc);
      toFirestore(doc);
    }).not.toThrow();
  });
});

describe('documentConverter.fromFirestore', () => {
  const stored = (over: Record<string, unknown> = {}) => ({
    idPrefix: '建班主公字',
    idNumber: '0801001',
    reign: '80-1',
    subject: '公告事項',
    fromSpecific: 'Chairman',
    toSpecific: ['Speaker'],
    ccSpecific: [],
    type: 'Announcement',
    confidentiality: 'Public',
    content: '<p>x</p>',
    published: true,
    createdAt: Timestamp.fromDate(new Date('2025-09-01T00:00:00Z')),
    publishedAt: Timestamp.fromDate(new Date('2025-09-02T00:00:00Z')),
    ...over,
  });

  it('is null for a document that does not exist', () => {
    expect(fromFirestore(undefined)).toBeNull();
  });

  it('turns stored keys back into the enum instances the app compares against', () => {
    const doc = fromFirestore(stored({ viewers: ['ExecutiveDepartment'], secretarySpecific: 'StudentCouncilSecretary' }))!;
    expect(doc['fromSpecific']).toBe(DocumentSpecificIdentity.Chairman);
    expect(doc['toSpecific']).toEqual([DocumentSpecificIdentity.Speaker]);
    expect(doc['type']).toBe(DocumentType.Announcement);
    expect(doc['confidentiality']).toBe(DocumentConfidentiality.Public);
    expect(doc['viewers']).toEqual([DocumentSpecificIdentity.ExecutiveDepartment]);
    expect(doc['secretarySpecific']).toBe(DocumentSpecificIdentity.StudentCouncilSecretary);
  });

  it('turns Timestamps into Dates', () => {
    const doc = fromFirestore(
      stored({
        declassifyAt: Timestamp.fromDate(new Date('2030-01-01T00:00:00Z')),
        meetingTime: Timestamp.fromDate(new Date('2025-10-01T06:00:00Z')),
      }),
    )!;
    expect(doc['createdAt']).toEqual(new Date('2025-09-01T00:00:00Z'));
    expect(doc['publishedAt']).toEqual(new Date('2025-09-02T00:00:00Z'));
    expect(doc['declassifyAt']).toEqual(new Date('2030-01-01T00:00:00Z'));
    expect(doc['meetingTime']).toEqual(new Date('2025-10-01T06:00:00Z'));
  });

  it('re-attaches getFullId(), which cannot be stored', () => {
    expect(fromFirestore(stored())!['getFullId']()).toBe('建班主公字第0801001號');
  });

  // The converted document goes into the SSR Pinia store, and Quasar serializes the store into the page with each function's source text
  // (serialize-javascript emits fn.toString()). The browser evaluates that in the global scope, where this module's imports do not exist, so
  // the function may use only `this`. Evaluating its source in a bare scope is what the browser does.
  it('attaches a getFullId() whose source stands alone, because the SSR state serializer ships it as text', () => {
    const attached = fromFirestore(stored())!['getFullId'] as () => string;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- evaluating the function's source in a bare scope is exactly what the browser does
    const revived = new Function(`return (${attached.toString()})`)() as (this: { idPrefix: string; idNumber: string }) => string;
    expect(revived.call({ idPrefix: '建班主公字', idNumber: '0801001' })).toBe('建班主公字第0801001號');
  });

  it('defaults the collaborator lists to empty arrays and the dates it lacks to null', () => {
    const doc = fromFirestore(stored())!;
    for (const key of ['viewerEmails', 'editorRoles', 'editorEmails', 'managerRoles', 'managerEmails']) expect(doc[key], key).toEqual([]);
    expect(doc['declassifyAt']).toBeNull();
    expect(doc['meetingTime']).toBeNull();
    expect(doc['lastEditedAt']).toBeNull();
    expect(doc['secretarySpecific']).toBeNull();
  });

  describe('degrades instead of throwing on a record that is not the shape the interface promises', () => {
    // A stored document is whatever its author wrote: one bad record must not fail every list built from it.
    it('uses the epoch for a missing createdAt, so the record is still listable', () => {
      expect(fromFirestore(stored({ createdAt: undefined }))!['createdAt']).toEqual(new Date(0));
      expect(fromFirestore(stored({ createdAt: 'yesterday' }))!['createdAt']).toEqual(new Date(0));
    });

    it('resolves unregistered or hostile enum keys to undefined, never to something on the prototype chain', () => {
      const doc = fromFirestore(
        stored({
          fromSpecific: 'constructor',
          type: '__proto__',
          confidentiality: 'toString',
          toSpecific: ['Speaker', 'NoSuchRole', 'hasOwnProperty'],
        }),
      )!;
      expect(doc['fromSpecific']).toBeUndefined();
      expect(doc['type']).toBeUndefined();
      expect(doc['confidentiality']).toBeUndefined();
      expect(doc['toSpecific']).toEqual([DocumentSpecificIdentity.Speaker, undefined, undefined]);
    });

    it('does not stringify an object where a string key is expected', () => {
      const doc = fromFirestore(stored({ fromSpecific: { toString: 1 }, type: { toString: 1 } }))!;
      expect(doc['fromSpecific']).toBeUndefined();
      expect(doc['type']).toBeUndefined();
    });

    it('turns a map where idPrefix / idNumber / subject should be text into an empty string', () => {
      const doc = fromFirestore(stored({ idPrefix: { toString: 1 }, idNumber: { a: 1 }, subject: { toString: 1 } }))!;
      expect(doc['idPrefix']).toBe('');
      expect(doc['idNumber']).toBe('');
      expect(doc['subject']).toBe('');
      expect(() => doc['getFullId']()).not.toThrow();
    });

    it('reads a list that is not a list as empty', () => {
      const doc = fromFirestore(stored({ toSpecific: 'Speaker', ccSpecific: { 0: 'Speaker' }, viewers: null }))!;
      expect(doc['toSpecific']).toEqual([]);
      expect(doc['ccSpecific']).toEqual([]);
      expect(doc['viewers']).toEqual([]);
    });
  });
});

describe('documentConverter round trip', () => {
  it('gives back the document it was given', () => {
    const original = makeDocument({
      toSpecific: [DocumentSpecificIdentity.Speaker, DocumentSpecificIdentity.DeputySpeaker],
      ccSpecific: [DocumentSpecificIdentity.StudentCouncil],
      viewers: [DocumentSpecificIdentity.ExecutiveDepartment],
      secretarySpecific: DocumentSpecificIdentity.StudentCouncilSecretary,
      confidentiality: DocumentConfidentiality.Confidential,
      type: DocumentType.CourtVerdict,
      location: '會議室',
      prosecutionId: '政字第1號',
      declassifyAt: new Date('2030-01-01T00:00:00Z'),
      meetingTime: new Date('2025-10-01T06:00:00Z'),
      lastEditedAt: new Date('2025-09-03T00:00:00Z'),
      authorEmail: 'a@b.co',
      editorEmails: ['e@b.co'],
    });
    const back = fromFirestore(asStored(toFirestore(original)))!;
    expect(back).toMatchObject({
      idPrefix: original.idPrefix,
      idNumber: original.idNumber,
      subject: original.subject,
      fromSpecific: original.fromSpecific,
      toSpecific: original.toSpecific,
      ccSpecific: original.ccSpecific,
      viewers: original.viewers,
      secretarySpecific: original.secretarySpecific,
      confidentiality: original.confidentiality,
      type: original.type,
      location: original.location,
      prosecutionId: original.prosecutionId,
      declassifyAt: original.declassifyAt,
      meetingTime: original.meetingTime,
      lastEditedAt: original.lastEditedAt,
      createdAt: original.createdAt,
      publishedAt: original.publishedAt,
      published: true,
      authorEmail: 'a@b.co',
      editorEmails: ['e@b.co'],
    });
    expect(back['getFullId']()).toBe(original.getFullId());
  });

  it('keeps a draft a draft: publishedAt is stored as null and read back as null', () => {
    const draft = makeDocument({ published: false, publishedAt: null });
    const stored = asStored(toFirestore(draft));
    expect(stored['publishedAt']).toBeNull();
    expect(fromFirestore(stored)!['publishedAt']).toBeNull();
  });
});

describe('legislationConverter', () => {
  const stored = () =>
    asStored({
      category: 'Chairman',
      name: '主席副主席就職條例',
      createdAt: new Date('2020-01-01T00:00:00Z'),
      content: [
        { type: 'Clause', index: 2, title: '第 2 條', subtitle: '', content: 'b' },
        { type: 'Chapter', index: 1, title: '第一章', subtitle: '' },
      ],
      history: [{ brief: '制定', amendedAt: new Date('2020-01-01T00:00:00Z') }],
      addendum: [{ content: ['附則'], createdAt: new Date('2021-01-01T00:00:00Z') }],
    });

  it('reads a law: enum instances, Dates, content sorted by index, deleted defaulted to false', () => {
    const law = legislationConverter.fromFirestore(snapshotOf(stored())) as any;
    expect(law.category).toBe(LegislationCategory.Chairman);
    expect(law.createdAt).toEqual(new Date('2020-01-01T00:00:00Z'));
    expect(law.content.map((c: any) => [c.index, c.type, c.deleted])).toEqual([
      [1, ContentType.Chapter, false],
      [2, ContentType.Clause, false],
    ]);
    expect(law.history[0].amendedAt).toEqual(new Date('2020-01-01T00:00:00Z'));
    expect(law.history[0].totalAmendment).toBe(false);
    expect(law.addendum[0].createdAt).toEqual(new Date('2021-01-01T00:00:00Z'));
  });

  it('is null for a law that does not exist', () => {
    expect(legislationConverter.fromFirestore(snapshotOf(undefined))).toBeNull();
  });

  it('writes a law: category key, content sorted by index, Timestamps', () => {
    const data = legislationConverter.toFirestore(
      makeLegislation({
        content: [makeClause({ index: 3 }), makeClause({ index: 1, type: ContentType.Chapter, title: '第一章', subtitle: '', content: undefined })],
        history: [{ brief: '制定', amendedAt: new Date('2020-01-01T00:00:00Z'), totalAmendment: true }],
      }),
    ) as Record<string, any>;
    expect(data['category']).toBe('Chairman');
    expect(data['content'].map((c: any) => [c.index, c.type])).toEqual([
      [1, 'Chapter'],
      [3, 'Clause'],
    ]);
    expect(data['createdAt']).toBeInstanceOf(Timestamp);
    expect(data['history'][0].amendedAt).toBeInstanceOf(Timestamp);
    expect(data['history'][0].totalAmendment).toBe(true);
  });

  it('leaves optional fields out unless they have a value', () => {
    const bare = legislationConverter.toFirestore(makeLegislation()) as Record<string, any>;
    expect(bare).not.toHaveProperty('frozenBy');
    expect(bare).not.toHaveProperty('resolutionUrls');
    const full = legislationConverter.toFirestore(
      makeLegislation({ frozenBy: '決議', resolutionUrls: [{ title: 't', url: 'https://example.com' }] }),
    ) as Record<string, any>;
    expect(full['frozenBy']).toBe('決議');
    expect(full['resolutionUrls']).toEqual([{ title: 't', url: 'https://example.com' }]);
  });

  it('writes the preface, which 新增法令 hands to this converter', () => {
    expect(legislationConverter.toFirestore(makeLegislation())).not.toHaveProperty('preface');
    expect(legislationConverter.toFirestore(makeLegislation({ preface: '前言' }))).toHaveProperty('preface', '前言');
  });

  it('round-trips a law', () => {
    const original = makeLegislation({
      content: [makeClause({ index: 1 }), makeClause({ index: 2, title: '第 2 條', deleted: true })],
      history: [{ brief: '制定', amendedAt: new Date('2020-01-01T00:00:00Z') }],
      addendum: [{ content: ['附則'], createdAt: new Date('2021-01-01T00:00:00Z') }],
      attachments: [{ urls: ['https://example.com/a.pdf'], description: 'a' }],
    });
    const back = legislationConverter.fromFirestore(snapshotOf(asStored(legislationConverter.toFirestore(original as never)))) as any;
    expect(back.name).toBe(original.name);
    expect(back.category).toBe(original.category);
    expect(back.createdAt).toEqual(original.createdAt);
    expect(back.content.map((c: any) => [c.index, c.title, c.type, c.deleted])).toEqual([
      [1, '第 1 條', ContentType.Clause, false],
      [2, '第 2 條', ContentType.Clause, true],
    ]);
    expect(back.history[0].amendedAt).toEqual(new Date('2020-01-01T00:00:00Z'));
    expect(back.addendum[0].createdAt).toEqual(new Date('2021-01-01T00:00:00Z'));
    expect(back.attachments).toEqual(original.attachments);
  });

  describe('the addendum', () => {
    it('is converted on a copy, and the object that was passed in keeps its Date', () => {
      const created = new Date('2021-01-01T00:00:00Z');
      const law = makeLegislation({ addendum: [{ content: ['附則'], createdAt: created }] });
      const data = legislationConverter.toFirestore(law) as Record<string, any>;
      expect(data['addendum'][0].createdAt).toBeInstanceOf(Timestamp);
      expect(data['addendum'][0].createdAt.toDate()).toEqual(created);
      expect(data['addendum'][0]).not.toBe(law.addendum![0]);
      expect(law.addendum![0]!.createdAt).toBe(created);
    });

    it('lets the same object be saved again', () => {
      const law = makeLegislation({ addendum: [{ content: ['附則'], createdAt: new Date('2021-01-01T00:00:00Z') }] });
      const first = legislationConverter.toFirestore(law) as Record<string, any>;
      const second = legislationConverter.toFirestore(law) as Record<string, any>;
      expect(second['addendum'][0].createdAt.toDate()).toEqual(first['addendum'][0].createdAt.toDate());
    });

    it('does not matter for a law without an addendum', () => {
      const law = makeLegislation();
      expect(() => {
        legislationConverter.toFirestore(law);
        legislationConverter.toFirestore(law);
      }).not.toThrow();
    });
  });
});

describe('mailingListConverter', () => {
  const list = { main: [{ email: 'a@b.co', roles: [DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker] }] };

  it('stores roles as their firebase keys', () => {
    expect(mailingListConverter.toFirestore(list as never)).toEqual({ main: [{ email: 'a@b.co', roles: ['Chairman', 'Speaker'] }] });
  });

  it('round-trips', () => {
    const back = mailingListConverter.fromFirestore(snapshotOf(mailingListConverter.toFirestore(list)), undefined) as any;
    expect(back.main[0].email).toBe('a@b.co');
    expect(back.main[0].roles).toEqual([DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker]);
  });

  it('is null when the document does not exist', () => {
    expect(mailingListConverter.fromFirestore(snapshotOf(undefined), undefined as never)).toBeNull();
  });

  it('reads an unknown role as undefined (this converter is not hardened like the document one)', () => {
    const back = mailingListConverter.fromFirestore(
      snapshotOf({ main: [{ email: 'a@b.co', roles: ['Chairman', 'Retired'] }] }),
      undefined,
    ) as any;
    expect(back.main[0].roles).toEqual([DocumentSpecificIdentity.Chairman, undefined]);
  });
});

describe('the convert* helpers in models.ts', () => {
  it('convertDocumentToFirebase returns a copy and leaves its input alone', () => {
    const doc = makeDocument({ toSpecific: [DocumentSpecificIdentity.Speaker] });
    const out = convertDocumentToFirebase(doc) as any;
    expect(out).not.toBe(doc);
    expect(out.type).toBe('Announcement');
    expect(out.toSpecific).toEqual(['Speaker']);
    expect(doc.type).toBe(DocumentType.Announcement);
    expect(doc.toSpecific).toEqual([DocumentSpecificIdentity.Speaker]);
  });

  it('convertContentToFirebase stores the type key and only the optional fields that are set', () => {
    expect(convertContentToFirebase(makeClause())).toEqual({
      title: '第 1 條',
      type: 'Clause',
      index: 1,
      content: '本法依憲章制訂之。',
      subtitle: '依據',
    });
    expect(convertContentToFirebase(makeClause({ deleted: true, frozenBy: 'x', resolutionUrls: [{ title: 't', url: 'u' }], subtitle: '' }))).toEqual({
      title: '第 1 條',
      type: 'Clause',
      index: 1,
      content: '本法依憲章制訂之。',
      subtitle: '',
      deleted: true,
      frozenBy: 'x',
      resolutionUrls: [{ title: 't', url: 'u' }],
    });
  });

  it('convertContentFromFirebase restores the type instance and a real boolean for deleted', () => {
    const content = convertContentFromFirebase({ title: 't', type: 'SpecialClause', index: 1, deleted: undefined });
    expect(content.type).toBe(ContentType.SpecialClause);
    expect(content.deleted).toBe(false);
    expect(convertContentFromFirebase({ type: 'Clause', deleted: true }).deleted).toBe(true);
  });

  it('convertHistoryToFirebase keeps the optional fields only when they are set', () => {
    const amendedAt = new Date('2020-01-01T00:00:00Z');
    expect(convertHistoryToFirebase({ brief: 'b', amendedAt })).toEqual({ brief: 'b', amendedAt });
    expect(convertHistoryToFirebase({ brief: 'b', amendedAt, totalAmendment: true, contentId: 'c', link: 'https://x.test' })).toEqual({
      brief: 'b',
      amendedAt,
      totalAmendment: true,
      contentId: 'c',
      link: 'https://x.test',
    });
  });

  it('convertMailingListEntryToFirebase stores roles as keys', () => {
    expect(convertMailingListEntryToFirebase({ email: 'a@b.co', roles: [DocumentSpecificIdentity.Speaker] })).toEqual({
      email: 'a@b.co',
      roles: ['Speaker'],
    });
  });
});

// What the document history dialog calls on a snapshot a Cloud Function sent, and documentConverter.fromFirestore on one Firestore sent.
describe('hydrateDocument', () => {
  const snapshot = (over: Record<string, unknown> = {}) => ({
    idPrefix: '建班主公字',
    idNumber: '0801001',
    subject: '公告事項',
    fromSpecific: 'Chairman',
    toSpecific: ['Speaker'],
    type: 'Announcement',
    confidentiality: 'Confidential',
    viewers: ['ExecutiveDepartment'],
    secretarySpecific: 'StudentCouncilSecretary',
    createdAt: '2025-09-01T00:00:00.000Z',
    publishedAt: 1756771200000,
    ...over,
  });
  // A history snapshot's dates arrive as JSON (an ISO string or a number), and a Timestamp is read too.
  const lenient = (t: any): Date | null => (t && typeof t.toMillis === 'function' ? new Date(t.toMillis()) : t ? new Date(t) : null);

  it('turns the keys into the enum instances', () => {
    const doc = hydrateDocument(snapshot(), lenient) as Record<string, any>;
    expect(doc['fromSpecific']).toBe(DocumentSpecificIdentity.Chairman);
    expect(doc['toSpecific']).toEqual([DocumentSpecificIdentity.Speaker]);
    expect(doc['type']).toBe(DocumentType.Announcement);
    expect(doc['confidentiality']).toBe(DocumentConfidentiality.Confidential);
    expect(doc['viewers']).toEqual([DocumentSpecificIdentity.ExecutiveDepartment]);
    expect(doc['secretarySpecific']).toBe(DocumentSpecificIdentity.StudentCouncilSecretary);
  });

  it('reads the dates the way it is told to: a Timestamp by default, JSON dates with a lenient reader', () => {
    const json = hydrateDocument(snapshot(), lenient) as Record<string, any>;
    expect(json['createdAt']).toEqual(new Date('2025-09-01T00:00:00.000Z'));
    expect(json['publishedAt']).toEqual(new Date(1756771200000));
    expect(json['declassifyAt']).toBeNull();

    // The default reader knows only Timestamps, which is what keeps a malformed stored date from becoming a plausible one.
    const strict = hydrateDocument(snapshot()) as Record<string, any>;
    expect(strict['createdAt']).toEqual(new Date(0));
    expect(strict['publishedAt']).toBeNull();
    const stamped = hydrateDocument(snapshot({ createdAt: Timestamp.fromDate(new Date('2025-09-01T00:00:00Z')) })) as Record<string, any>;
    expect(stamped['createdAt']).toEqual(new Date('2025-09-01T00:00:00Z'));
  });

  it('is as defensive as the converter: nothing registered, nothing assumed', () => {
    const doc = hydrateDocument(
      snapshot({ fromSpecific: 'constructor', type: { toString: 1 }, toSpecific: 'Speaker', viewers: null, idPrefix: { toString: 1 }, subject: { a: 1 } }),
      lenient,
    ) as Record<string, any>;
    expect(doc['fromSpecific']).toBeUndefined();
    expect(doc['type']).toBeUndefined();
    expect(doc['toSpecific']).toEqual([]);
    expect(doc['viewers']).toEqual([]);
    expect(doc['idPrefix']).toBe('');
    expect(doc['subject']).toBe('');
  });

  it('attaches getFullId, written with nothing but this so a serialized store can carry it', () => {
    const doc = hydrateDocument(snapshot(), lenient);
    expect(doc.getFullId()).toBe('建班主公字第0801001號');
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- evaluating the function's source in a bare scope, as the browser does
    const revived = new Function(`return (${doc.getFullId.toString()})`)() as (this: unknown) => string;
    expect(revived.call({ idPrefix: 'X', idNumber: '9' })).toBe('X第9號');
  });

  it('works on the object it is given, and returns it', () => {
    const data = snapshot();
    expect(hydrateDocument(data, lenient)).toBe(data);
  });

  it('is what documentConverter.fromFirestore makes of a snapshot', () => {
    // Built twice: both of them work on the object they are handed.
    const stored = () => snapshot({ createdAt: Timestamp.fromDate(new Date('2025-09-01T00:00:00Z')), publishedAt: null });
    const viaConverter = fromFirestore(stored())!;
    const direct = hydrateDocument(stored()) as Record<string, any>;
    const { id: _id, ...converted } = viaConverter;
    expect(Object.keys(converted).sort()).toEqual(Object.keys(direct).sort());
    expect(JSON.stringify(converted)).toBe(JSON.stringify(direct));
  });
});
