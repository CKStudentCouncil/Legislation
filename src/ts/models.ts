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

// One archived version of a document, stored at documents/{docId}/history/{versionId}.
// Written only by the recordDocumentHistory Cloud Function trigger (Admin SDK).
export interface DocumentHistoryEntry {
  versionId: string;
  snapshot: Record<string, unknown>; // full post-write Firestore doc data (firebase format)
  editedAt: Date;
  editedBy: DocumentEditor;
  changeType: 'create' | 'update' | 'revert';
  parentVersionId?: string;
}

export interface indictment {
  plaintiff: string;
  Defendant: string;
  AbsentMeeting1: string;
  AbsentMeeting2: string;
  AbsentMeeting3: string;
  publushAt: Date;
}

export interface MailingList {
  email: string;
  identities: DocumentSpecificIdentity[];
}

export class DocumentConfidentiality {
  static Public = new DocumentConfidentiality('Public', '公開');
  static Confidential = new DocumentConfidentiality('Confidential', '保密');
  static VALUES = {
    Public: DocumentConfidentiality.Public,
    Confidential: DocumentConfidentiality.Confidential,
  } as Record<string, DocumentConfidentiality>;

  constructor(
    public firebase: string,
    public translation: string,
  ) {}
}

export class DocumentGeneralIdentity {
  // `icon` mirrors the matching LegislationCategory's icon so a role can be shown with its
  // department's (category's) icon wherever roles are listed.
  static Chairman = new DocumentGeneralIdentity('Chairman', '主席', '建班主', '0', 'settings_accessibility');
  static ViceChairman = new DocumentGeneralIdentity('ViceChairman', '副主席', '建班副主', '4', 'settings_accessibility');
  static ExecutiveDepartment = new DocumentGeneralIdentity('ExecutiveDepartment', '行政部門', '建班政', '1', 'construction');
  static StudentCouncil = new DocumentGeneralIdentity('StudentCouncil', '班代大會', '建班立', '2', 'groups');
  static JudicialCommittee = new DocumentGeneralIdentity('JudicialCommittee', '評議委員會', '建班評', '3', 'gavel');
  static SpecialCommittee = new DocumentGeneralIdentity('SpecialCommittee', '特殊時期會務委員會', '建班特委', '4', 'emergency');
  static VALUES = {
    Chairman: DocumentGeneralIdentity.Chairman,
    ViceChairman: DocumentGeneralIdentity.ViceChairman,
    ExecutiveDepartment: DocumentGeneralIdentity.ExecutiveDepartment,
    StudentCouncil: DocumentGeneralIdentity.StudentCouncil,
    JudicialCommittee: DocumentGeneralIdentity.JudicialCommittee,
    SpecialCommittee: DocumentGeneralIdentity.SpecialCommittee,
  } as Record<string, DocumentGeneralIdentity>;

  constructor(
    public firebase: string,
    public translation: string,
    public prefix: string,
    public code: string,
    public icon: string = 'badge',
  ) {}
}

