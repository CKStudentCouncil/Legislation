import { firestoreDefaultConverter, useDocument, useFirestore } from 'vuefire';
import type { Firestore, FirestoreDataConverter } from 'firebase/firestore';
import { collection, disableNetwork, doc, enableNetwork, getFirestore, Timestamp } from 'firebase/firestore';
import type { Document, Legislation, MailingList } from './models.ts';
import {
  convertContentFromFirebase,
  convertContentToFirebase,
  convertHistoryToFirebase,
  convertDocumentToFirebase,
  DocumentConfidentiality,
  DocumentSpecificIdentity,
  DocumentType,
  LegislationCategory,
  LegislationType,
} from './models.ts';
import { hasOwn } from './shared-utils.ts';
import { offerHeldConnection } from './held-connection.ts';

// Everything that reads Firestore in the browser comes through this module, so this is where its connection is offered to printing.
offerHeldConnection({
  drop: () => disableNetwork(getFirestore()),
  restore: () => enableNetwork(getFirestore()),
});

// A stored document is whatever its author wrote — firestore.rules do not constrain its shape — so fromFirestore must not assume it. A throw
// here escapes DocumentSnapshot.data() and fails every list built from it, so one bad record would take down the whole page (and the SSR
// render of /document). Anything that is not the shape the Document interface promises degrades instead: arrays to [], dates to null,
// unregistered enum keys to undefined.
function toDate(value: any): Date | null {
  return typeof value?.toMillis === 'function' ? new Date(value.toMillis()) : null;
}

// Only registered keys resolve. VALUES[key] would stringify a non-string key (which throws for a stored map such as { toString: 1 }) and
// would reach Object.prototype for a key such as 'constructor', a native function that the SSR state serializer then refuses.
function lookup<T>(values: Record<string, T>, key: unknown): T | undefined {
  return typeof key === 'string' && hasOwn(values, key) ? values[key] : undefined;
}

function lookupAll<T>(values: Record<string, T>, keys: unknown): (T | undefined)[] {
  return Array.isArray(keys) ? keys.map((key) => lookup(values, key)) : [];
}

/**
 * A stored document's fields turned into the app's (enum keys into their instances, dates into `Date`s, `getFullId` attached), as defensively
 * as the comment at the top of this file says. Mutates and returns `data`. `readDate` says how a stored date is read: Firestore's own Timestamps
 * by default, which is what a snapshot holds; a document history snapshot has been through JSON on its way from a Cloud Function, so its dates
 * are strings or numbers (see DocumentHistoryDialog).
 */
export function hydrateDocument(data: Record<string, any>, readDate: (value: unknown) => Date | null = toDate): Document {
  // getFullId(), the list's row key and the page meta all concatenate these, and a stored map such as { toString: 1 } throws when stringified.
  for (const key of ['idPrefix', 'idNumber', 'subject']) {
    if (typeof data[key] === 'object' && data[key] !== null) data[key] = '';
  }
  // No date to read: an epoch date keeps the record listable (and always a valid Date) rather than failing the query.
  data.createdAt = readDate(data.createdAt) ?? new Date(0);
  data.publishedAt = readDate(data.publishedAt);
  data.declassifyAt = readDate(data.declassifyAt);
  data.meetingTime = readDate(data.meetingTime);
  data.confidentiality = lookup(DocumentConfidentiality.VALUES, data.confidentiality);
  data.fromSpecific = lookup(DocumentSpecificIdentity.VALUES, data.fromSpecific);
  data.toSpecific = lookupAll(DocumentSpecificIdentity.VALUES, data.toSpecific);
  data.type = lookup(DocumentType.VALUES, data.type);
  data.ccSpecific = lookupAll(DocumentSpecificIdentity.VALUES, data.ccSpecific);
  data.viewers = lookupAll(DocumentSpecificIdentity.VALUES, data.viewers);
  data.viewerEmails = data.viewerEmails ?? [];
  data.editorRoles = data.editorRoles ?? [];
  data.editorEmails = data.editorEmails ?? [];
  data.managerRoles = data.managerRoles ?? [];
  data.managerEmails = data.managerEmails ?? [];
  data.lastEditedAt = readDate(data.lastEditedAt);
  data.secretarySpecific = data.secretarySpecific ? lookup(DocumentSpecificIdentity.VALUES, data.secretarySpecific) : null;
  // Deliberately not formatDocumentId(): the document ends up in the SSR store, which Quasar serializes with this function's *source text*,
  // and the browser evaluates that in the global scope. It may use only `this`; a call to an import would be a ReferenceError there.
  data.getFullId = function () {
    return `${this.idPrefix}第${this.idNumber}號`;
  };
  return data as unknown as Document;
}

