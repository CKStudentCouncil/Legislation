import { describe, expect, it } from 'vitest';
import type { Db } from '../helpers/firestore-rest';
import { loadMcp } from '../helpers/load-mcp';

/** Runs a tool by name against an in-memory Firestore and returns what it answers (a string or data). */
async function tool(db: Db, name: string, args: Record<string, unknown> = {}) {
  const { tools, stub } = await loadMcp(db);
  const found = tools.TOOL_MAP.get(name);
  if (!found) throw new Error(`no tool ${name}`);
  return { result: await found.run(args), stub, tools };
}

async function fails(db: Db, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const { data, tools } = await loadMcp(db);
  try {
    await tools.TOOL_MAP.get(name)!.run(args);
  } catch (error) {
    expect(error).toBeInstanceOf(data.ToolError);
    return (error as Error).message;
  }
  throw new Error(`${name} did not fail`);
}

const clause = (index: number, title: string, content: string, extra: Record<string, unknown> = {}) => ({
  index,
  type: 'Clause',
  title,
  subtitle: '',
  content,
  ...extra,
});
const heading = (index: number, type: string, title: string, subtitle = '') => ({ index, type, title, subtitle });

const LAWS: Db = {
  legislation: {
    CO001: {
      name: '建國中學班聯會憲章',
      category: 'Constitution',
      createdAt: new Date('2020-01-01T00:00:00+08:00'),
      preface: '前言文字',
      content: [
        heading(0, 'Chapter', '第一章', '總則'),
        clause(1, '第 1 條', '本會設於台北市，依法設立。'),
        clause(2, '第 2 條', '班代大會為最高機關。預算由班代大會審議。', { subtitle: '組織' }),
        heading(3, 'Chapter', '第二章', '權責'),
        heading(4, 'Section', '第一節'),
        clause(5, '第 3 條', '預算已刪', { deleted: true }),
        clause(6, '第 10 條之 1', '預算 預算 預算'),
        clause(7, '第 11 條', '凍結的條文', { frozenBy: '決議第5號', resolutionUrls: [{ title: '決議', url: 'https://example.com/r' }] }),
      ],
      history: [
        { brief: '制定', amendedAt: new Date('2020-01-01T00:00:00+08:00') },
        { brief: '修正第二條', amendedAt: new Date('2025-03-04T00:00:00+08:00'), contentId: '202503041', link: 'https://law.cksc.tw/document/x' },
      ],
      addendum: [{ content: ['附帶決議一', '附帶決議二'], createdAt: new Date('2025-03-04T00:00:00+08:00') }],
      attachments: [{ description: '附件說明', urls: ['https://example.com/a'] }],
    },
    ED001: { name: '行政部門組織法', category: 'ExecutiveDepartment', content: [clause(0, '第 1 條', '行政部門的預算。')] },
    SCO001: { name: '班代大會預算命令', category: 'StudentCouncilOrder', frozenBy: '決議第9號', content: [clause(0, '第 1 條', '預算命令。')] },
    // Never a document in reality; present only to show a query of the collection would list whatever is there.
  },
  'legislation/CO001/historyContent': {
    '202503041': { content: [clause(0, '第 1 條', '舊版第一條'), clause(1, '第 2 條', '舊版第二條')] },
  },
};