export class DocumentSpecificIdentity {
  static Chairman = new DocumentSpecificIdentity('Chairman', '主席', '', '00', DocumentGeneralIdentity.Chairman);
  static ViceChairman = new DocumentSpecificIdentity('ViceChairman', '副主席', '', '00', DocumentGeneralIdentity.ViceChairman);
  // Student Council
  static Speaker = new DocumentSpecificIdentity('Speaker', '議長', '議', '00', DocumentGeneralIdentity.StudentCouncil);
  static DeputySpeaker = new DocumentSpecificIdentity('DeputySpeaker', '副議長', '副議', '07', DocumentGeneralIdentity.StudentCouncil);
  static StudentCouncil = new DocumentSpecificIdentity('StudentCouncil', '班代大會', '', '10', DocumentGeneralIdentity.StudentCouncil, '議長');
  static StudentCouncilSecretary = new DocumentSpecificIdentity(
    'StudentCouncilSecretary',
    '班代大會秘書',
    '秘',
    '09',
    DocumentGeneralIdentity.StudentCouncil,
  );
  static DisciplinaryCommittee = new DocumentSpecificIdentity(
    'DisciplinaryCommittee',
    '紀律委員會',
    '紀',
    '04',
    DocumentGeneralIdentity.StudentCouncil,
    '紀律委員會召集委員',
  );
  static FinancialCommittee = new DocumentSpecificIdentity(
    'FinancialCommittee',
    '財政委員會',
    '財',
    '01',
    DocumentGeneralIdentity.StudentCouncil,
    '財政委員會召集委員',
  );
  static LegislationCommittee = new DocumentSpecificIdentity(
    'LegislationCommittee',
    '法制委員會',
    '法',
    '02',
    DocumentGeneralIdentity.StudentCouncil,
    '法制委員會召集委員',
  );
  static ExecutiveCommittee = new DocumentSpecificIdentity(
    'ExecutiveCommittee',
    '行政委員會',
    '行',
    '06',
    DocumentGeneralIdentity.StudentCouncil,
    '行政委員會召集委員',
  );
  static ExecutiveCommitteeConsultant = new DocumentSpecificIdentity(
    'ExecutiveCommitteeConsultant',
    '行政委員會諮詢委員',
    '行',
    '06',
    DocumentGeneralIdentity.StudentCouncil,
    undefined,
    DocumentSpecificIdentity.ExecutiveCommittee,
  );
  static InvestigationCommittee = new DocumentSpecificIdentity(
    'InvestigationCommittee',
    '調查委員會',
    '調',
    '03',
    DocumentGeneralIdentity.StudentCouncil,
    '調查委員會召集委員',
  );
  static ElectionSupervisionCommittee = new DocumentSpecificIdentity(
    'ElectionSupervisionCommittee',
    '選舉監督委員會',
    '選',
    '05',
    DocumentGeneralIdentity.StudentCouncil,
    '選舉監督委員會召集委員',
  );
  static StudentCouncilRepresentative = new DocumentSpecificIdentity(
    'StudentCouncilRepresentative',
    '班級代表',
    '班代',
    '08',
    DocumentGeneralIdentity.StudentCouncil,
  );
  static StudentCouncilPoliticalGroup = new DocumentSpecificIdentity(
    'StudentCouncilPoliticalGroup',
    '班代大會政團',
    '政團',
    '10',
    DocumentGeneralIdentity.StudentCouncil,
  );
  // Executive Department
  static ExecutiveDepartment = new DocumentSpecificIdentity(
    'ExecutiveDepartment',
    '行政部門',
    '行',
    '00',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '主席',
  );
  static StudentRightsDivision = new DocumentSpecificIdentity(
    'StudentRightsDivision',
    '學生權益股',
    '權',
    '01',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '學生權益股股長',
  );
  static PublicRelationsDivision = new DocumentSpecificIdentity(
    'PublicRelationsDivision',
    '公共關係股',
    '關',
    '02',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '公共關係股股長',
  );
  static ServiceDivision = new DocumentSpecificIdentity(
    'ServiceDivision',
    '服務股',
    '服',
    '03',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '服務股股長',
  );
  static EventsDivision = new DocumentSpecificIdentity(
    'EventsDivision',
    '活動股',
    '活',
    '04',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '活動股股長',
  );
  static DocumentationDivision = new DocumentSpecificIdentity(
    'DocumentationDivision',
    '文宣股',
    '文',
    '05',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '文宣股股長',
  );
  static GeneralAffairsDivision = new DocumentSpecificIdentity(
    'GeneralAffairsDivision',
    '總務股',
    '總',
    '06',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '總務股股長',
  );
  static InfoTechDivision = new DocumentSpecificIdentity(
    'InfoTechDivision',
    '資訊股',
    '資',
    '08',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '資訊股股長',
  );
  static ExecutiveSecretary = new DocumentSpecificIdentity(
    'ExecutiveSecretary',
    '行政祕書',
    '行秘',
    '09',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '行政祕書',
  );
  static ElectoralCommission = new DocumentSpecificIdentity(
    'ElectoralCommission',
    '選舉委員會',
    '選舉',
    '07',
    DocumentGeneralIdentity.ExecutiveDepartment,
    '選舉委員會主任委員',
  );
  static ElectoralCommitteeChairman = new DocumentSpecificIdentity(
    'ElectoralCommitteeChairman',
    '選舉委員會主任委員',
    '選舉',
    '07',
    DocumentGeneralIdentity.ExecutiveDepartment,
    undefined,
    DocumentSpecificIdentity.ElectoralCommission,
  );
  static ElectoralCommitteeViceChairman = new DocumentSpecificIdentity(
    'ElectoralCommitteeViceChairman',
    '選舉委員會副主任委員',
    '選舉',
    '07',
    DocumentGeneralIdentity.ExecutiveDepartment,
    undefined,
    DocumentSpecificIdentity.ElectoralCommission,
  );
  static ElectoralCommitteeMember = new DocumentSpecificIdentity(
    'ElectoralCommitteeMember',
    '選舉委員',
    '選舉',
    '07',
    DocumentGeneralIdentity.ExecutiveDepartment,
    undefined,
    DocumentSpecificIdentity.ElectoralCommission,
  );
  // Judicial Committee
  static JudicialCommitteeChairman = new DocumentSpecificIdentity(
    'JudicialCommitteeChairman',
    '評議委員會主任委員',
    '',
    '01',
    DocumentGeneralIdentity.JudicialCommittee,
  );
  static JudicialCommitteeViceChairman = new DocumentSpecificIdentity(
    'JudicialCommitteeViceChairman',
    '評議委員會副主任委員',
    '',
    '02',
    DocumentGeneralIdentity.JudicialCommittee,
    undefined,
  );
  static JudicialCommittee = new DocumentSpecificIdentity(
    'JudicialCommittee',
    '評議委員會',
    '',
    '00',
    DocumentGeneralIdentity.JudicialCommittee,
    '評議委員會主任委員',
  );
  static JudicialCommitteeMember = new DocumentSpecificIdentity(
    'JudicialCommitteeMember',
    '評議委員',
    '',
    '03',
    DocumentGeneralIdentity.JudicialCommittee,
    undefined,
  );
  static JudicialConferenceChairman = new DocumentSpecificIdentity(
    'JudicialConferenceChairman',
    '評議委員會議主席',
    '',
    '04',
    DocumentGeneralIdentity.JudicialCommittee,
    undefined,
  );
  static JudicialAssistance = new DocumentSpecificIdentity(
    'JudicialAssistance',
    '司法助理',
    '',
    '10',
    DocumentGeneralIdentity.JudicialCommittee,
    '司法助理',
  );
  static JudicialSecretaryGeneral = new DocumentSpecificIdentity(
    'JudicialSecretaryGeneral',
    '評議委員會秘書長',
    '',
    '11',
    DocumentGeneralIdentity.JudicialCommittee,
    '評議委員會秘書長',
  );
  static GeneralCourt = new DocumentSpecificIdentity('GeneralCourt', '一般法庭', '政', '02', DocumentGeneralIdentity.JudicialCommittee, '審判長');
  static LowerCourt = new DocumentSpecificIdentity('LowerCourt', '初等法庭', '政', '02', DocumentGeneralIdentity.JudicialCommittee, '審判長');
  static SuperiorCourt = new DocumentSpecificIdentity('SuperiorCourt', '高等法庭', '政', '02', DocumentGeneralIdentity.JudicialCommittee, '審判長');
  static ConstitutionalCourt = new DocumentSpecificIdentity(
    'ConstitutionalCourt',
    '憲章法庭',
    '憲',
    '03',
    DocumentGeneralIdentity.JudicialCommittee,
    '審判長',
  );
  static SupremeCourt = new DocumentSpecificIdentity('SupremeCourt', '大法庭', '大', '04', DocumentGeneralIdentity.JudicialCommittee, '審判長');
  static HighCourt = new DocumentSpecificIdentity('HighCourt', '高等法庭', '高', '06', DocumentGeneralIdentity.JudicialCommittee, '審判長');
  static ConstitutionalCensorCourt = new DocumentSpecificIdentity(
    'ConstitutionalCensorCourt',
    '審查庭',
    '審',
    '05',
    DocumentGeneralIdentity.JudicialCommittee,
    '審查委員',
  );
  // specialCommittee
  /*static SpecialCommittee = new DocumentSpecificIdentity(
    'SpecialCommittee',
    '特殊時期會務委員會',
    '特委',
    '00',
    DocumentGeneralIdentity.SpecialCommittee,
    '特殊時期會務委員會主任委員',
  );
  static SpecialCommitteeChairman = new DocumentSpecificIdentity(
    'SpecialCommitteeChairman',
    '特殊時期會務委員會主任委員',
    '特委主',
    '01',
    DocumentGeneralIdentity.SpecialCommittee,
  );
  static SpecialCommitteeExecutiveViceChairman = new DocumentSpecificIdentity(
    'SpecialCommitteeExecutiveViceChairman',
    '特殊時期會務委員會行政副主任委員',
    '特委行副',
    '02',
    DocumentGeneralIdentity.SpecialCommittee,
  );
  static SpecialCommitteeLegislativeViceChairman = new DocumentSpecificIdentity(
    'SpecialCommitteeLegislativeViceChairman',
    '特殊時期會務委員會立法副主任委員',
    '特委立副',
    '03',
    DocumentGeneralIdentity.SpecialCommittee,
  );
  static SpecialCommitteeJudicialViceChairman = new DocumentSpecificIdentity(
    'SpecialCommitteeJudicialViceChairman',
    '特殊時期會務委員會司法副主任委員',
    '特委司副',
    '04',
    DocumentGeneralIdentity.SpecialCommittee,
  );*/

