import { Timestamp } from 'firebase/firestore';
import type { Document, Legislation, LegislationContent } from 'src/ts/models.ts';
import { ContentType, DocumentConfidentiality, DocumentSpecificIdentity, DocumentType, LegislationCategory } from 'src/ts/models.ts';

/** A complete, valid 公文 as the app holds it (enum instances, Dates, getFullId()). Override what a test cares about. */
export function makeDocument(over: Partial<Document> = {}): Document {
  return {
    idPrefix: '建班主公字',
    idNumber: '0801001',
    reign: '80-1',
    subject: '公告事項',
    fromSpecific: DocumentSpecificIdentity.Chairman,
    toSpecific: [],
    toOther: [],
    type: DocumentType.Announcement,
    content: '<p>內容 <b>粗體</b></p>',
    createdAt: new Date('2025-09-01T00:00:00Z'),
    publishedAt: new Date('2025-09-02T00:00:00Z'),
    attachments: [],
    ccSpecific: [],
    ccOther: [],
    confidentiality: DocumentConfidentiality.Public,
    read: [],
    published: true,
    plaintiff: '',
    Defendant: '',
    AbsentMeeting1: '',
    AbsentMeeting2: '',
    AbsentMeeting3: '',
    getFullId() {
      return `${this.idPrefix}第${this.idNumber}號`;
    },
    ...over,
  };
}

export function makeClause(over: Partial<LegislationContent> = {}): LegislationContent {
  return {
    title: '第 1 條',
    subtitle: '依據',
    content: '本法依憲章制訂之。',
    deleted: false,
    type: ContentType.Clause,
    index: 1,
    ...over,
  };
}

export function makeLegislation(over: Partial<Legislation> = {}): Legislation {
  return {
    category: LegislationCategory.Chairman,
    content: [makeClause()],
    createdAt: new Date('2020-01-01T00:00:00Z'),
    name: '主席副主席就職條例',
    history: [],
    ...over,
  };
}

/** What Firestore would hand back for a value that was written: every Date becomes a Timestamp, recursively. */
export function asStored<T>(value: T): T {
  if (value instanceof Date) return Timestamp.fromDate(value) as unknown as T;
  if (Array.isArray(value)) return value.map(asStored) as unknown as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, asStored(entry)])) as T;
  }
  return value;
}

/** The part of a Firestore document snapshot that vuefire's converter and ours read. */
export function snapshotOf(data: Record<string, unknown> | undefined, id = 'doc-id') {
  return { exists: () => data !== undefined, data: () => data, id } as never;
}