describe('search_legislation', () => {
  it('finds articles holding every term, ranked by occurrences, then site order, then article index; deleted ones are left out', async () => {
    const { result } = await tool(LAWS, 'search_legislation', { query: '預算' });
    const out = result as any;
    expect(out.query).toBe('預算');
    expect(out.total).toBe(4);
    expect(out.articles.map((a: any) => `${a.legislation_id} ${a.article}`)).toEqual([
      'CO001 第 10 條之 1',
      'CO001 第 2 條',
      'ED001 第 1 條',
      'SCO001 第 1 條',
    ]);
    expect(out.articles.every((a: any) => !a.status || !a.status.includes('已刪除'))).toBe(true);
  });

  it('includes deleted articles, marked, when asked', async () => {
    const { result } = await tool(LAWS, 'search_legislation', { query: '預算', include_deleted: true });
    const out = result as any;
    expect(out.total).toBe(5);
    const deleted = out.articles.find((a: any) => a.article === '第 3 條');
    expect(deleted.status).toEqual(['已刪除']);
  });

  it('shows the chapter path above a hit, the subtitle, and a URL that opens the article', async () => {
    const { result } = await tool(LAWS, 'search_legislation', { query: '審議' });
    const [hit] = (result as any).articles;
    expect(hit).toEqual({
      legislation_id: 'CO001',
      legislation: '建國中學班聯會憲章',
      article: '第 2 條',
      subtitle: '組織',
      heading: '第一章 總則',
      text: '班代大會為最高機關。預算由班代大會審議。',
      url: 'https://law.cksc.tw/legislation/CO001?c=2',
    });
    const nested = (await tool(LAWS, 'search_legislation', { query: '預算 預算' })).result as any;
    expect(nested.articles.find((a: any) => a.article === '第 10 條之 1').heading).toBe('第二章 權責 / 第一節');
  });

  it('requires EVERY term, matches 台 as 臺 and full-width as half-width', async () => {
    expect(((await tool(LAWS, 'search_legislation', { query: '預算 審議' })).result as any).total).toBe(1);
    expect(((await tool(LAWS, 'search_legislation', { query: '預算 不存在' })).result as any).total).toBe(0);
    expect(((await tool(LAWS, 'search_legislation', { query: '臺北' })).result as any).total).toBe(1);
    expect(((await tool(LAWS, 'search_legislation', { query: '台北，班代大會' })).result as any).total).toBe(0);
  });

  it('flags articles and laws that are frozen', async () => {
    const out = (await tool(LAWS, 'search_legislation', { query: '凍結' })).result as any;
    expect(out.articles[0].status).toEqual(['條文遭凍結或失效']);
    const law = (await tool(LAWS, 'search_legislation', { query: '預算命令' })).result as any;
    expect(law.articles[0].status).toEqual(['法令遭凍結或失效']);
  });

  it('filters by category (key, name or prefix)', async () => {
    for (const category of ['ExecutiveDepartment', '行政部門', 'ED']) {
      const out = (await tool(LAWS, 'search_legislation', { query: '預算', category })).result as any;
      expect(out.articles.map((a: any) => a.legislation_id)).toEqual(['ED001']);
    }
  });

  it('lists a law whose NAME holds every term, when there are at most ten', async () => {
    const out = (await tool(LAWS, 'search_legislation', { query: '憲章' })).result as any;
    expect(out.legislation_with_matching_name).toEqual([{ id: 'CO001', name: '建國中學班聯會憲章', url: 'https://law.cksc.tw/legislation/CO001' }]);
    expect(((await tool(LAWS, 'search_legislation', { query: '預算' })).result as any).legislation_with_matching_name).toEqual([
      { id: 'SCO001', name: '班代大會預算命令', url: 'https://law.cksc.tw/legislation/SCO001' },
    ]);
  });

  it('limits, and says how many more there are', async () => {
    const out = (await tool(LAWS, 'search_legislation', { query: '預算', limit: 1 })).result as any;
    expect(out.returned).toBe(1);
    expect(out.total).toBe(4);
    expect(out.note).toBe('還有 3 條符合；可加上 category 或更多關鍵字縮小範圍，或提高 limit（最多 50）。');
  });

  it('clamps limit to 1..50 and reads a non-numeric limit as an error', async () => {
    expect(((await tool(LAWS, 'search_legislation', { query: '預算', limit: 0 })).result as any).returned).toBe(1);
    expect(((await tool(LAWS, 'search_legislation', { query: '預算', limit: -5 })).result as any).returned).toBe(1);
    expect(((await tool(LAWS, 'search_legislation', { query: '預算', limit: '2' })).result as any).returned).toBe(2);
    expect(await fails(LAWS, 'search_legislation', { query: '預算', limit: 'many' })).toBe('limit 必須是數字');
  });

  it('says so when nothing matches', async () => {
    const out = (await tool(LAWS, 'search_legislation', { query: '完全沒有' })).result as any;
    expect(out).toEqual({
      query: '完全沒有',
      total: 0,
      returned: 0,
      articles: [],
      note: '沒有同時包含所有關鍵字的條文。試著減少或換個關鍵字（例如用「罷免」而非「罷免案」）。',
    });
  });

  it('cuts a long article to a snippet around the match', async () => {
    const long = `${'前'.repeat(300)}關鍵${'後'.repeat(300)}`;
    const db: Db = { legislation: { L001: { name: '長法', category: 'Chairman', content: [clause(0, '第 1 條', long)] } } };
    const out = (await tool(db, 'search_legislation', { query: '關鍵' })).result as any;
    expect(out.articles[0].text).toBe(`…${'前'.repeat(150)}關鍵${'後'.repeat(298)}…`);
  });

  it('refuses a bad query or argument with an explanation', async () => {
    expect(await fails(LAWS, 'search_legislation', {})).toBe('請提供 query');
    expect(await fails(LAWS, 'search_legislation', { query: '   ' })).toBe('請提供 query');
    expect(await fails(LAWS, 'search_legislation', { query: '，、；' })).toBe('query 不能只有空白或標點');
    expect(await fails(LAWS, 'search_legislation', { query: 5 })).toBe('query 必須是字串');
    expect(await fails(LAWS, 'search_legislation', { query: 'x'.repeat(201) })).toBe('query 最多 200 個字');
    expect(await fails(LAWS, 'search_legislation', { query: '預算', include_deleted: 'yes' })).toBe('include_deleted 必須是 true 或 false');
    expect(await fails(LAWS, 'search_legislation', { query: '預算', category: '不存在' })).toMatch(/^找不到法令類別/);
  });
});

