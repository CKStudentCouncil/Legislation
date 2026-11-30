/**
 * The MCP tools: read-only, over the public laws and 公文 of law.cksc.tw.
 *
 * Each tool is { name, title, description, inputSchema, run(args) }. run returns a string (sent as text: law and document bodies read
 * far better that way than as escaped JSON) or plain data (sent as JSON). A ToolError is a refusal the AI can act on and goes back as
 * the tool's error text; anything else is a fault (./index logs and reports it).
 */
import type { DocumentSpecificIdentity } from '../../../src/ts/models';
import { canNameDocument, getCurrentReign, isLawsuitKey } from '../../../src/ts/shared-utils';
import {
  ToolError,
  allDocuments,
  allLaws,
  compareLaws,
  documentUrl,
  headingRank,
  isJudicial,
  issuedAt,
  lawType,
  lawsuitUrl,
  legislationUrl,
  readLaw,
  findLawsuit,
  readLawVersion,
  readPublicDocument,
  resolveCategory,
  resolveDocumentType,
  resolveOffices,
  type Article,
  type IndexedDocument,
  type Law,
  type PublicDocument,
} from './data';
import { articleKey, htmlToText, normalize, occurrences, parseTaipeiDate, searchTerms, snippet, taipeiDate, taipeiDateTime } from './text';

// Characters one answer may hold. Chinese runs about a token a character, and clients cap a tool result near 25,000 tokens (Claude Code's
// default), so a long law (訴訟典 is 56,000 characters) is paged rather than sent whole.
export const OUTPUT_BUDGET = 20_000;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Record<string, unknown>): Promise<string | object>;
}

/* ---------- arguments ---------- */

