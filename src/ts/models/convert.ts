import { ContentType } from './legislation-enums';
import type { Document, LegislationContent, LegislationHistory, MailingListEntry } from './types';

// Returns a shallow copy: this runs inside documentConverter.toFirestore on whatever object was
// handed to setDoc, which is usually the live reactive document still bound to an open dialog.
// Downgrading its enum instances to their `firebase` strings in place used to re-render that
// dialog mid-save against `'Speaker'.generic.firebase` and crash it.
export function convertDocumentToFirebase(data: Document) {
  const converted = { ...data } as any;
  converted.confidentiality = data.confidentiality.firebase;
  converted.fromSpecific = data.fromSpecific.firebase;
  converted.toSpecific = data.toSpecific.map((toSpecific) => toSpecific.firebase);
  if (data.secretarySpecific) converted.secretarySpecific = data.secretarySpecific.firebase;
  converted.type = data.type.firebase;
  converted.ccSpecific = data.ccSpecific.map((ccSpecific) => ccSpecific.firebase);
  if (data.viewers) converted.viewers = data.viewers.map((viewer) => viewer.firebase);
  return converted as Document;
}

export function convertContentToFirebase(data: LegislationContent) {
  const content = {
    title: data.title,
    type: data.type.firebase,
    index: data.index,
  } as any;
  if (data.content !== undefined) content.content = data.content;
  if (data.subtitle !== undefined) content.subtitle = data.subtitle;
  if (data.deleted) content.deleted = data.deleted; // this saves storage space, as most content is not deleted
  if (data.frozenBy !== undefined) content.frozenBy = data.frozenBy;
  if (data.resolutionUrls !== undefined) content.resolutionUrls = data.resolutionUrls;
  return content;
}

export function convertHistoryToFirebase(data: LegislationHistory) {
  const history = {
    brief: data.brief,
    amendedAt: data.amendedAt,
  } as any;
  if (data.totalAmendment) history.totalAmendment = data.totalAmendment;
  if (data.contentId) history.contentId = data.contentId;
  if (data.link) history.link = data.link;
  return history;
}

export function convertContentFromFirebase(data: any) {
  const content = { ...data } as LegislationContent;
  content.type = ContentType.VALUES[data.type as keyof typeof ContentType.VALUES];
  content.deleted = !!data.deleted;
  return content;
}

export function convertMailingListEntryToFirebase(data: MailingListEntry) {
  return {
    email: data.email,
    roles: data.roles.map((role) => role.firebase),
  };
}