describe('list_legislation', () => {
  it('lists every law in the site order with counts that leave out headings and deleted articles', async () => {
    const out = (await tool(LAWS, 'list_legislation')).result as any;
    expect(out.total).toBe(3);
    expect(out.legislation.map((l: any) => l.id)).toEqual(['CO001', 'ED001', 'SCO001']);
    expect(out.legislation[0]).toEqual({
      id: 'CO001',
      name: '建國中學班聯會憲章',
      category: '憲章',
      type: '憲章',
      status: '現行',
      articles: 4,
      enacted: '2020-01-01',
      last_amended: '2025-03-04',
      url: 'https://law.cksc.tw/legislation/CO001',
    });
    expect(out.legislation[2].status).toBe('已遭凍結或失效');
    expect(out.legislation[2].type).toBe('命令');
  });

  it('filters by category and by name', async () => {
    expect(((await tool(LAWS, 'list_legislation', { category: 'SCO' })).result as any).legislation.map((l: any) => l.id)).toEqual(['SCO001']);
    expect(((await tool(LAWS, 'list_legislation', { name: '組織' })).result as any).legislation.map((l: any) => l.id)).toEqual(['ED001']);
    expect(((await tool(LAWS, 'list_legislation', { name: '沒有' })).result as any).total).toBe(0);
  });
});