function optionalString(args: Record<string, unknown>, name: string, max = 200): string | undefined {
  const value = args[name];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new ToolError(`${name} 必須是字串`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ToolError(`${name} 最多 ${max} 個字`);
  return trimmed || undefined;
}

function requiredString(args: Record<string, unknown>, name: string, max = 200): string {
  const value = optionalString(args, name, max);
  if (value === undefined) throw new ToolError(`請提供 ${name}`);
  return value;
}

/** A string or a list of them; numbers are accepted too (articles: [6, 7]). */
function stringList(args: Record<string, unknown>, name: string, maxItems = 50): string[] {
  const value = args[name];
  if (value === undefined || value === null || value === '') return [];
  const items = Array.isArray(value) ? value : [value];
  if (items.length > maxItems) throw new ToolError(`${name} 最多 ${maxItems} 項`);
  return items.map((item) => {
    if ((typeof item !== 'string' && typeof item !== 'number') || String(item).trim() === '' || String(item).length > 100) {
      throw new ToolError(`${name} 必須是字串或字串陣列`);
    }
    return String(item).trim();
  });
}

function integer(args: Record<string, unknown>, name: string, fallback: number, min: number, max: number): number {
  const value = args[name];
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new ToolError(`${name} 必須是數字`);
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

function boolean(args: Record<string, unknown>, name: string): boolean | undefined {
  const value = args[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw new ToolError(`${name} 必須是 true 或 false`);
  return value;
}

/** What follows `marker` in a law.cksc.tw URL, decoded; the input itself when it is not such a URL. */
function fromSiteUrl(input: string, marker: string): string {
  if (!/^https?:\/\//i.test(input)) return input;
  const at = input.indexOf(marker);
  if (at < 0) return input;
  const rest = input.slice(at + marker.length).split(/[?#]/)[0];
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

const unique = <T>(items: T[]) => [...new Set(items)];

/** As many of `items` as fit the output budget, in order, and always the first. */
function fit<T>(items: T[]): T[] {
  const kept: T[] = [];
  let size = 0;
  for (const item of items) {
    const itemSize = JSON.stringify(item).length;
    if (kept.length > 0 && size + itemSize > OUTPUT_BUDGET) break;
    kept.push(item);
    size += itemSize;
  }
  return kept;
}

/* ---------- laws as text ---------- */

const lawStatus = (law: Law) => (law.frozenBy ? '已遭凍結或失效' : '現行');

function lawHeader(law: Law): string {
  return [
    `${law.frozenBy ? '（失效）' : ''}${law.name}`,
    `id：${law.id}｜類別：${law.category?.translation ?? '未分類'}｜位階：${lawType(law).translation}｜狀態：${lawStatus(law)}`,
    ...(law.frozenBy ? [`本法令部分或全文已遭凍結或失效，詳見 ${law.frozenBy}`] : []),
    ...(law.createdAt ? [`制定日期：${taipeiDate(law.createdAt)}`] : []),
    `網址：${legislationUrl(law.id)}`,
  ].join('\n');
}

function renderArticle(article: Article): string {
  if (headingRank(article) !== undefined) {
    return `${article.title}${article.subtitle ? `\u3000${article.subtitle}` : ''}${article.deleted ? '（刪除）' : ''}`;
  }
  if (article.deleted) return `${article.title}（刪除）`;
  const lines = [`${article.title}${article.subtitle ? `【${article.subtitle}】` : ''}`];
  if (article.frozenBy) lines.push(`〔本條文部分或全文已遭凍結或失效，詳見 ${article.frozenBy}〕`);
  if (article.content) lines.push(article.content);
  for (const r of article.resolutionUrls) lines.push(`〔相關決議：${r.title ? `${r.title} ` : ''}${r.url}〕`);
  return lines.join('\n');
}

function historyBlock(law: Law): string | null {
  if (law.history.length === 0) return null;
  const lines = law.history.map((h) => {
    const parts = [`- ${taipeiDate(h.amendedAt) ?? '日期不明'}\u3000${h.brief}${h.totalAmendment ? '（全文修正）' : ''}`];
    if (h.link) parts.push(`公文：${h.link}`);
    if (h.versionId) parts.push(`［version_id: ${h.versionId}］`);
    return parts.join('\u3000');
  });
  return `〔立法沿革〕（標有 version_id 的沿革存有當時的條文全文，可用 get_legislation_version 讀取、比較修正前後）\n${lines.join('\n')}`;
}

/** The parts of a law after its header, in the page's order, as blocks that are never split across pages. */
function lawBlocks(law: Law, articles: Article[], withExtras: boolean): string[] {
  const blocks: string[] = [];
  if (withExtras && law.preface) blocks.push(`〔前言〕\n${law.preface}`);
  if (articles.length > 0) blocks.push(...articles.map(renderArticle));
  if (!withExtras) return blocks;
  if (law.resolutionUrls.length > 0) {
    blocks.push(`〔相關決議〕\n${law.resolutionUrls.map((r) => `- ${r.title ? `${r.title} ` : ''}${r.url}`).join('\n')}`);
  }
  const history = historyBlock(law);
  if (history) blocks.push(history);
  for (const a of law.addendum) {
    blocks.push(`〔${taipeiDate(a.createdAt) ?? ''} 通過附帶決議 ${a.content.length} 項〕\n${a.content.map((c, i) => `${i + 1}. ${c}`).join('\n')}`);
  }
  if (law.attachments.length > 0) {
    blocks.push(`〔附件〕\n${law.attachments.map((a, i) => `${i + 1}. ${a.description ? `${a.description}：` : ''}${a.urls.join(' ')}`).join('\n')}`);
  }
  return blocks;
}

/** As many blocks from `start` as fit the budget after `header`, and a note on where to go on when they do not all fit. */
function page(header: string, blocks: string[], start: number, toolHint: string): string {
  if (start >= blocks.length && blocks.length > 0)
    throw new ToolError(`start 超出範圍：這份內容只有 ${blocks.length} 段（0 到 ${blocks.length - 1}）`);
  const out = [header];
  let size = header.length;
  let i = start;
  for (; i < blocks.length; i++) {
    if (i > start && size + blocks[i].length + 2 > OUTPUT_BUDGET) break;
    out.push(blocks[i]);
    size += blocks[i].length + 2;
  }
  if (i < blocks.length) {
    out.push(`……（內容過長，到此為止：已列出第 ${start} 到第 ${i - 1} 段，共 ${blocks.length} 段。用 start: ${i} 繼續讀，${toolHint}）`);
  }
  return out.join('\n\n');
}

/**
 * The articles `requested` names, in the law's order: an article (6, 第 10 條之 1) is itself, a heading (第二章) brings everything under it.
 * Reports what named nothing.
 */
function selectArticles(content: Article[], requested: string[]): { selected: Article[]; missing: string[] } {
  const keys = content.map((a) => articleKey(a.title));
  const picked = new Set<number>();
  const missing: string[] = [];
  for (const wanted of requested) {
    const key = articleKey(wanted);
    const positions = key ? keys.flatMap((k, i) => (k === key ? [i] : [])) : [];
    if (positions.length === 0) missing.push(wanted);
    for (const at of positions) {
      picked.add(at);
      const rank = headingRank(content[at]);
      if (rank === undefined) continue;
      for (let i = at + 1; i < content.length; i++) {
        const r = headingRank(content[i]);
        if (r !== undefined && r <= rank) break;
        picked.add(i);
      }
    }
  }
  return { selected: [...picked].sort((a, b) => a - b).map((i) => content[i]), missing };
}

async function findLaw(args: Record<string, unknown>): Promise<Law> {
  const id = optionalString(args, 'id', 300);
  const name = optionalString(args, 'name', 100);
  if (id) {
    const key = fromSiteUrl(id, '/legislation/').trim().toUpperCase();
    const law = canNameDocument(key) ? await readLaw(key) : null;
    if (law) return law;
    throw new ToolError(`找不到 id 為「${id}」的法令。用 list_legislation 查看所有法令的 id，或改用 name。`);
  }
  if (name) {
    const laws = await allLaws.get();
    const wanted = normalize(name);
    const exact = laws.filter((l) => normalize(l.name) === wanted);
    const candidates = exact.length > 0 ? exact : laws.filter((l) => normalize(l.name).includes(wanted));
    if (candidates.length === 1) return (await readLaw(candidates[0].id)) ?? candidates[0];
    if (candidates.length > 1) {
      throw new ToolError(
        `有 ${candidates.length} 部法令的名稱包含「${name}」，請用 id 指定：\n${candidates.map((l) => `- ${l.id} ${l.name}`).join('\n')}`,
      );
    }
    throw new ToolError(`找不到名稱包含「${name}」的法令。用 list_legislation 看全部法令，或用 search_legislation 搜尋條文。`);
  }
  throw new ToolError('請提供 id（例如 CO001）或 name（法令名稱或其中一段）');
}

/* ---------- documents ---------- */

const office = (identity: DocumentSpecificIdentity | undefined) => identity?.translation ?? '';
const sender = (doc: PublicDocument) => [office(doc.from), doc.fromName].filter(Boolean).join(' ');

function documentSummary(doc: PublicDocument) {
  return {
    id: doc.id,
    type: doc.type?.translation ?? null,
    subject: doc.subject,
    from: sender(doc) || null,
    reign: doc.reign || null,
    issued: taipeiDate(issuedAt(doc)),
    url: documentUrl(doc.id),
  };
}

function renderDocument(doc: PublicDocument): string {
  const recipients = [...doc.to.map(office), ...doc.toOther].filter(Boolean);
  const copies = [...doc.cc.map(office), ...doc.ccOther].filter(Boolean);
  const lines = [doc.id, `類型：${doc.type?.translation ?? '未知'}`, `主旨：${doc.subject}`, `發文者：${sender(doc) || '未載'}`];
  if (doc.secretary || doc.secretaryName) lines.push(`秘書：${[office(doc.secretary), doc.secretaryName].filter(Boolean).join(' ')}`);
  if (recipients.length > 0) lines.push(`受文者：${recipients.join('、')}`);
  if (copies.length > 0) lines.push(`副本：${copies.join('、')}`);
  if (doc.meetingTime) lines.push(`會議時間：${taipeiDateTime(doc.meetingTime)}`);
  if (doc.location) lines.push(`會議地點：${doc.location}`);
  lines.push(`發布時間：${taipeiDateTime(issuedAt(doc)) ?? '未載'}（臺灣時間）`);
  if (doc.reign) lines.push(`屆期：${doc.reign}`);
  const lawsuit = doc.lawsuitRoot || doc.prosecutionId;
  if (lawsuit) lines.push(`所屬案件：${lawsuit}（get_lawsuit 可讀整個案件的文書）`);
  lines.push(`網址：${documentUrl(doc.id)}`);
  if (doc.attachments.length > 0) {
    lines.push('附件（內容不在此，請開啟連結）：');
    doc.attachments.forEach((a, i) => lines.push(`${i + 1}. ${a.description ? `${a.description}：` : ''}${a.urls.join(' ')}`));
  }
  const header = lines.join('\n');
  let body = htmlToText(doc.html) || '（無內文）';
  const room = OUTPUT_BUDGET - header.length - 200;
  if (body.length > room) body = `${body.slice(0, room)}\n……（內文過長，只列出前 ${room} 字；全文見網址）`;
  return `${header}\n\n內文：\n${body}`;
}

function matchesOffices(identities: DocumentSpecificIdentity[], wanted: Set<string>): boolean {
  return identities.some((identity) => wanted.has(identity.firebase));
}

/* ---------- the tools ---------- */

const CATEGORY_HELP =
  '法令類別，可填代碼或中文：Constitution（憲章, CO）、Chairman（主席與副主席, CH）、ExecutiveDepartment（行政部門, ED）、StudentCouncil（班代大會, SC）、' +
  'JudicialCommittee（評議委員會, JC）、ExecutiveOrder（行政命令, EO）、StudentCouncilOrder（班代大會命令, SCO）、JudicialCommitteeOrder（評議委員會命令, JCO）、' +
  'VotingCommitteeOrder（選舉委員會命令, VCO）';

const ARTICLES_HELP =
  '只讀這些條文或章節，例如 ["6", "第十條之一", "第二章"]。條次可用阿拉伯或中文數字；指定章、節、編會帶出其下所有條文。不填則讀全文。';

const searchLegislation: Tool = {
  name: 'search_legislation',
  title: '搜尋法令條文',
  description:
    '在所有法令（憲章、法律、命令）的條文中搜尋關鍵字，回傳符合的條文（含條次、條文內容、所在章節與網址）。' +
    '多個關鍵字以空白分隔時，條文須同時包含全部關鍵字。不知道規定在哪部法令時先用這個；知道法令後用 get_legislation 讀全文或前後條文。',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '關鍵字，例如「罷免 連署」「預算 審議」。比對時不分全形半形，台與臺視為相同。' },
      category: { type: 'string', description: `只搜尋這個類別。${CATEGORY_HELP}` },
      include_deleted: { type: 'boolean', description: '也搜尋已刪除的條文（預設 false）' },
      limit: { type: 'integer', description: '最多回傳幾條（預設 20，最多 50）' },
    },
    required: ['query'],
  },
  async run(args) {
    const query = requiredString(args, 'query');
    const terms = searchTerms(query);
    if (terms.length === 0) throw new ToolError('query 不能只有空白或標點');
    const categoryInput = optionalString(args, 'category');
    const category = categoryInput ? resolveCategory(categoryInput) : undefined;
    const includeDeleted = boolean(args, 'include_deleted') ?? false;
    const limit = integer(args, 'limit', 20, 1, 50);

    const laws = (await allLaws.get()).filter((law) => !category || law.category === category);
    const nameMatches = laws.filter((law) => terms.every((t) => normalize(law.name).includes(t)));
    const hits: { law: Law; article: Article; heading: string; score: number }[] = [];
    for (const law of laws) {
      let headings: string[] = [];
      for (const article of law.content) {
        const rank = headingRank(article);
        if (rank !== undefined) {
          headings = headings.slice(0, rank);
          headings[rank] = `${article.title}${article.subtitle ? ` ${article.subtitle}` : ''}`;
          continue;
        }
        if (article.deleted && !includeDeleted) continue;
        const subtitle = normalize(article.subtitle);
        const body = normalize(article.content);
        const haystack = `${normalize(article.title)}\n${subtitle}\n${body}`;
        if (!terms.every((t) => haystack.includes(t))) continue;
        const score = terms.reduce((sum, t) => sum + occurrences(body, t) + (subtitle.includes(t) ? 3 : 0), 0);
        hits.push({ law, article, heading: headings.filter(Boolean).join(' / '), score });
      }
    }
    hits.sort((a, b) => b.score - a.score || compareLaws(a.law, b.law) || a.article.index - b.article.index);
    const articles = fit(
      hits.slice(0, limit).map(({ law, article, heading }) => {
        const status = [article.deleted ? '已刪除' : '', article.frozenBy ? '條文遭凍結或失效' : '', law.frozenBy ? '法令遭凍結或失效' : ''];
        return {
          legislation_id: law.id,
          legislation: law.name,
          article: article.title,
          ...(article.subtitle ? { subtitle: article.subtitle } : {}),
          ...(heading ? { heading } : {}),
          ...(status.some(Boolean) ? { status: status.filter(Boolean) } : {}),
          text: article.content.length <= 400 ? article.content : snippet(article.content, terms, 150),
          url: legislationUrl(law.id, article.index),
        };
      }),
    );
    let note: string | undefined;
    if (hits.length === 0) note = '沒有同時包含所有關鍵字的條文。試著減少或換個關鍵字（例如用「罷免」而非「罷免案」）。';
    else if (hits.length > articles.length) {
      note = `還有 ${hits.length - articles.length} 條符合；可加上 category 或更多關鍵字縮小範圍${articles.length < limit ? '' : '，或提高 limit（最多 50）'}。`;
    }
    return {
      query,
      total: hits.length,
      returned: articles.length,
      // A term every name shares (臺北市, 班聯會) would otherwise list all fifty laws here.
      ...(nameMatches.length > 0 && nameMatches.length <= 10
        ? { legislation_with_matching_name: nameMatches.map((l) => ({ id: l.id, name: l.name, url: legislationUrl(l.id) })) }
        : {}),
      articles,
      ...(note ? { note } : {}),
    };
  },
};

const listLegislation: Tool = {
  name: 'list_legislation',
  title: '列出法令',
  description: '列出所有法令（憲章、法律、命令）的 id、名稱、類別、位階、狀態（現行或已遭凍結或失效）、條數、制定與最後修正日期及網址。',
  inputSchema: {
    type: 'object',
    properties: {
      category: { type: 'string', description: `只列這個類別。${CATEGORY_HELP}` },
      name: { type: 'string', description: '只列名稱包含這段文字的法令，例如「選舉」' },
    },
  },
  async run(args) {
    const categoryInput = optionalString(args, 'category');
    const category = categoryInput ? resolveCategory(categoryInput) : undefined;
    const name = optionalString(args, 'name', 100);
    const laws = (await allLaws.get())
      .filter((law) => !category || law.category === category)
      .filter((law) => !name || normalize(law.name).includes(normalize(name)));
    return {
      total: laws.length,
      legislation: laws.map((law) => {
        const lastAmended = law.history[law.history.length - 1]?.amendedAt;
        return {
          id: law.id,
          name: law.name,
          category: law.category?.translation ?? null,
          type: lawType(law).translation,
          status: lawStatus(law),
          articles: law.content.filter((a) => headingRank(a) === undefined && !a.deleted).length,
          enacted: taipeiDate(law.createdAt),
          last_amended: taipeiDate(lastAmended),
          url: legislationUrl(law.id),
        };
      }),
    };
  },
};

const getLegislation: Tool = {
  name: 'get_legislation',
  title: '讀取法令',
  description:
    '讀取一部法令的現行全文，或只讀指定的條文、章節。全文包含前言、條文（標示刪除、凍結或失效）、相關決議、立法沿革、附帶決議與附件。' +
    '用 id（例如 CO001）或名稱指定法令。過長的法令會分段回傳，依指示用 start 繼續讀。',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: '法令 id，例如 CO001（憲章）、ED005；也可貼上 law.cksc.tw/legislation/… 的網址' },
      name: { type: 'string', description: '法令名稱或其中一段，例如「預算法」「班代大會組織法」（沒有 id 時用）' },
      articles: { type: 'array', items: { type: 'string' }, description: ARTICLES_HELP },
      include_history: { type: 'boolean', description: '是否附上前言、立法沿革、附帶決議與附件（預設：讀全文時附上，指定 articles 時不附）' },
      start: { type: 'integer', description: '分段讀取時從第幾段開始（上一次回傳的結尾會告訴你）' },
    },
  },
  async run(args) {
    const law = await findLaw(args);
    const requested = stringList(args, 'articles');
    const withExtras = boolean(args, 'include_history') ?? requested.length === 0;
    let articles = law.content;
    let missingNote = '';
    if (requested.length > 0) {
      const { selected, missing } = selectArticles(law.content, requested);
      if (selected.length === 0) {
        throw new ToolError(`「${law.name}」沒有 ${requested.join('、')}。這部法令共 ${law.content.length} 項條文與章節；不指定 articles 可讀全文。`);
      }
      articles = selected;
      if (missing.length > 0) missingNote = `\n（找不到：${missing.join('、')}）`;
    }
    const blocks = lawBlocks(law, articles, withExtras);
    return page(lawHeader(law) + missingNote, blocks, integer(args, 'start', 0, 0, 100_000), '或用 articles 指定條次、章節');
  },
};

const getLegislationVersion: Tool = {
  name: 'get_legislation_version',
  title: '讀取法令過去的版本',
  description:
    '讀取法令在某次立法沿革時存下的條文全文（舊版條文），用來回答「修正前怎麼規定」或比較修正前後。' +
    'version_id 來自 get_legislation 立法沿革中標有 version_id 的項目；不是每次沿革都有存全文。',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: '法令 id，例如 CO001' },
      version_id: { type: 'string', description: '立法沿革上的 version_id，例如 202503041' },
      articles: { type: 'array', items: { type: 'string' }, description: ARTICLES_HELP },
      start: { type: 'integer', description: '分段讀取時從第幾段開始' },
    },
    required: ['id', 'version_id'],
  },
  async run(args) {
    const law = await findLaw({ id: requiredString(args, 'id', 300) });
    const versionId = requiredString(args, 'version_id', 50);
    const versions = law.history.filter((h) => h.versionId);
    const listVersions = () =>
      versions.length > 0
        ? `有存全文的沿革：\n${versions.map((h) => `- ${h.versionId}（${taipeiDate(h.amendedAt) ?? '日期不明'} ${h.brief}）`).join('\n')}`
        : '這部法令的立法沿革都沒有存全文。';
    const content = canNameDocument(versionId) ? await readLawVersion(law.id, versionId) : null;
    if (!content) throw new ToolError(`「${law.name}」沒有 version_id 為 ${versionId} 的版本。${listVersions()}`);
    const amendment = law.history.find((h) => h.versionId === versionId);
    let articles = content;
    let missingNote = '';
    const requested = stringList(args, 'articles');
    if (requested.length > 0) {
      const { selected, missing } = selectArticles(content, requested);
      if (selected.length === 0) throw new ToolError(`這個版本沒有 ${requested.join('、')}。`);
      articles = selected;
      if (missing.length > 0) missingNote = `\n（找不到：${missing.join('、')}）`;
    }
    const header = [
      lawHeader(law),
      `以下是 version_id ${versionId}${amendment ? `（${taipeiDate(amendment.amendedAt) ?? '日期不明'}：${amendment.brief}）` : ''} 時存下的條文，不一定是現行條文；現行條文請用 get_legislation。`,
    ].join('\n');
    return page(header + missingNote, articles.map(renderArticle), integer(args, 'start', 0, 0, 100_000), '或用 articles 指定條次、章節');
  },
};

