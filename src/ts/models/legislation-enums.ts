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

// The body a category of law belongs to, the second tier of the law list's filter. Not stored: it follows from the category.
export class LegislationDepartment {
  static Chairman = new LegislationDepartment('Chairman', '主席與副主席');
  static Executive = new LegislationDepartment('Executive', '行政部門');
  static StudentCouncil = new LegislationDepartment('StudentCouncil', '班代大會');
  static JudicialCommittee = new LegislationDepartment('JudicialCommittee', '評議委員會');
  static VotingCommittee = new LegislationDepartment('VotingCommittee', '選舉委員會');
  static VALUES = {
    Chairman: LegislationDepartment.Chairman,
    Executive: LegislationDepartment.Executive,
    StudentCouncil: LegislationDepartment.StudentCouncil,
    JudicialCommittee: LegislationDepartment.JudicialCommittee,
    VotingCommittee: LegislationDepartment.VotingCommittee,
  };

  constructor(
    public firebase: string,
    public translation: string,
  ) {}
}

export class LegislationCategory {
  static Constitution = new LegislationCategory('Constitution', 'CO', '憲章', 'book', LegislationType.Constitution);
  static Chairman = new LegislationCategory(
    'Chairman',
    'CH',
    '主席與副主席',
    'settings_accessibility',
    LegislationType.Law,
    LegislationDepartment.Chairman,
  );
  static ExecutiveDepartment = new LegislationCategory(
    'ExecutiveDepartment',
    'ED',
    '行政部門',
    'construction',
    LegislationType.Law,
    LegislationDepartment.Executive,
  );
  static StudentCouncil = new LegislationCategory(
    'StudentCouncil',
    'SC',
    '班代大會',
    'groups',
    LegislationType.Law,
    LegislationDepartment.StudentCouncil,
  );
  static JudicialCommittee = new LegislationCategory(
    'JudicialCommittee',
    'JC',
    '評議委員會',
    'gavel',
    LegislationType.Law,
    LegislationDepartment.JudicialCommittee,
  );
  static ExecutiveOrder = new LegislationCategory(
    'ExecutiveOrder',
    'EO',
    '行政命令',
    'hardware',
    LegislationType.Order,
    LegislationDepartment.Executive,
  );
  static StudentCouncilOrder = new LegislationCategory(
    'StudentCouncilOrder',
    'SCO',
    '班代大會命令',
    'connect_without_contact',
    LegislationType.Order,
    LegislationDepartment.StudentCouncil,
  );
  static JudicialCommitteeOrder = new LegislationCategory(
    'JudicialCommitteeOrder',
    'JCO',
    '評議委員會命令',
    'local_police',
    LegislationType.Order,
    LegislationDepartment.JudicialCommittee,
  );
  static VotingCommitteeOrder = new LegislationCategory(
    'VotingCommitteeOrder',
    'VCO',
    '選舉委員會命令',
    'how_to_vote',
    LegislationType.Order,
    LegislationDepartment.VotingCommittee,
  );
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
    public department?: LegislationDepartment,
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