describe('get_legislation', () => {
  it('reads a law by id, tolerating case and a pasted site URL', async () => {
    for (const id of ['CO001', 'co001', ' co001 ', 'https://law.cksc.tw/legislation/CO001', 'https://law.cksc.tw/legislation/CO001?c=3#x']) {
      const text = (await tool(LAWS, 'get_legislation', { id })).result as string;
      expect(text.startsWith('建國中學班聯會憲章\nid：CO001｜類別：憲章｜位階：憲章｜狀態：現行')).toBe(true);
    }
  });

  it('renders headings, articles, deleted and frozen clauses, and the extras of a full read', async () => {
    const text = (await tool(LAWS, 'get_legislation', { id: 'CO001' })).result as string;
    expect(text).toContain('制定日期：2020-01-01');
    expect(text).toContain('網址：https://law.cksc.tw/legislation/CO001');
    expect(text).toContain('〔前言〕\n前言文字');
    expect(text).toContain('第一章\u3000總則');
    expect(text).toContain('第 2 條【組織】\n班代大會為最高機關。預算由班代大會審議。');
    expect(text).toContain('第 3 條（刪除）');
    expect(text).not.toContain('預算已刪');
    expect(text).toContain('〔本條文部分或全文已遭凍結或失效，詳見 決議第5號〕');
    expect(text).toContain('〔相關決議：決議 https://example.com/r〕');
    expect(text).toContain('〔立法沿革〕');
    expect(text).toContain('- 2025-03-04\u3000修正第二條\u3000公文：https://law.cksc.tw/document/x\u3000［version_id: 202503041］');
    expect(text).toContain('〔2025-03-04 通過附帶決議 2 項〕\n1. 附帶決議一\n2. 附帶決議二');
    expect(text).toContain('〔附件〕\n1. 附件說明：https://example.com/a');
  });

  it('reads by name: exact, then partial; refuses an ambiguous or unknown name', async () => {
    expect(((await tool(LAWS, 'get_legislation', { name: '建國中學班聯會憲章' })).result as string).includes('id：CO001')).toBe(true);
    expect(((await tool(LAWS, 'get_legislation', { name: '行政部門' })).result as string).includes('id：ED001')).toBe(true);
    expect(((await tool(LAWS, 'get_legislation', { name: '預算' })).result as string).includes('id：SCO001')).toBe(true);
    expect(await fails(LAWS, 'get_legislation', { name: '不存在' })).toMatch(/^找不到名稱包含「不存在」的法令/);
    expect(await fails(LAWS, 'get_legislation', { name: '班' })).toMatch(/^有 2 部法令的名稱包含「班」，請用 id 指定：\n- CO001 .*\n- SCO001 /);
  });

  it('refuses a missing, unknown or unusable id', async () => {
    expect(await fails(LAWS, 'get_legislation', {})).toBe('請提供 id（例如 CO001）或 name（法令名稱或其中一段）');
    expect(await fails(LAWS, 'get_legislation', { id: 'NOPE' })).toMatch(/^找不到 id 為「NOPE」的法令/);
    expect(await fails(LAWS, 'get_legislation', { id: 'a/b' })).toMatch(/^找不到 id 為「a\/b」的法令/);
    expect(await fails(LAWS, 'get_legislation', { id: '__x__' })).toMatch(/^找不到 id 為「__x__」的法令/);
  });

  it('reads only the articles asked for, in the law order, without the extras', async () => {
    const text = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: ['11', '第二條', '第 1 條'] })).result as string;
    const positions = ['第 1 條', '第 2 條【組織】', '第 11 條'].map((s) => text.indexOf(s));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(text).not.toContain('〔立法沿革〕');
    expect(text).not.toContain('〔前言〕');
  });

  it('accepts numbers and a single string for articles, and "第10條之1" for 第 10 條之 1', async () => {
    const byNumber = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: [11] })).result as string;
    expect(byNumber).toContain('第 11 條');
    const single = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: '第10條之1' })).result as string;
    expect(single).toContain('第 10 條之 1\n預算 預算 預算');
  });

  it('brings everything under a chapter or section', async () => {
    const text = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: ['第二章'] })).result as string;
    expect(text).toContain('第二章\u3000權責');
    expect(text).toContain('第一節');
    expect(text).toContain('第 3 條（刪除）');
    expect(text).toContain('第 10 條之 1');
    expect(text).toContain('第 11 條');
    expect(text).not.toContain('第 2 條');
    const section = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: ['第一節'] })).result as string;
    expect(section).toContain('第 10 條之 1');
    expect(section).not.toContain('第二章');
  });

  it('notes the articles it could not find, and refuses when none is found', async () => {
    const text = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: ['1', '99'] })).result as string;
    expect(text).toContain('（找不到：99）');
    expect(await fails(LAWS, 'get_legislation', { id: 'CO001', articles: ['99'] })).toBe(
      '「建國中學班聯會憲章」沒有 99。這部法令共 8 項條文與章節；不指定 articles 可讀全文。',
    );
  });

  it('include_history decides on the extras whatever articles says', async () => {
    const withExtras = (await tool(LAWS, 'get_legislation', { id: 'CO001', articles: ['1'], include_history: true })).result as string;
    expect(withExtras).toContain('〔立法沿革〕');
    const without = (await tool(LAWS, 'get_legislation', { id: 'CO001', include_history: false })).result as string;
    expect(without).not.toContain('〔立法沿革〕');
    expect(without).not.toContain('〔前言〕');
    expect(without).toContain('第 1 條');
  });

  it('pages a long law within the output budget, and says where to go on', async () => {
    const content = Array.from({ length: 30 }, (_, i) => clause(i, `第 ${i + 1} 條`, `${i}`.padEnd(1000, '字')));
    const db: Db = { legislation: { L001: { name: '長法', category: 'Chairman', content } } };
    const { tools } = await loadMcp(db);
    const get = tools.TOOL_MAP.get('get_legislation')!;
    const first = (await get.run({ id: 'L001' })) as string;
    expect(first.length).toBeLessThanOrEqual(tools.OUTPUT_BUDGET + 300);
    const note = /……（內容過長，到此為止：已列出第 0 到第 (\d+) 段，共 30 段。用 start: (\d+) 繼續讀，或用 articles 指定條次、章節）$/.exec(first);
    expect(note).not.toBeNull();
    expect(Number(note![2])).toBe(Number(note![1]) + 1);
    const second = (await get.run({ id: 'L001', start: Number(note![2]) })) as string;
    expect(second).not.toContain('第 1 條\n');
    expect(second).toContain(`第 ${Number(note![2]) + 1} 條`);
  });

  it('refuses a start beyond the last block', async () => {
    expect(await fails(LAWS, 'get_legislation', { id: 'ED001', start: 5 })).toMatch(/^start 超出範圍：這份內容只有 \d+ 段（0 到 \d+）$/);
  });
});

