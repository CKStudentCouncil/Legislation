// Fills the emulators: accounts with each kind of role, a mailing list, documents in every state, an invented law with an earlier version, a copy of
// the public laws, one amendment waiting for review, and a month (2026 年 11 月) with something in it for the gazette. Every person and every
// 公文 here is made up.
//
// It only ever writes to the emulators: the project is `demo-cksc-law`, which no Google service answers for. The one outside request is a signed-out
// read of the public laws (set SANDBOX_OFFLINE=1 to skip it), so that the law list, which comes from the production search index, opens on something.

const PROJECT = 'demo-cksc-law';
const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085'}`;
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'}`;
const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/asia-east1`;
const DOCS = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`;
const PUBLIC_DOCS = 'https://firestore.googleapis.com/v1/projects/cksc-legislation/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

export const ACCOUNTS = [
  { id: 'speaker', name: '王大明（議長）', email: 'speaker@example.test', roles: ['Speaker'] },
  { id: 'chairman', name: '陳小美（主席）', email: 'chairman@example.test', roles: ['Chairman'] },
  { id: 'judge', name: '林志豪（評委會主委）', email: 'judge@example.test', roles: ['JudicialCommitteeChairman'] },
  { id: 'member', name: '黃雅婷（班代）', email: 'member@example.test', roles: ['StudentCouncilRepresentative'] },
  { id: 'student', name: '張同學（無職位）', email: 'student@example.test', roles: [] },
];

async function request(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${url}: ${response.status} ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

// A JavaScript value as the Firestore REST API writes it.
function value(v) {
  if (v === null) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (typeof v === 'number') return { doubleValue: v };
  return { mapValue: { fields: fields(v) } };
}
const fields = (object) =>
  Object.fromEntries(
    Object.entries(object)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, value(v)]),
  );

const pathOf = (path) => path.split('/').map(encodeURIComponent).join('/');
const writeRaw = (path, raw) => request(`${DOCS}/${pathOf(path)}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: raw }) });
const write = (path, data) => writeRaw(path, fields(data));

async function createAccount({ id, name, email, roles }) {
  // Signed in "with Google", so the account is offered by the sign-in popup.
  const token = encodeURIComponent(JSON.stringify({ sub: id, name, email, email_verified: true }));
  const user = await request(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=sandbox`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: `providerId=google.com&id_token=${token}`, requestUri: 'http://localhost', returnSecureToken: true }),
  });
  await request(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: OWNER,
    body: JSON.stringify({ localId: user.localId, customAttributes: JSON.stringify({ roles }) }),
  });
  return user.idToken;
}

/* --- a law to draft against --- */

const clause = (index, title, content, subtitle = '') => ({ index, type: 'Clause', title, subtitle, content });
const chapter = (index, title, subtitle) => ({ index, type: 'Chapter', title, subtitle, content: '' });

const SAMPLE_LAW_ID = 'SC999';
const SAMPLE_CONTENT = [
  chapter(0, '第一章', '總則'),
  clause(1, '第一條', '為規範沙盒委員會之組織與運作，特制定本條例。', '立法目的'),
  clause(2, '第二條', '沙盒委員會置委員九人，由班代大會就班代表中選任之。\n委員任期一學期，連選得連任。', '組成'),
  clause(3, '第三條', '沙盒委員會置召集委員一人，由委員互選之。', '召集委員'),
  chapter(4, '第二章', '會議'),
  clause(5, '第四條', '沙盒委員會會議，由召集委員召集並擔任主席。召集委員不能召集時，由委員互推一人代理。', '召集'),
  clause(6, '第五條', '會議須有委員過半數之出席始得開會，出席委員過半數之同意始得決議；可否同數時，取決於主席。', '開會與決議'),
  clause(7, '第六條', '會議紀錄應於會後七日內公告。', '紀錄'),
  chapter(8, '第三章', '附則'),
  clause(9, '第七條', '本條例自公布日施行。', '施行'),
];
// The wording before the last amendment, so that 版本比較 has two versions to set side by side.
const EARLIER_CONTENT = SAMPLE_CONTENT.filter((c) => c.title !== '第六條').map((c) =>
  c.title === '第二條' ? { ...c, content: '沙盒委員會置委員七人，由班代大會就班代表中選任之。\n委員任期一學期。' } : c,
);