  static Other = new DocumentSpecificIdentity('Other', '其他', '', '99', DocumentGeneralIdentity.StudentCouncil);
  static VALUES = {
    Chairman: DocumentSpecificIdentity.Chairman,
    ViceChairman: DocumentSpecificIdentity.ViceChairman,
    Speaker: DocumentSpecificIdentity.Speaker,
    DeputySpeaker: DocumentSpecificIdentity.DeputySpeaker,
    StudentCouncil: DocumentSpecificIdentity.StudentCouncil,
    StudentCouncilSecretary: DocumentSpecificIdentity.StudentCouncilSecretary,
    DisciplinaryCommittee: DocumentSpecificIdentity.DisciplinaryCommittee,
    FinancialCommittee: DocumentSpecificIdentity.FinancialCommittee,
    LegislationCommittee: DocumentSpecificIdentity.LegislationCommittee,
    ExecutiveCommittee: DocumentSpecificIdentity.ExecutiveCommittee,
    ExecutiveCommitteeConsultant: DocumentSpecificIdentity.ExecutiveCommitteeConsultant,
    InvestigationCommittee: DocumentSpecificIdentity.InvestigationCommittee,
    ElectionSupervisionCommittee: DocumentSpecificIdentity.ElectionSupervisionCommittee,
    StudentCouncilRepresentative: DocumentSpecificIdentity.StudentCouncilRepresentative,
    StudentCouncilPoliticalGroup: DocumentSpecificIdentity.StudentCouncilPoliticalGroup,
    ExecutiveDepartment: DocumentSpecificIdentity.ExecutiveDepartment,
    StudentRightsDivision: DocumentSpecificIdentity.StudentRightsDivision,
    PublicRelationsDivision: DocumentSpecificIdentity.PublicRelationsDivision,
    ServiceDivision: DocumentSpecificIdentity.ServiceDivision,
    EventsDivision: DocumentSpecificIdentity.EventsDivision,
    DocumentationDivision: DocumentSpecificIdentity.DocumentationDivision,
    GeneralAffairsDivision: DocumentSpecificIdentity.GeneralAffairsDivision,
    InfoTechDivision: DocumentSpecificIdentity.InfoTechDivision,
    ExecutiveSecretary: DocumentSpecificIdentity.ExecutiveSecretary,
    ElectoralCommission: DocumentSpecificIdentity.ElectoralCommission,
    ElectoralCommitteeChairman: DocumentSpecificIdentity.ElectoralCommitteeChairman,
    ElectoralCommitteeViceChairman: DocumentSpecificIdentity.ElectoralCommitteeViceChairman,
    ElectoralCommitteeMember: DocumentSpecificIdentity.ElectoralCommitteeMember,
    JudicialCommitteeChairman: DocumentSpecificIdentity.JudicialCommitteeChairman,
    JudicialCommitteeViceChairman: DocumentSpecificIdentity.JudicialCommitteeViceChairman,
    JudicialCommitteeMember: DocumentSpecificIdentity.JudicialCommitteeMember,
    JudicialConferenceChairman: DocumentSpecificIdentity.JudicialConferenceChairman,
    JudicialAssistance: DocumentSpecificIdentity.JudicialAssistance,
    JudicialSecretaryGeneral: DocumentSpecificIdentity.JudicialSecretaryGeneral,
    JudicialCommittee: DocumentSpecificIdentity.JudicialCommittee,
    GeneralCourt: DocumentSpecificIdentity.GeneralCourt,
    LowerCourt: DocumentSpecificIdentity.LowerCourt,
    SuperiorCourt: DocumentSpecificIdentity.SuperiorCourt,
    ConstitutionalCourt: DocumentSpecificIdentity.ConstitutionalCourt,
    SupremeCourt: DocumentSpecificIdentity.SupremeCourt,
    ConstitutionalCensorCourt: DocumentSpecificIdentity.ConstitutionalCensorCourt,
    Other: DocumentSpecificIdentity.Other,
    //SpecialCommittee: DocumentSpecificIdentity.SpecialCommittee,
    //SpecialCommitteeChairman: DocumentSpecificIdentity.SpecialCommitteeChairman,
    //SpecialCommitteeExecutiveViceChairman: DocumentSpecificIdentity.SpecialCommitteeExecutiveViceChairman,
    //SpecialCommitteeLegislativeViceChairman: DocumentSpecificIdentity.SpecialCommitteeLegislativeViceChairman,
    //SpecialCommitteeJudicialViceChairman: DocumentSpecificIdentity.SpecialCommitteeJudicialViceChairman,
  } as Record<string, DocumentSpecificIdentity>;