describe('get_legislation_version', () => {
  it('reads the articles stored with an amendment, under a header that says they are not current', async () => {
    const text = (await tool(LAWS, 'get_legislation_version', { id: 'CO001', version_id: '202503041' })).result as string;
    expect(text).toContain('建國中學班聯會憲章');
    expect(text).toContain('以下是 version_id 202503041（2025-03-04：修正第二條） 時存下的條文，不一定是現行條文；現行條文請用 get_legislation。');
    expect(text).toContain('舊版第一條');
    expect(text).toContain('舊版第二條');
  });

  it('can read only some articles of the old version', async () => {
    const text = (await tool(LAWS, 'get_legislation_version', { id: 'CO001', version_id: '202503041', articles: ['2'] })).result as string;
    expect(text).toContain('舊版第二條');
    expect(text).not.toContain('舊版第一條');
    expect(await fails(LAWS, 'get_legislation_version', { id: 'CO001', version_id: '202503041', articles: ['9'] })).toBe('這個版本沒有 9。');
  });

  it('lists the versions that exist when asked for one that does not', async () => {
    expect(await fails(LAWS, 'get_legislation_version', { id: 'CO001', version_id: '19990101' })).toBe(
      '「建國中學班聯會憲章」沒有 version_id 為 19990101 的版本。有存全文的沿革：\n- 202503041（2025-03-04 修正第二條）',
    );
    expect(await fails(LAWS, 'get_legislation_version', { id: 'ED001', version_id: '1' })).toBe(
      '「行政部門組織法」沒有 version_id 為 1 的版本。這部法令的立法沿革都沒有存全文。',
    );
  });

  it('requires both id and version_id, and an id that exists', async () => {
    expect(await fails(LAWS, 'get_legislation_version', { id: 'CO001' })).toBe('請提供 version_id');
    expect(await fails(LAWS, 'get_legislation_version', { version_id: '1' })).toBe('請提供 id');
    expect(await fails(LAWS, 'get_legislation_version', { id: 'NOPE', version_id: '1' })).toMatch(/^找不到 id 為「NOPE」的法令/);
  });
});

/* ---------- documents ---------- */

const doc = (extra: Record<string, unknown> = {}) => ({
  published: true,
  confidentiality: 'Public',
  type: 'Order',
  subject: '公告預算',
  reign: '79-1',
  fromSpecific: 'Chairman',
  toSpecific: ['Speaker'],
  ccSpecific: [],
  content: '<p>主文：預算如下。</p>',
  publishedAt: new Date('2024-09-10T00:00:00+08:00'),
  createdAt: new Date('2024-09-01T00:00:00+08:00'),
  authorEmail: 'author@example.com',
  ...extra,
});

const DOCS: Db = {
  documents: {
    建班主令字第0790100001號: doc(),
    建班議公字第0790100002號: doc({
      type: 'Announcement',
      subject: '開會決議',
      fromSpecific: 'Speaker',
      toSpecific: [],
      ccSpecific: ['FinancialCommittee'],
      reign: '79-2',
      content: '<p>預算 預算 審議</p>',
      publishedAt: new Date('2025-03-04T09:00:00+08:00'),
    }),
    建班政令字第0800100001號: doc({
      type: 'Order',
      subject: '行政命令',
      fromSpecific: 'StudentRightsDivision',
      reign: '80-1',
      content: '<p>x</p>',
      publishedAt: new Date('2025-09-10T00:00:00+08:00'),
    }),
    憲啟字第0801001號: doc({
      type: 'CourtProsecutions',
      subject: '起訴',
      fromSpecific: 'ConstitutionalCourt',
      toSpecific: [],
      reign: '80-1',
      content: '<p>x</p>',
      prosecutionId: '確字第1號',
      publishedAt: new Date('2025-10-01T00:00:00+08:00'),
    }),
    建班主令字第0790100099號: doc({ subject: '機密', confidentiality: 'Secret' }),
    建班主令字第0790100098號: doc({ subject: '草稿', published: false }),
  },
};

