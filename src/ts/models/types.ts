import type { ContentType, LegislationCategory } from './legislation-enums';
import type { DocumentConfidentiality, DocumentSpecificIdentity, DocumentType } from './document-enums';

export interface Legislation {
  preface?: string;
  category: LegislationCategory;
  content: LegislationContent[];
  createdAt: Date;
  name: string;
  history: LegislationHistory[];
  addendum?: Addendum[];
  attachments?: Attachment[];
  frozenBy?: string;
  resolutionUrls?: ResolutionUrl[];
}

export interface Document {
  idNumber: string; //e.g. 07620000001，1.公文之文號,由十二碼組成,前三碼為屆次,第四碼為期間次,第五碼為部門碼,第六、七碼為機關碼,第八碼為該公文類型,後四碼為流水號。
  idPrefix: string; //e.g. 建班主公字
  reign: string; //e.g. 79-1
  subject: string;
  location?: string;
  fromSpecific: DocumentSpecificIdentity;
  fromName?: string;
  secretarySpecific?: DocumentSpecificIdentity;
  secretaryName?: string;
  toSpecific: DocumentSpecificIdentity[];
  toOther: string[];
  type: DocumentType;
  content: string;
  createdAt: Date;
  attachments: Attachment[];
  ccSpecific: DocumentSpecificIdentity[];
  ccOther: string[];
  confidentiality: DocumentConfidentiality;
  viewers?: DocumentSpecificIdentity[]; // viewer tier by role (also gates confidential read)
  viewerEmails?: string[]; // viewer tier by email
  editorRoles?: string[]; // editor tier by role (DocumentSpecificIdentity.firebase strings)
  editorEmails?: string[]; // editor tier by email
  managerRoles?: string[]; // manager tier by role (DocumentSpecificIdentity.firebase strings)
  managerEmails?: string[]; // manager tier by email
  declassifyAt?: Date | null;
  authorEmail?: string;
  lastEditedBy?: DocumentEditor; // who last wrote this doc (validated by rules, trusted by history trigger)
  lastEditedAt?: Date | null;
  read: string[];
  published: boolean;
  publishedAt?: Date | null;
  meetingTime?: Date | null;
  // The 公文字號 this document had before it was last renamed, for the version history. Written only by 編輯公文字號.
  renamedFrom?: string;
  // The thread this judicial document belongs to: the first-instance case number (確字第…號), or the ID of the document it follows (a 啟字
  // or 上字 in older documents). It is a key rather than a link: no `/`, no query string.
  prosecutionId?: string;
  // Where following prosecutionId from this document ends: the key the whole thread is filed under, whichever kind of key its documents
  // point at. Maintained only by the threadLawsuit Cloud Function (functions/src/lawsuits.ts); the app reads it and never writes it.
  lawsuitRoot?: string;
  plaintiff: string;
  Defendant: string;
  AbsentMeeting1: string;
  AbsentMeeting2: string;
  AbsentMeeting3: string;

  getFullId(): string;
}

export interface DocumentEditor {
  email: string | null;
  uid: string | null;
  name: string | null;
}

export interface LegislationHistory {
  contentId?: string;
  brief: string;
  amendedAt: Date;
  link?: string;
  totalAmendment?: boolean;
}

export interface ResolutionUrl {
  title: string;
  url: string;
}

export interface LegislationContent {
  content?: string; // null if type is ContentType.Chapter
  deleted: boolean; // null in firebase if not deleted
  frozenBy?: string; // null if not frozen
  subtitle: string;
  title: string;
  type: ContentType;
  index: number;
  resolutionUrls?: ResolutionUrl[]; // only for Clause and SpecialClause
}

export interface Addendum {
  content: string[];
  createdAt: Date;
}

export interface Attachment {
  urls: string[];
  description: string;
}

export interface User {
  uid: string;
  name: string;
  email: string;
  roles: string[];
}

export interface MailingList {
  main: MailingListEntry[];
}

export interface MailingListEntry {
  email: string;
  roles: DocumentSpecificIdentity[];
}
