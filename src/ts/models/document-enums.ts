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
  // The 特殊時期會務委員會 identities (SpecialCommittee, …Chairman, …ExecutiveViceChairman, …LegislativeViceChairman, …JudicialViceChairman;
  // codes 00–04) are retired: they are not members of this class and not in VALUES, so a stored key of that name reads back undefined. Their
  // absence is relied on: DocumentsPage (filterableGenerics) hides a general identity that has no members, because a filter on it would expand
  // to an empty `in` list, which Firestore rejects. The general identity above stays. The old definitions are in git history.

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
  // Prefix JudicialCommittee: customizable ID, rendered with DocumentJudicial.vue
  static JudicialCommitteeDecision = new DocumentType('JudicialCommitteeDecision', '評議委員會決議', '決', '', true, 'balance');
  static JudicialCommitteeExplanation = new DocumentType('JudicialCommitteeExplanation', '評議委員會釋字', '釋', '', true, 'assured_workload');
  // Prefix Court: rendered with DocumentJudicial.vue (the review reports, DocumentCourtReviewReport.vue)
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