  constructor(
    public firebase: string,
    public translation: string,
    public prefix: string,
    public code: string,
    public generic: DocumentGeneralIdentity,
    public signatureTitle?: string,
    public shareIdWith?: DocumentSpecificIdentity,
  ) {}
}

export class DocumentType {
  static Announcement = new DocumentType('Announcement', '公告', '公', '2');
  static Order = new DocumentType('Order', '命令', '令', '0');
  static Advisory = new DocumentType('Advisory', '函', '函', '1');
  static Message = new DocumentType('Message', '咨', '咨', '6');
  static Record = new DocumentType('Record', '會議記錄', '錄', '3');
  static MeetingNotice = new DocumentType('MeetingNotice', '開會通知', '通', '4');
  // Judicial Committee only
  // Prefix JudicialCommittee: customizable ID, rendered with DocumentJudicialCommittee.vue
  static JudicialCommitteeDecision = new DocumentType('JudicialCommitteeDecision', '評議委員會決議', '決', '', true, 'balance');
  static JudicialCommitteeExplanation = new DocumentType('JudicialCommitteeExplanation', '評議委員會釋字', '釋', '', true, 'assured_workload');
  // Prefix Court: rendered with DocumentCourt.vue
  static CourtIndictment = new DocumentType('CourtIndictment', '起訴書', '訴', '5', false, 'edit_note');
  static CourtVerdict = new DocumentType('CourtVerdict', '裁判書', '判', '5', true, 'gavel');
  static CourtReviewReport1 = new DocumentType('CourtReviewReport1', '作為憲章審查審查報告', '文', '5', true, 'assignment');
  static CourtReviewReport2 = new DocumentType('CourtReviewReport2', '法規範憲章審查審查報告', '文', '5', true, 'assignment');
  static CourtReviewReport3 = new DocumentType('CourtReviewReport3', '裁判憲章審查審查報告', '文', '5', true, 'assignment');
  static CourtNotification = new DocumentType('CourtNotification', '法庭文書-通', '通', '5', true, 'notifications');
  static CourtDocuments = new DocumentType('CourtDocuments', '法庭文書-文', '文', '5', true, 'description');
  static CourtScrolls = new DocumentType('CourtScrolls', '法庭文書-卷', '卷', '5', true, 'receipt_long');
  static CourtAppeals = new DocumentType('CourtAppeals', '法庭文書-上', '上', '5', true, 'campaign');
  static CourtProsecutions = new DocumentType('CourtProsecutions', '法庭文書-啟', '啟', '5', true, 'flag');
  static VALUES = {
    Announcement: DocumentType.Announcement,
    Order: DocumentType.Order,
    Advisory: DocumentType.Advisory,
    Message: DocumentType.Message,
    Record: DocumentType.Record,
    MeetingNotice: DocumentType.MeetingNotice,
    JudicialCommitteeDecision: DocumentType.JudicialCommitteeDecision,
    JudicialCommitteeExplanation: DocumentType.JudicialCommitteeExplanation,
    CourtIndictment: DocumentType.CourtIndictment,
    CourtVerdict: DocumentType.CourtVerdict,
    CourtReviewReport1: DocumentType.CourtReviewReport1,
    CourtReviewReport2: DocumentType.CourtReviewReport2,
    CourtReviewReport3: DocumentType.CourtReviewReport3,
    CourtNotification: DocumentType.CourtNotification,
    CourtDocuments: DocumentType.CourtDocuments,
    CourtScrolls: DocumentType.CourtScrolls,
    CourtAppeals: DocumentType.CourtAppeals,
    CourtProsecutions: DocumentType.CourtProsecutions,
  } as Record<string, DocumentType>;