describe('search_documents', () => {
  const ids = (out: any) => out.documents.map((d: any) => d.id);

  it('lists only published public documents, newest first, when there is no query', async () => {
    const out = (await tool(DOCS, 'search_documents')).result as any;
    expect(out.total).toBe(4);
    expect(ids(out)).toEqual(['憲啟字第0801001號', '建班政令字第0800100001號', '建班議公字第0790100002號', '建班主令字第0790100001號']);
    expect(JSON.stringify(out)).not.toContain('機密');
    expect(JSON.stringify(out)).not.toContain('草稿');
    expect(JSON.stringify(out)).not.toContain('author@example.com');
  });

  it('summarises a document by name: type, subject, sender, reign, issue date (Taiwan time), URL', async () => {
    const out = (await tool(DOCS, 'search_documents', { sort: 'oldest', limit: 1 })).result as any;
    expect(out.documents[0]).toEqual({
      id: '建班主令字第0790100001號',
      type: '命令',
      subject: '公告預算',
      from: '主席',
      reign: '79-1',
      issued: '2024-09-10',
      url: 'https://law.cksc.tw/document/建班主令字第0790100001號',
    });
  });

  it('adds a snippet when there is a query, and the lawsuit key of a judicial document', async () => {
    const out = (await tool(DOCS, 'search_documents', { query: '預算' })).result as any;
    expect(out.documents[0].snippet).toContain('預算');
    const judicial = (await tool(DOCS, 'search_documents', { judicial: true })).result as any;
    expect(judicial.documents[0].lawsuit).toBe('確字第1號');
    expect(judicial.documents[0].snippet).toBeUndefined();
  });

  it('ranks by relevance when there is a query: ID +10, subject +5, each occurrence +1', async () => {
    const out = (await tool(DOCS, 'search_documents', { query: '預算' })).result as any;
    // 議公字 has the term three times in its body; 主令字 has it in the subject (+5) and the body (+1 each).
    expect(ids(out)).toEqual(['建班主令字第0790100001號', '建班議公字第0790100002號']);
    const byNewest = (await tool(DOCS, 'search_documents', { query: '預算', sort: 'newest' })).result as any;
    expect(ids(byNewest)).toEqual(['建班議公字第0790100002號', '建班主令字第0790100001號']);
    const oldest = (await tool(DOCS, 'search_documents', { query: '預算', sort: 'oldest' })).result as any;
    expect(ids(oldest)).toEqual(['建班主令字第0790100001號', '建班議公字第0790100002號']);
  });

  it('matches the 字號 too, and requires every term', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { query: '0790100002' })).result)).toEqual(['建班議公字第0790100002號']);
    expect(ids((await tool(DOCS, 'search_documents', { query: '預算 審議' })).result)).toEqual(['建班議公字第0790100002號']);
  });

  it('filters by type (key, name or 字, one or several)', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { type: '公告' })).result)).toEqual(['建班議公字第0790100002號']);
    expect(ids((await tool(DOCS, 'search_documents', { type: ['Announcement', '令'] })).result)).toHaveLength(3);
    expect(ids((await tool(DOCS, 'search_documents', { type: '啟' })).result)).toEqual(['憲啟字第0801001號']);
  });

  it('filters by sender, a department expanding to its offices', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { from: '議長' })).result)).toEqual(['建班議公字第0790100002號']);
    expect(ids((await tool(DOCS, 'search_documents', { from: '行政部門' })).result)).toEqual(['建班政令字第0800100001號']);
    expect(ids((await tool(DOCS, 'search_documents', { from: ['議長', '主席'] })).result)).toHaveLength(2);
  });

  it('filters by recipient, to OR copy', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { to: '議長' })).result).sort()).toEqual(
      ['建班政令字第0800100001號', '建班主令字第0790100001號'].sort(),
    );
    expect(ids((await tool(DOCS, 'search_documents', { to: '財政委員會' })).result)).toEqual(['建班議公字第0790100002號']);
  });

  it('filters by reign: 80 means the whole term, 80-1 one period', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { reign: '79' })).result)).toHaveLength(2);
    expect(ids((await tool(DOCS, 'search_documents', { reign: '79-2' })).result)).toEqual(['建班議公字第0790100002號']);
    expect(ids((await tool(DOCS, 'search_documents', { reign: '80-1' })).result)).toHaveLength(2);
    expect(ids((await tool(DOCS, 'search_documents', { reign: '99' })).result)).toEqual([]);
  });

  it('filters by date, inclusive of the whole `until` day, in Taiwan time', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { since: '2025-03-04', until: '2025-03-04' })).result)).toEqual(['建班議公字第0790100002號']);
    expect(ids((await tool(DOCS, 'search_documents', { since: '2025-03-05' })).result)).toEqual(['憲啟字第0801001號', '建班政令字第0800100001號']);
    expect(ids((await tool(DOCS, 'search_documents', { until: '2024-09-10' })).result)).toEqual(['建班主令字第0790100001號']);
  });

  it('judicial: true keeps only judicial documents, false drops them', async () => {
    expect(ids((await tool(DOCS, 'search_documents', { judicial: true })).result)).toEqual(['憲啟字第0801001號']);
    expect(ids((await tool(DOCS, 'search_documents', { judicial: false })).result)).toHaveLength(3);
  });

  it('pages with limit and offset and says where the next page starts', async () => {
    const first = (await tool(DOCS, 'search_documents', { limit: 2 })).result as any;
    expect(first).toMatchObject({ total: 4, offset: 0, returned: 2, next_offset: 2 });
    const last = (await tool(DOCS, 'search_documents', { limit: 2, offset: 2 })).result as any;
    expect(last.returned).toBe(2);
    expect(last.next_offset).toBeUndefined();
    expect(ids(last)).toEqual(['建班議公字第0790100002號', '建班主令字第0790100001號']);
  });

  it('says so when nothing matches', async () => {
    const out = (await tool(DOCS, 'search_documents', { query: '完全沒有' })).result as any;
    expect(out).toEqual({ total: 0, offset: 0, returned: 0, documents: [], note: '沒有符合的公開公文。可以減少條件或關鍵字再試。' });
  });

  it('refuses malformed arguments with an explanation', async () => {
    expect(await fails(DOCS, 'search_documents', { reign: '8' })).toBe('reign 的格式是「80-1」或「80」');
    expect(await fails(DOCS, 'search_documents', { reign: '80-3' })).toBe('reign 的格式是「80-1」或「80」');
    expect(await fails(DOCS, 'search_documents', { since: '2025/01/01' })).toBe('since、until 的格式是 YYYY-MM-DD');
    expect(await fails(DOCS, 'search_documents', { until: 'soon' })).toBe('since、until 的格式是 YYYY-MM-DD');
    expect(await fails(DOCS, 'search_documents', { sort: 'random' })).toBe('sort 只能是 relevance、newest 或 oldest');
    expect(await fails(DOCS, 'search_documents', { type: '不存在' })).toMatch(/^找不到公文類型/);
    expect(await fails(DOCS, 'search_documents', { from: '不存在' })).toMatch(/^找不到機關或職位/);
    expect(await fails(DOCS, 'search_documents', { judicial: 'yes' })).toBe('judicial 必須是 true 或 false');
    expect(await fails(DOCS, 'search_documents', { type: [1, ''] })).toBe('type 必須是字串或字串陣列');
  });
});