async function seedSampleLaw() {
  await write(`legislation/${SAMPLE_LAW_ID}`, {
    name: '沙盒委員會組織條例（虛構範例）',
    category: 'StudentCouncil',
    createdAt: new Date('2025-09-15T00:00:00+08:00'),
    preface: '',
    content: SAMPLE_CONTENT,
    history: [
      { brief: '班代大會通過，主席公布制定', amendedAt: new Date('2025-09-15T00:00:00+08:00'), contentId: '20250915-1' },
      { brief: '修正第二條、增訂第六條', amendedAt: new Date('2026-03-02T00:00:00+08:00'), contentId: '20260302-1' },
    ],
    addendum: [{ createdAt: new Date('2026-03-02T00:00:00+08:00'), content: ['請行政部門於一個月內公告會議紀錄格式。'] }],
    attachments: [],
  });
  await write(`legislation/${SAMPLE_LAW_ID}/historyContent/20250915-1`, { content: EARLIER_CONTENT });
  await write(`legislation/${SAMPLE_LAW_ID}/historyContent/20260302-1`, { content: SAMPLE_CONTENT });
}

async function copyPublicLaws() {
  const { documents = [] } = await request(`${PUBLIC_DOCS}/legislation?pageSize=200`);
  const queue = [...documents];
  async function worker() {
    for (let law = queue.shift(); law; law = queue.shift()) {
      const id = law.name.split('/').at(-1);
      await writeRaw(`legislation/${id}`, law.fields);
      const versions = await request(`${PUBLIC_DOCS}/legislation/${encodeURIComponent(id)}/historyContent?pageSize=100`);
      for (const version of versions.documents ?? []) {
        await writeRaw(`legislation/${id}/historyContent/${version.name.split('/').at(-1)}`, version.fields);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return documents.length;
}

/* --- documents --- */

const day = (date) => new Date(`${date}+08:00`);

function officialDocument(idPrefix, idNumber, data) {
  const published = data.published ?? true;
  return [
    `documents/${idPrefix}第${idNumber}號`,
    {
      idPrefix,
      idNumber,
      reign: '81-1',
      fromSpecific: 'Speaker',
      fromName: '王大明',
      toSpecific: [],
      toOther: [],
      ccSpecific: [],
      ccOther: [],
      confidentiality: 'Public',
      viewers: [],
      attachments: [],
      read: [],
      authorEmail: 'speaker@example.test',
      createdAt: day('2026-12-01T09:00:00'),
      published,
      publishedAt: published ? day('2026-12-02T12:00:00') : null,
      ...data,
    },
  ];
}

const DOCUMENTS = [
  officialDocument('建班立議令字', '0810100001', {
    type: 'Order',
    subject: '公布修正《沙盒委員會組織條例》第二條，並增訂第六條',
    content: '<p>茲修正《沙盒委員會組織條例》第二條，並增訂第六條，公布之。</p>',
  }),
  officialDocument('建班立議通字', '0810100002', {
    type: 'MeetingNotice',
    subject: '第八十一屆第一期間班代大會第四次常會',
    toSpecific: ['StudentCouncilRepresentative'],
    ccSpecific: ['Chairman', 'ViceChairman'],
    meetingTime: day('2026-12-28T12:10:00'),
    location: '莊敬大樓四樓會議室',
    content: '<p><strong>議程</strong></p><ol><li>主席報告</li><li>法案審查：沙盒委員會組織條例修正草案</li><li>臨時動議</li></ol>',
    attachments: [{ description: '沙盒委員會組織條例修正草案對照表', urls: ['https://example.test/sandbox-upload/draft.pdf'] }],
  }),
  officialDocument('建班立議錄字', '0810100003', {
    type: 'Record',
    subject: '第八十一屆第一期間班代大會第三次常會',
    secretarySpecific: 'Speaker',
    secretaryName: '李小華',
    meetingTime: day('2026-11-20T12:10:00'),
    location: '莊敬大樓四樓會議室',
    content: '<p><strong>一、出席</strong>　應到 72 人，實到 51 人。</p><p><strong>二、決議</strong>　照案通過。</p>',
  }),
  officialDocument('建班立議函字', '0810100004', {
    type: 'Advisory',
    subject: '請行政部門提供第一期間預算執行情形',
    toSpecific: ['ExecutiveDepartment'],
    ccSpecific: ['Chairman'],
    content: '<p>一、依《沙盒委員會組織條例》第五條決議辦理。</p><p>二、請於文到十四日內函復。</p>',
    published: false,
    editorRoles: ['StudentCouncilRepresentative'],
    editorEmails: ['member@example.test'],
  }),
  officialDocument('建班立議函字', '0810100005', {
    type: 'Advisory',
    subject: '有關社團經費爭議之處理情形',
    toSpecific: ['Chairman'],
    confidentiality: 'Confidential',
    viewers: ['JudicialCommitteeChairman'],
    content: '<p>本件內容涉及個人資料，請勿轉傳。</p>',
  }),
  officialDocument('建班主公字', '0810100001', {
    type: 'Announcement',
    fromSpecific: 'Chairman',
    fromName: '陳小美',
    authorEmail: 'chairman@example.test',
    subject: '公告本學期社團評鑑時程',
    content: '<p>本學期社團評鑑訂於一月六日舉行。</p>',
  }),
];

/* --- a month for the gazette: what November 2026's issue holds --- */

const inNovember = (date, idPrefix, idNumber, data) =>
  officialDocument(idPrefix, idNumber, { createdAt: day(`2026-11-${date}T09:00:00`), publishedAt: day(`2026-11-${date}T12:00:00`), ...data });
const byChairman = { fromSpecific: 'Chairman', fromName: '陳小美', authorEmail: 'chairman@example.test' };

const NOVEMBER_ORDER = '建班主令字第0810100001號';
const NOVEMBER_DOCUMENTS = [
  inNovember('05', '建班主公字', '0810100002', {
    ...byChairman,
    type: 'Announcement',
    subject: '公告第八十一屆第一期間社團成果展場地分配',
    content:
      '<p>一、成果展訂於十二月十八日於莊敬大樓一樓舉行。</p><p>二、各社團場地依抽籤結果分配，名單如附件。</p><p>三、佈置時間自當日上午七時起。</p>',
  }),
  inNovember('10', '建班主令字', '0810100001', {
    ...byChairman,
    type: 'Order',
    subject: '公布制定《沙盒財務作業要點》',
    content: '<p>茲制定《沙盒財務作業要點》，公布之。</p>',
  }),
  inNovember('13', '建班主咨字', '0810100001', {
    ...byChairman,
    type: 'Message',
    toSpecific: ['Speaker'],
    subject: '咨請班代大會審議第八十一屆第一期間追加預算案',
    content: '<p>為因應社團成果展場地及設備支出，擬具追加預算案，咨請 貴會審議。</p>',
  }),
  inNovember('17', '建班主公字', '0810100003', {
    ...byChairman,
    type: 'Announcement',
    subject: '公告制服日投票結果',
    content: '<p>本次投票共 1,204 人參與，訂於十二月十一日舉行制服日。</p>',
  }),
  [
    'documents/釋字第九十九號',
    {
      ...inNovember('19', '釋字', '九十九', {})[1],
      type: 'JudicialCommitteeExplanation',
      fromSpecific: 'JudicialCommitteeChairman',
      fromName: '林志豪',
      authorEmail: 'judge@example.test',
      subject: '沙盒委員會召集委員代理之範圍釋憲案（虛構）',
      content: '<p>解釋文：召集委員之代理人，於代理期間得行使召集及主持會議之職權。</p>',
    },
  ],
  inNovember('20', '建班立議錄字', '0810100006', {
    type: 'Record',
    subject: '第八十一屆第一期間班代大會第二次臨時會會議記錄',
    meetingTime: day('2026-11-18T12:10:00'),
    location: '莊敬大樓四樓會議室',
    content: '<p>出席過半數，照案通過。</p>',
  }),
  inNovember('24', '建班立議函字', '0810100007', {
    type: 'Advisory',
    subject: '檢送班代大會第二次臨時會決議事項',
    toSpecific: ['Chairman'],
    content: '<p>檢送決議事項一份，請查照。</p>',
  }),
  inNovember('27', '建班立議通字', '0810100008', {
    type: 'MeetingNotice',
    subject: '第八十一屆第一期間班代大會第三次常會開會通知',
    toSpecific: ['StudentCouncilRepresentative'],
    meetingTime: day('2026-12-04T12:10:00'),
    location: '莊敬大樓四樓會議室',
    content: '<p>請班代準時出席。</p>',
  }),
];

// A law enacted that month, so that the issue's 法規 section has an entry whatever the copy of the public laws holds.
async function seedNovemberLaw() {
  const content = [clause(0, '第一條', '沙盒委員會之經費收支，依本要點辦理。', '依據'), clause(1, '第二條', '本要點自公布日施行。', '施行')];
  const amendedAt = day('2026-11-10T12:00:00');
  await write('legislation/EO999', {
    name: '沙盒財務作業要點（虛構範例）',
    category: 'ExecutiveOrder',
    createdAt: amendedAt,
    preface: '',
    content,
    history: [
      { brief: '主席公布制定', amendedAt, contentId: '20261110-1', link: `http://localhost:9500/document/${encodeURIComponent(NOVEMBER_ORDER)}` },
    ],
    addendum: [],
    attachments: [],
  });
  await write('legislation/EO999/historyContent/20261110-1', { content });
}

/* --- an amendment waiting for review --- */

async function submitSampleAmendment(idToken) {
  const original = (title) => SAMPLE_CONTENT.find((c) => c.title === title);
  const change = (title, content, comment) => ({
    status: 'modified',
    originalIndex: original(title).index,
    originalContent: original(title),
    current: { ...original(title), content },
    comment,
  });
  await request(`${FUNCTIONS}/submitAmendmentRequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: {
        legislationId: SAMPLE_LAW_ID,
        amendmentType: 'partial',
        partialContent: [
          change(
            '第二條',
            '沙盒委員會置委員十一人，由班代大會就班代表中選任之。\n委員任期一學年，連選得連任。',
            '配合實際運作需要，增加委員名額並延長任期。',
          ),
          change('第六條', '會議紀錄應於會後三日內公告。', '加速資訊公開。'),
          {
            status: 'deleted',
            originalIndex: original('第三條').index,
            originalContent: original('第三條'),
            current: original('第三條'),
            comment: '召集委員併入第四條。',
          },
          {
            status: 'added',
            current: { type: 'Clause', title: '第七條之一', subtitle: '旁聽', content: '會議以公開為原則，本會會員得旁聽。' },
            comment: '增訂旁聽規定。',
          },
        ],
      },
    }),
  });
}

export async function seed() {
  console.log('沙盒：建立帳號…');
  const tokens = {};
  for (const account of ACCOUNTS) tokens[account.id] = await createAccount(account);

  console.log('沙盒：寫入法令與公文…');
  // The sitemap cache the triggers update entry by entry: production has had it for years, and an empty emulator makes every trigger fail.
  await write('settings/cache', { documents: {}, legislation: {} });
  if (process.env.SANDBOX_OFFLINE !== '1') {
    try {
      console.log(`沙盒：已複製 ${await copyPublicLaws()} 部公開法令`);
    } catch (e) {
      console.warn(`沙盒：無法讀取公開法令，只有範例法令可用（${e.message}）`);
    }
  }
  await seedSampleLaw();
  await seedNovemberLaw();
  for (const [path, data] of [...DOCUMENTS, ...NOVEMBER_DOCUMENTS]) await write(path, data);
  await write('settings/mailingList', {
    main: ACCOUNTS.filter((a) => a.roles.length > 0).map(({ email, roles }) => ({ email, roles })),
  });

  console.log('沙盒：送出一份修正草案…');
  await submitSampleAmendment(tokens.student);
}