const searchDocuments: Tool = {
  name: 'search_documents',
  title: '搜尋公文',
  description:
    '搜尋已發布的公開公文（公告、命令、函、咨、會議記錄、開會通知，以及評議委員會的決議、釋字、裁判書等法庭文書）。' +
    '可依關鍵字（比對字號、主旨、發文者與內文）、類型、發文者、受文者、屆期、日期篩選，條件可以合併使用。回傳摘要，讀全文用 get_document。' +
    '結果反映最近幾分鐘內的資料。',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '關鍵字，以空白分隔時須全部符合，例如「預算 決算」' },
      type: {
        oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
        description:
          '公文類型（可多個），代碼或中文：Announcement（公告）、Order（命令）、Advisory（函）、Message（咨）、Record（會議記錄）、MeetingNotice（開會通知）、' +
          'JudicialCommitteeDecision（評議委員會決議）、JudicialCommitteeExplanation（評議委員會釋字）、CourtIndictment（起訴書）、CourtVerdict（裁判書）、' +
          'CourtReviewReport1/2/3（憲章審查審查報告）、CourtNotification、CourtDocuments、CourtScrolls、CourtAppeals（法庭文書-上）、CourtProsecutions（法庭文書-啟）',
      },
      from: {
        oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
        description:
          '發文者（可多個），機關或職位的中文名稱或代碼，例如「主席」「議長」「財政委員會」「憲章法庭」。填部門（行政部門、班代大會、評議委員會）會包含其下所有單位。',
      },
      to: {
        oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
        description: '受文者或副本收受者（可多個），寫法同 from',
      },
      reign: { type: 'string', description: `屆期，例如「80-1」（第 80 屆第 1 期間）或「80」（整屆）。現在是 ${getCurrentReign()}。` },
      since: { type: 'string', description: '發布日期起（含），YYYY-MM-DD，臺灣時間' },
      until: { type: 'string', description: '發布日期迄（含），YYYY-MM-DD，臺灣時間' },
      judicial: { type: 'boolean', description: 'true：只要評議委員會的文書（決議、釋字、法庭文書）；false：排除它們' },
      sort: { type: 'string', enum: ['relevance', 'newest', 'oldest'], description: '排序（有 query 時預設 relevance，否則 newest）' },
      limit: { type: 'integer', description: '最多回傳幾件（預設 20，最多 50）' },
      offset: { type: 'integer', description: '略過前幾件，用於翻頁' },
    },
  },
  async run(args) {
    const query = optionalString(args, 'query');
    const terms = query ? searchTerms(query) : [];
    const types = new Set(stringList(args, 'type', 20).map((t) => resolveDocumentType(t)));
    const senders = stringList(args, 'from', 20).map(resolveOffices);
    const recipients = stringList(args, 'to', 20).map(resolveOffices);
    const reign = optionalString(args, 'reign', 10);
    if (reign && !/^\d{2,3}(-[12])?$/.test(reign)) throw new ToolError('reign 的格式是「80-1」或「80」');
    const sinceInput = optionalString(args, 'since', 10);
    const untilInput = optionalString(args, 'until', 10);
    const since = sinceInput ? parseTaipeiDate(sinceInput) : null;
    const until = untilInput ? parseTaipeiDate(untilInput) : null;
    if ((sinceInput && !since) || (untilInput && !until)) throw new ToolError('since、until 的格式是 YYYY-MM-DD');
    const judicial = boolean(args, 'judicial');
    const sort = optionalString(args, 'sort', 20) ?? (terms.length > 0 ? 'relevance' : 'newest');
    if (!['relevance', 'newest', 'oldest'].includes(sort)) throw new ToolError('sort 只能是 relevance、newest 或 oldest');
    const limit = integer(args, 'limit', 20, 1, 50);
    const offset = integer(args, 'offset', 0, 0, 100_000);

    const matches: { entry: IndexedDocument; score: number }[] = [];
    for (const entry of await allDocuments.get()) {
      const { doc } = entry;
      if (types.size > 0 && (!doc.type || !types.has(doc.type))) continue;
      if (senders.length > 0 && !senders.some((wanted) => !!doc.from && wanted.has(doc.from.firebase))) continue;
      if (recipients.length > 0 && !recipients.some((wanted) => matchesOffices([...doc.to, ...doc.cc], wanted))) continue;
      if (reign && doc.reign !== reign && !doc.reign.startsWith(`${reign}-`)) continue;
      if (judicial !== undefined && isJudicial(doc) !== judicial) continue;
      const at = issuedAt(doc)?.valueOf();
      if (since && (at === undefined || at < since.valueOf())) continue;
      if (until && (at === undefined || at >= until.valueOf() + 24 * 60 * 60 * 1000)) continue;
      if (terms.length > 0 && !terms.every((t) => entry.haystack.includes(t))) continue;
      const subject = normalize(doc.subject);
      const id = normalize(doc.id);
      const score = terms.reduce((sum, t) => sum + occurrences(entry.haystack, t) + (subject.includes(t) ? 5 : 0) + (id.includes(t) ? 10 : 0), 0);
      matches.push({ entry, score });
    }
    const time = (m: { entry: IndexedDocument }) => issuedAt(m.entry.doc)?.valueOf() ?? 0;
    if (sort === 'oldest') matches.sort((a, b) => time(a) - time(b));
    else if (sort === 'newest') matches.sort((a, b) => time(b) - time(a));
    else matches.sort((a, b) => b.score - a.score || time(b) - time(a));

    const documents = fit(
      matches.slice(offset, offset + limit).map(({ entry: { doc, text } }) => ({
        ...documentSummary(doc),
        ...(terms.length > 0 ? { snippet: snippet(text, terms) } : {}),
        ...(doc.lawsuitRoot || doc.prosecutionId ? { lawsuit: doc.lawsuitRoot || doc.prosecutionId } : {}),
      })),
    );
    return {
      total: matches.length,
      offset,
      returned: documents.length,
      ...(offset + documents.length < matches.length ? { next_offset: offset + documents.length } : {}),
      documents,
      ...(matches.length === 0 ? { note: '沒有符合的公開公文。可以減少條件或關鍵字再試。' } : {}),
    };
  },
};