  constructor(
    public firebase: string,
    public translation: string,
    public prefix: string,
    public code: string,
    public judicialCommitteeOnly: boolean = false,
    public icon?: string,
  ) {}
}

// Documents only the Judicial Committee issues. DocumentDialog offers to share each one, with edit permission, to every account holding
// JUDICIAL_COMMITTEE_SHARE_ROLE (ticked on a new one); backfillJudicialShare in functions/src/judicial-share.ts shares those that predate it.
// Derived from the flag, so a new Judicial Committee type is covered without touching this.
export const JUDICIAL_COMMITTEE_ONLY_TYPES: string[] = Object.values(DocumentType.VALUES)
  .filter((t) => t.judicialCommitteeOnly)
  .map((t) => t.firebase);
export const JUDICIAL_COMMITTEE_SHARE_ROLE = DocumentSpecificIdentity.JudicialCommittee.firebase;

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

export class LegislationType {
  static Constitution = new LegislationType('Constitution', '憲章');
  static Law = new LegislationType('Law', '法律');
  static Order = new LegislationType('Order', '命令');
  static VALUES = {
    Constitution: LegislationType.Constitution,
    Law: LegislationType.Law,
    Order: LegislationType.Order,
  };

  constructor(
    public firebase: string,
    public translation: string,
  ) {}
}