describe('get_document', () => {
  const id = '建班議公字第0790100002號';

  it('reads a public document in full', async () => {
    const text = (await tool(DOCS, 'get_document', { id })).result as string;
    expect(text).toBe(
      [
        id,
        '類型：公告',
        '主旨：開會決議',
        '發文者：議長',
        '副本：財政委員會',
        '發布時間：2025-03-04 09:00（臺灣時間）',
        '屆期：79-2',
        `網址：https://law.cksc.tw/document/${id}`,
        '',
        '內文：',
        '預算 預算 審議',
      ].join('\n'),
    );
  });

  it('accepts a pasted site URL (percent-encoded too) and stray whitespace', async () => {
    for (const input of [
      `https://law.cksc.tw/document/${encodeURIComponent(id)}`,
      `https://law.cksc.tw/document/${id}?x=1`,
      ` ${id} `,
      '建班議公字 第0790100002號',
      '建班議公字第０７９０１００００２號',
    ]) {
      const text = (await tool(DOCS, 'get_document', { id: input })).result as string;
      expect(text.startsWith(id)).toBe(true);
    }
  });

  it('shows the lawsuit a judicial document belongs to', async () => {
    const text = (await tool(DOCS, 'get_document', { id: '憲啟字第0801001號' })).result as string;
    expect(text).toContain('所屬案件：確字第1號（get_lawsuit 可讀整個案件的文書）');
  });

  it('does not return a confidential or unpublished document, whatever the ID', async () => {
    const message = await fails(DOCS, 'get_document', { id: '建班主令字第0790100099號' });
    expect(message).toMatch(/^找不到公開的公文「建班主令字第0790100099號」（字號不存在、尚未發布，或不是公開公文）。/);
    expect(message).not.toContain('機密');
    expect(await fails(DOCS, 'get_document', { id: '建班主令字第0790100098號' })).not.toContain('草稿');
  });

  it('suggests close IDs by their digits when none matches', async () => {
    const message = await fails(DOCS, 'get_document', { id: '建班議公字第0790100002' });
    expect(message).toContain('相近的字號：\n- 建班議公字第0790100002號：開會決議');
    expect(await fails(DOCS, 'get_document', { id: 'zzz' })).toContain('可用 search_documents 搜尋。');
  });

  it('cuts an over-long body at the output budget and says so', async () => {
    const db: Db = { documents: { long: doc({ content: `<p>${'字'.repeat(30000)}</p>` }) } };
    const text = (await tool(db, 'get_document', { id: 'long' })).result as string;
    expect(text).toMatch(/……（內文過長，只列出前 \d+ 字；全文見網址）$/);
    expect(text.length).toBeLessThan(20_300);
  });

  it('says 無內文 for an empty body', async () => {
    const db: Db = { documents: { empty: doc({ content: '' }) } };
    expect(((await tool(db, 'get_document', { id: 'empty' })).result as string).endsWith('內文：\n（無內文）')).toBe(true);
  });

  it('requires an id', async () => {
    expect(await fails(DOCS, 'get_document', {})).toBe('請提供 id');
  });
});