const getDocument: Tool = {
  name: 'get_document',
  title: '讀取公文',
  description: '用字號讀取一份已發布的公開公文全文，包含類型、主旨、發文者、受文者、副本、發布時間、附件連結與內文。',
  inputSchema: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        description: '公文字號，例如「建班主令字第0790100001號」「釋字第十八號」；也可貼上 law.cksc.tw/document/… 的網址',
      },
    },
    required: ['id'],
  },
  async run(args) {
    const input = requiredString(args, 'id', 300);
    const id = fromSiteUrl(input, '/document/');
    const candidates = unique([id, id.replace(/\s+/g, ''), id.normalize('NFKC').replace(/\s+/g, '')]).filter(canNameDocument);
    for (const candidate of candidates) {
      const doc = await readPublicDocument(candidate);
      if (doc) return renderDocument(doc);
    }
    // Close matches by 文號, the digits that are hard to get wrong, or by the ID as typed.
    const digits = id.normalize('NFKC').match(/\d{4,}/g) ?? [];
    const wanted = normalize(id);
    const close = (await allDocuments.get())
      .map((e) => e.doc)
      .filter((d) => (digits.length > 0 ? digits.some((n) => d.id.includes(n)) : normalize(d.id).includes(wanted)))
      .slice(0, 8);
    throw new ToolError(
      `找不到公開的公文「${input}」（字號不存在、尚未發布，或不是公開公文）。` +
        (close.length > 0 ? `相近的字號：\n${close.map((d) => `- ${d.id}：${d.subject}`).join('\n')}` : '可用 search_documents 搜尋。'),
    );
  },
};

