import * as models from 'src/ts/models.ts';
import { DocumentConfidentiality, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { generateDocumentIdNumber } from 'src/ts/utils.ts';
import { formatDocumentId, getCurrentReign } from 'src/ts/shared-utils.ts';
import { meetingNoticeTemplate, meetingRecordTemplate } from 'src/ts/template.ts';
import { doc, setDoc } from 'firebase/firestore';
import { loggedInUser } from 'src/ts/auth.ts';

// Editor-attribution stamp spread into every document write. firestore.rules enforces that
// lastEditedBy matches the caller, so the server-side history trigger can trust it.
export function stamp(): { lastEditedBy: models.DocumentEditor; lastEditedAt: Date } {
  return {
    lastEditedBy: {
      email: loggedInUser.value?.email ?? null,
      uid: loggedInUser.value?.uid ?? null,
      name: loggedInUser.value?.displayName ?? null,
    },
    lastEditedAt: new Date(),
  };
}

export function getEmptyDocument() {
  const adding = {} as models.Document;
  adding.type = models.DocumentType.Advisory;
  adding.reign = getCurrentReign();
  adding.fromSpecific = DocumentSpecificIdentity.Speaker;
  adding.toSpecific = [DocumentSpecificIdentity.StudentCouncilRepresentative];
  adding.toOther = [];
  adding.ccSpecific = [DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.ViceChairman, DocumentSpecificIdentity.JudicialCommitteeMember];
  adding.ccOther = [];
  adding.subject = '';
  adding.content = '';
  adding.attachments = [];
  adding.createdAt = new Date();
  adding.confidentiality = DocumentConfidentiality.Public;
  adding.viewers = [];
  adding.viewerEmails = [];
  adding.editorRoles = [];
  adding.editorEmails = [];
  adding.managerRoles = [];
  adding.managerEmails = [];
  adding.declassifyAt = null;
  adding.authorEmail = loggedInUser.value?.email || undefined;
  adding.read = [];
  adding.published = false;
  return adding;
}

export async function create(adding: models.Document, template = true) {
  if (adding.type.judicialCommitteeOnly) {
    if (adding.type.firebase == DocumentType.JudicialCommitteeExplanation.firebase) {
      adding.idPrefix = adding.type.prefix + '字';
    } else if (adding.type.firebase == DocumentType.CourtProsecutions.firebase) {
      adding.idPrefix = adding.fromSpecific.prefix + '字';
    } else {
      adding.idPrefix = adding.fromSpecific.prefix + adding.type.prefix + '字';
    }
  } else {
    adding.idPrefix = adding.fromSpecific.generic.prefix + adding.fromSpecific.prefix + adding.type.prefix + '字';
  }
  adding.createdAt = new Date();
  adding.publishedAt = null;
  // The document may have been started before Auth had restored the session (起草公文 pressed right after a page load), and firestore.rules
  // refuses a create without the caller's own address as author.
  adding.authorEmail ||= loggedInUser.value?.email || undefined;
  switch (adding.type.firebase) {
    case models.DocumentType.MeetingNotice.firebase:
      if (template) adding.content = meetingNoticeTemplate();
      break;
    case models.DocumentType.Record.firebase:
      adding.toSpecific = [];
      adding.toOther = [];
      adding.ccSpecific = [];
      adding.ccOther = [];
      adding.confidentiality = DocumentConfidentiality.Public;
      if (template) adding.content = meetingRecordTemplate();
      break;
    case models.DocumentType.Order.firebase:
    case models.DocumentType.Announcement.firebase:
    case models.DocumentType.JudicialCommitteeExplanation.firebase:
    case models.DocumentType.JudicialCommitteeDecision.firebase:
      adding.toSpecific = [];
      adding.toOther = [];
      adding.ccSpecific = [];
      adding.ccOther = [];
      adding.confidentiality = DocumentConfidentiality.Public;
      break;
  }
  if (!adding.idNumber) adding.idNumber = await generateDocumentIdNumber(adding.fromSpecific, adding.type);
  Object.assign(adding, stamp());
  const id = formatDocumentId(adding.idPrefix, adding.idNumber);
  await setDoc(doc(documentsCollection(), id), adding);
  return id;
}