export class LegislationCategory {
  static Constitution = new LegislationCategory('Constitution', 'CO', '憲章', 'book', LegislationType.Constitution);
  static Chairman = new LegislationCategory('Chairman', 'CH', '主席與副主席', 'settings_accessibility');
  static ExecutiveDepartment = new LegislationCategory('ExecutiveDepartment', 'ED', '行政部門', 'construction');
  static StudentCouncil = new LegislationCategory('StudentCouncil', 'SC', '班代大會', 'groups');
  static JudicialCommittee = new LegislationCategory('JudicialCommittee', 'JC', '評議委員會', 'gavel');
  static ExecutiveOrder = new LegislationCategory('ExecutiveOrder', 'EO', '行政命令', 'hardware', LegislationType.Order);
  static StudentCouncilOrder = new LegislationCategory(
    'StudentCouncilOrder',
    'SCO',
    '班代大會命令',
    'connect_without_contact',
    LegislationType.Order,
  );
  static JudicialCommitteeOrder = new LegislationCategory('JudicialCommitteeOrder', 'JCO', '評議委員會命令', 'local_police', LegislationType.Order);
  static VotingCommitteeOrder = new LegislationCategory('VotingCommitteeOrder', 'VCO', '選舉委員會命令', 'how_to_vote', LegislationType.Order);
  static VALUES = {
    Constitution: LegislationCategory.Constitution,
    Chairman: LegislationCategory.Chairman,
    ExecutiveDepartment: LegislationCategory.ExecutiveDepartment,
    StudentCouncil: LegislationCategory.StudentCouncil,
    JudicialCommittee: LegislationCategory.JudicialCommittee,
    ExecutiveOrder: LegislationCategory.ExecutiveOrder,
    StudentCouncilOrder: LegislationCategory.StudentCouncilOrder,
    JudicialCommitteeOrder: LegislationCategory.JudicialCommitteeOrder,
    VotingCommitteeOrder: LegislationCategory.VotingCommitteeOrder,
  };

  constructor(
    public firebase: string,
    public idPrefix: string,
    public translation: string,
    public icon: string,
    public type: LegislationType = LegislationType.Law,
  ) {}
}

export class ContentType {
  static Volume = new ContentType('Volume', '編', false);
  static Chapter = new ContentType('Chapter', '章', false);
  static Section = new ContentType('Section', '節', false);
  static Subsection = new ContentType('Subsection', '款', false);
  static Clause = new ContentType('Clause', '條', true);
  static SpecialClause = new ContentType('SpecialClause', '條', true);
  static VALUES = {
    Volume: ContentType.Volume,
    Chapter: ContentType.Chapter,
    Section: ContentType.Section,
    Subsection: ContentType.Subsection,
    Clause: ContentType.Clause,
    SpecialClause: ContentType.SpecialClause,
  };

  constructor(
    public firebase: string,
    public translation: string,
    public arabicOrdinal: boolean,
  ) {}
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

export function convertMailingListEntryToFirebase(data: MailingListEntry) {
  return {
    email: data.email,
    roles: data.roles.map((role) => role.firebase),
  };
}