const getLawsuit: Tool = {
  name: 'get_lawsuit',
  title: '讀取評委會案件',
  description:
    '讀取評議委員會一個訴訟案件的所有公開文書（聲請、受理、審查報告、裁判、上訴等），依時間排列。' +
    '可用案號，或案件中任一份文書的字號（例如啟字、上字、裁判書的字號）查詢。讀各文書全文用 get_document。',
  inputSchema: {
    type: 'object',
    properties: {
      case: {
        type: 'string',
        description:
          '案號或案件中任一份文書的字號，例如「憲啟字第0801001號」「審裁字第0801001號」；也可貼上 law.cksc.tw/document/judicial/lawsuit/… 的網址',
      },
    },
    required: ['case'],
  },
  async run(args) {
    const input = requiredString(args, 'case', 300);
    const key = fromSiteUrl(fromSiteUrl(input, '/document/judicial/lawsuit/'), '/document/').trim();
    if (!isLawsuitKey(key)) throw new ToolError('請提供案號或文書字號');
    const { root, docs } = await findLawsuit(key);
    if (docs.length === 0) {
      throw new ToolError(
        `找不到「${input}」的公開訴訟文書。可以用案號，或案件中任一份文書的字號（啟字、上字、裁判書等）查詢；也可以先用 search_documents 加 judicial: true 找。`,
      );
    }
    const ordered = [...docs].sort((a, b) => (issuedAt(a)?.valueOf() ?? 0) - (issuedAt(b)?.valueOf() ?? 0));
    return {
      case: root,
      url: lawsuitUrl(key),
      total: ordered.length,
      documents: ordered.map(documentSummary),
      note: '依發布時間排列。讀各文書全文用 get_document。',
    };
  },
};

export const TOOLS: Tool[] = [searchLegislation, listLegislation, getLegislation, getLegislationVersion, searchDocuments, getDocument, getLawsuit];

export const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.name, tool]));

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function toolList() {
  return TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { title, ...READ_ONLY } }));
}