export const documentConverter: FirestoreDataConverter<Document | null> = {
  toFirestore(docData: Document) {
    const data = firestoreDefaultConverter.toFirestore(convertDocumentToFirebase(docData) as any);
    delete data.getFullId;
    if (!data.location) delete data.location;
    if (!data.fromName) delete data.fromName;
    if (!data.secretarySpecific) delete data.secretarySpecific;
    if (!data.secretaryName) delete data.secretaryName;
    // Never left out, only null. The document list sorts on publishedAt, and Firestore drops a document that lacks the field from an
    // orderBy result altogether, while a null is an ordinary value that sorts (first ascending, last descending) and is still listed.
    // A draft therefore stores null, and so does a published document that somehow has no date.
    data.publishedAt = data.published && data.publishedAt ? data.publishedAt : null;
    if (!data.meetingTime) delete data.meetingTime;
    if (!data.prosecutionId) delete data.prosecutionId;
    if (!data.declassifyAt) delete data.declassifyAt;
    else data.declassifyAt = Timestamp.fromDate(data.declassifyAt) as any;
    if (!data.authorEmail) delete data.authorEmail;
    if (!data.viewerEmails?.length) delete data.viewerEmails;
    if (!data.editorRoles?.length) delete data.editorRoles;
    if (!data.editorEmails?.length) delete data.editorEmails;
    if (!data.managerRoles?.length) delete data.managerRoles;
    if (!data.managerEmails?.length) delete data.managerEmails;
    if (!data.lastEditedBy) delete data.lastEditedBy;
    if (!data.lastEditedAt) delete data.lastEditedAt;
    else data.lastEditedAt = Timestamp.fromDate(data.lastEditedAt) as any;
    return data;
  },
  fromFirestore(snapshot, options) {
    const data = firestoreDefaultConverter.fromFirestore(snapshot, options);
    return data ? hydrateDocument(data) : null;
  },
};

// `db` is for code that runs after an await, where vuefire's useFirestore() no longer finds a component to read the app from: see firestoreDb().
export function documentsCollection(db: Firestore = useFirestore()) {
  return collection(db, 'documents').withConverter(documentConverter);
}

export const legislationConverter: FirestoreDataConverter<Legislation | null> = {
  toFirestore(legislation: Legislation) {
    const data: any = {
      category: legislation.category.firebase,
      content: legislation.content.map(convertContentToFirebase).sort((a, b) => a.index - b.index),
      createdAt: Timestamp.fromDate(legislation.createdAt),
      name: legislation.name,
      history: legislation.history.map((history) => {
        const mapped = convertHistoryToFirebase(history);
        mapped.amendedAt = Timestamp.fromDate(mapped.amendedAt) as any;
        return mapped;
      }),
      // A copy, so saving a law leaves the caller's own addendum (and its Date) as it was.
      addendum: legislation.addendum?.map((addendum) => ({ ...addendum, createdAt: Timestamp.fromDate(addendum.createdAt) as any })),
      attachments: legislation.attachments,
    };
    if (legislation.preface) data.preface = legislation.preface;
    if (legislation.frozenBy) data.frozenBy = legislation.frozenBy;
    if (legislation.resolutionUrls?.length) {
      data.resolutionUrls = legislation.resolutionUrls;
    } else {
      delete data.resolutionUrls;
    }
    return firestoreDefaultConverter.toFirestore(data);
  },
  fromFirestore(snapshot: any): Legislation {
    const data = firestoreDefaultConverter.fromFirestore(snapshot) as any;
    if (!data) return data;
    data.category = LegislationCategory.VALUES[data.category as keyof typeof LegislationCategory.VALUES] as any;
    data.content = data.content.map(convertContentFromFirebase).sort((a: any, b: any) => a.index - b.index);
    data.createdAt = data.createdAt.toDate();
    data.type = LegislationType.VALUES[data.type as keyof typeof LegislationType.VALUES];
    data.history = data.history.map((history: any) => {
      history.amendedAt = history.amendedAt.toDate();
      history.totalAmendment = !!history.totalAmendment;
      return history;
    });
    data.addendum = data.addendum?.map((addendum: any) => {
      addendum.createdAt = addendum.createdAt.toDate();
      return addendum;
    });
    return data;
  },
};

export function legislationCollection(db: Firestore = useFirestore()) {
  return collection(db, 'legislation').withConverter(legislationConverter);
}

export function legislationDocument(id: string, db: Firestore = useFirestore()) {
  return doc(legislationCollection(db), id).withConverter(legislationConverter);
}

export function historyContentDocument(legislationId: string, contentDocId: string) {
  return doc(useFirestore(), 'legislation', legislationId, 'historyContent', contentDocId);
}

export function useLegislation(id: string) {
  return useDocument(legislationDocument(id));
}

export const mailingListConverter: FirestoreDataConverter<MailingList | null> = {
  toFirestore(mailingList: MailingList) {
    const data: any = {
      main: mailingList.main.map((entry) => ({
        email: entry.email,
        roles: entry.roles.map((role) => role.firebase),
      })),
    };
    return firestoreDefaultConverter.toFirestore(data);
  },
  fromFirestore(snapshot, options) {
    const data = firestoreDefaultConverter.fromFirestore(snapshot, options) as any;
    if (!data) return null;
    data.main = data.main.map((entry: any) => ({
      email: entry.email,
      roles: entry.roles.map((identity: any) => DocumentSpecificIdentity.VALUES[identity]),
    }));
    return data as MailingList;
  },
};

export function settingsCollection() {
  return collection(useFirestore(), 'settings');
}

export function mailingListDoc() {
  return doc(settingsCollection(), 'mailingList').withConverter(mailingListConverter);
}

export function useMailingList() {
  return useDocument(mailingListDoc());
}