describe('get_lawsuit', () => {
  const LAWSUIT: Db = {
    documents: {
      政字第3號: doc({ type: 'CourtProsecutions', subject: '啟', prosecutionId: '確字第1號', publishedAt: new Date('2025-01-02T00:00:00Z') }),
      上字第2號: doc({ type: 'CourtAppeals', subject: '上', prosecutionId: '政字第3號', publishedAt: new Date('2025-01-01T00:00:00Z') }),
      政判字第9號: doc({ type: 'CourtVerdict', subject: '判', prosecutionId: '上字第2號', publishedAt: new Date('2025-01-03T00:00:00Z') }),
      其他: doc({ subject: '無關' }),
    },
  };

  it('answers the thread of a key, oldest first, with the key it is filed under', async () => {
    const out = (await tool(LAWSUIT, 'get_lawsuit', { case: '政判字第9號' })).result as any;
    expect(out.case).toBe('確字第1號');
    expect(out.url).toBe('https://law.cksc.tw/document/judicial/lawsuit/政判字第9號');
    expect(out.total).toBe(3);
    expect(out.documents.map((d: any) => d.id)).toEqual(['上字第2號', '政字第3號', '政判字第9號']);
    expect(out.note).toBe('依發布時間排列。讀各文書全文用 get_document。');
  });

  it('is found from the case number and from a pasted lawsuit URL', async () => {
    expect(((await tool(LAWSUIT, 'get_lawsuit', { case: '確字第1號' })).result as any).total).toBe(3);
    const url = `https://law.cksc.tw/document/judicial/lawsuit/${encodeURIComponent('政字第3號')}?d=x`;
    expect(((await tool(LAWSUIT, 'get_lawsuit', { case: url })).result as any).case).toBe('確字第1號');
  });

  it('refuses an unknown case and an unusable key', async () => {
    expect(await fails(LAWSUIT, 'get_lawsuit', { case: '不存在' })).toMatch(/^找不到「不存在」的公開訴訟文書。/);
    expect(await fails(LAWSUIT, 'get_lawsuit', {})).toBe('請提供 case');
    expect(await fails(LAWSUIT, 'get_lawsuit', { case: 'x'.repeat(250) })).toBe('請提供案號或文書字號');
  });
});
