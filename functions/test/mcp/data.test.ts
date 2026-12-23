import { describe, expect, it, vi } from 'vitest';
import {
  Snapshot,
  ToolError,
  compareLaws,
  documentUrl,
  findEnum,
  headingRank,
  isJudicial,
  issuedAt,
  lawType,
  lawsuitUrl,
  legislationUrl,
  parseArticles,
  resolveCategory,
  resolveDocumentType,
  resolveEnum,
  resolveOffices,
  walk,
  type Article,
  type Law,
  type PublicDocument,
} from '../../src/mcp/data';
import { ContentType, DocumentSpecificIdentity, DocumentType, LegislationCategory, LegislationType } from '../../../src/ts/models';
import { loadMcp } from '../helpers/load-mcp';

// Constants of src/mcp/data.ts (private there): pinned here as literals so a change to one fails a test.
const CHECK_MS = 5 * 60_000;
const MAX_AGE_MS = 6 * 60 * 60_000;
const SETTLE_MS = 60_000;
const MINUTE = 60_000;

describe('URL builders', () => {
  it('build site URLs, keeping Chinese readable', () => {
    expect(legislationUrl('CO001')).toBe('https://law.cksc.tw/legislation/CO001');
    expect(documentUrl('建班主令字第0790100001號')).toBe('https://law.cksc.tw/document/建班主令字第0790100001號');
    expect(lawsuitUrl('憲啟字第0801001號')).toBe('https://law.cksc.tw/document/judicial/lawsuit/憲啟字第0801001號');
  });

  it('legislationUrl adds ?c=<index> for an article, including index 0', () => {
    expect(legislationUrl('CO001', 3)).toBe('https://law.cksc.tw/legislation/CO001?c=3');
    expect(legislationUrl('CO001', 0)).toBe('https://law.cksc.tw/legislation/CO001?c=0');
  });

  it('escapes only what would break a URL: % ? # and whitespace', () => {
    expect(documentUrl('a b')).toBe('https://law.cksc.tw/document/a%20b');
    expect(documentUrl('a\u3000b')).toBe('https://law.cksc.tw/document/a%E3%80%80b');
    expect(documentUrl('100%')).toBe('https://law.cksc.tw/document/100%25');
    expect(documentUrl('a#b?c')).toBe('https://law.cksc.tw/document/a%23b%3Fc');
  });

  it('does not escape a slash (no document ID holds one)', () => {
    expect(documentUrl('a/b')).toBe('https://law.cksc.tw/document/a/b');
  });
});

describe('parseArticles', () => {
  it('is empty for anything that is not an array', () => {
    expect(parseArticles(undefined)).toEqual([]);
    expect(parseArticles(null)).toEqual([]);
    expect(parseArticles('x')).toEqual([]);
    expect(parseArticles({})).toEqual([]);
  });

  it('copies fields by name, defaulting missing ones, and registers the type', () => {
    const [article] = parseArticles([
      {
        index: 4,
        type: 'Clause',
        title: '第 1 條',
        subtitle: '名稱',
        content: '內文',
        deleted: true,
        frozenBy: '決議',
        resolutionUrls: [{ title: '決議', url: 'https://x' }],
        authorEmail: 'secret@example.com',
      },
    ]);
    expect(article).toEqual({
      index: 4,
      type: ContentType.Clause,
      title: '第 1 條',
      subtitle: '名稱',
      content: '內文',
      deleted: true,
      frozenBy: '決議',
      resolutionUrls: [{ title: '決議', url: 'https://x' }],
    });
    expect(Object.keys(article)).not.toContain('authorEmail');
  });

  it('uses the position as the index when none is stored, and sorts by index', () => {
    const out = parseArticles([{ title: 'c', index: 2 }, { title: 'x' }, { title: 'a', index: 0 }]);
    // `x` is at position 1 and has no index.
    expect(out.map((a) => [a.index, a.title])).toEqual([
      [0, 'a'],
      [1, 'x'],
      [2, 'c'],
    ]);
  });

  it('treats only the boolean true as deleted', () => {
    const out = parseArticles([{ deleted: 'true' }, { deleted: 1 }, { deleted: true }, {}]);
    expect(out.map((a) => a.deleted)).toEqual([false, false, true, false]);
  });

  it('gives an unregistered or inherited type name as undefined, never a prototype member', () => {
    const out = parseArticles([{ type: 'Bogus' }, { type: 'constructor' }, { type: '__proto__' }, { type: 5 }, {}]);
    expect(out.map((a) => a.type)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('turns non-string text into the empty string and drops resolution URLs without a url', () => {
    const [a] = parseArticles([{ title: 5, content: null, resolutionUrls: [{ title: 't' }, { url: 'https://y' }, 'junk', null] }]);
    expect(a.title).toBe('');
    expect(a.content).toBe('');
    expect(a.resolutionUrls).toEqual([{ title: '', url: 'https://y' }]);
  });

  it('survives junk entries in the list', () => {
    const out = parseArticles([null, 7, 'x', [], { title: 'ok' }]);
    expect(out).toHaveLength(5);
    expect(out[4].title).toBe('ok');
  });
});

describe('headingRank / lawType / isJudicial / issuedAt', () => {
  const article = (type?: ContentType) => ({ type }) as Article;

  it('ranks 編 0, 章 1, 節 2, 款 3 and leaves articles unranked', () => {
    expect(headingRank(article(ContentType.Volume))).toBe(0);
    expect(headingRank(article(ContentType.Chapter))).toBe(1);
    expect(headingRank(article(ContentType.Section))).toBe(2);
    expect(headingRank(article(ContentType.Subsection))).toBe(3);
    expect(headingRank(article(ContentType.Clause))).toBeUndefined();
    expect(headingRank(article(ContentType.SpecialClause))).toBeUndefined();
  });

  it('reads an article with no registered type as an article', () => {
    expect(headingRank(article(undefined))).toBeUndefined();
  });

  it('lawType is the category type, and Law when there is no category', () => {
    expect(lawType({ category: LegislationCategory.Constitution } as Law)).toBe(LegislationType.Constitution);
    expect(lawType({ category: LegislationCategory.ExecutiveOrder } as Law)).toBe(LegislationType.Order);
    expect(lawType({ category: LegislationCategory.StudentCouncil } as Law)).toBe(LegislationType.Law);
    expect(lawType({} as Law)).toBe(LegislationType.Law);
  });

  it('isJudicial is true for Court… and JudicialCommittee… types only', () => {
    const doc = (type?: DocumentType) => ({ type }) as PublicDocument;
    expect(isJudicial(doc(DocumentType.CourtVerdict))).toBe(true);
    expect(isJudicial(doc(DocumentType.CourtReviewReport2))).toBe(true);
    expect(isJudicial(doc(DocumentType.JudicialCommitteeDecision))).toBe(true);
    expect(isJudicial(doc(DocumentType.JudicialCommitteeExplanation))).toBe(true);
    expect(isJudicial(doc(DocumentType.Order))).toBe(false);
    expect(isJudicial(doc(DocumentType.Record))).toBe(false);
    expect(isJudicial(doc(undefined))).toBe(false);
  });

  it('issuedAt is the publish time, else the creation time, else null', () => {
    const published = new Date('2025-01-01');
    const created = new Date('2024-01-01');
    expect(issuedAt({ publishedAt: published, createdAt: created } as PublicDocument)).toBe(published);
    expect(issuedAt({ publishedAt: null, createdAt: created } as PublicDocument)).toBe(created);
    expect(issuedAt({ publishedAt: null, createdAt: null } as PublicDocument)).toBeNull();
  });
});

describe('compareLaws', () => {
  const law = (id: string, category?: LegislationCategory) => ({ id, category }) as Law;

  it('orders by category as the enum lists it, then by id', () => {
    const laws = [
      law('SC002', LegislationCategory.StudentCouncil),
      law('CO001', LegislationCategory.Constitution),
      law('ED010', LegislationCategory.ExecutiveDepartment),
      law('ED002', LegislationCategory.ExecutiveDepartment),
      law('VCO001', LegislationCategory.VotingCommitteeOrder),
      law('EO001', LegislationCategory.ExecutiveOrder),
    ];
    expect(laws.sort(compareLaws).map((l) => l.id)).toEqual(['CO001', 'ED002', 'ED010', 'SC002', 'EO001', 'VCO001']);
  });

  it('puts a law with no category after every categorised one', () => {
    const laws = [law('ZZ', undefined), law('VCO001', LegislationCategory.VotingCommitteeOrder), law('AA', undefined)];
    expect(laws.sort(compareLaws).map((l) => l.id)).toEqual(['VCO001', 'AA', 'ZZ']);
  });
});

describe('findEnum / resolveEnum', () => {
  const values = {
    Alpha: { firebase: 'Alpha', translation: '甲' },
    Beta: { firebase: 'Beta', translation: '乙', tag: 'x' },
    Gamma: { firebase: 'Gamma', translation: '丙', tag: 'x' },
  };
  const aliases = (m: { firebase: string }) => (m.firebase === 'Alpha' ? ['a', ''] : ['x']);

  it('matches the key or the Chinese name, after normalize (case, width, 台/臺)', () => {
    expect(findEnum(values, 'alpha')?.firebase).toBe('Alpha');
    expect(findEnum(values, 'ＡＬＰＨＡ')?.firebase).toBe('Alpha');
    expect(findEnum(values, '乙')?.firebase).toBe('Beta');
    expect(findEnum(values, ' 丙 ')?.firebase).toBe('Gamma');
    expect(findEnum({ T: { firebase: 'T', translation: '台北' } }, '臺北')?.firebase).toBe('T');
  });

  it('falls back to aliases only when nothing matches exactly', () => {
    expect(findEnum(values, 'a', aliases)?.firebase).toBe('Alpha');
    // `乙` is an exact match even though 'x' aliases it too.
    expect(findEnum(values, '乙', aliases)?.firebase).toBe('Beta');
  });

  it('is null for no match and for an ambiguous alias', () => {
    expect(findEnum(values, 'zzz')).toBeNull();
    expect(findEnum(values, 'x', aliases)).toBeNull();
  });

  it('ignores empty aliases (an empty input does not match them)', () => {
    expect(findEnum(values, '', aliases)).toBeNull();
  });

  it('resolveEnum returns the member, or throws a ToolError that tells what to write', () => {
    expect(resolveEnum(values, 'Alpha', '字母').firebase).toBe('Alpha');
    expect(() => resolveEnum(values, 'x', '字母', aliases)).toThrowError(ToolError);
    expect(() => resolveEnum(values, 'x', '字母', aliases)).toThrowError('「x」可以指 Beta（乙）、Gamma（丙），請寫明是哪一個。');
    expect(() => resolveEnum(values, 'nope', '字母')).toThrowError('找不到字母「nope」。可用的值：Alpha（甲）、Beta（乙）、Gamma（丙）');
  });

  it('ToolError is a plain Error subclass', () => {
    const error = new ToolError('x');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('x');
  });
});

describe('resolveCategory', () => {
  it('takes the key, the Chinese name or the ID prefix', () => {
    expect(resolveCategory('Constitution')).toBe(LegislationCategory.Constitution);
    expect(resolveCategory('憲章')).toBe(LegislationCategory.Constitution);
    expect(resolveCategory('CO')).toBe(LegislationCategory.Constitution);
    expect(resolveCategory('co')).toBe(LegislationCategory.Constitution);
    expect(resolveCategory('SCO')).toBe(LegislationCategory.StudentCouncilOrder);
    expect(resolveCategory('選舉委員會命令')).toBe(LegislationCategory.VotingCommitteeOrder);
    expect(resolveCategory('班代大會命令')).toBe(LegislationCategory.StudentCouncilOrder);
  });

  it('is exact: a key wins over a longer name that merely starts with it', () => {
    expect(resolveCategory('班代大會')).toBe(LegislationCategory.StudentCouncil);
  });

  it('throws a ToolError listing every accepted value', () => {
    expect(() => resolveCategory('nonsense')).toThrowError(ToolError);
    expect(() => resolveCategory('nonsense')).toThrowError(/找不到法令類別「nonsense」。可用的值：Constitution（憲章）/);
    expect(() => resolveCategory('nonsense')).toThrowError(/VotingCommitteeOrder（選舉委員會命令）$/);
  });
});

describe('resolveDocumentType', () => {
  it('takes the key, the Chinese name, the 字, or the 字 plus 字', () => {
    expect(resolveDocumentType('Order')).toBe(DocumentType.Order);
    expect(resolveDocumentType('命令')).toBe(DocumentType.Order);
    expect(resolveDocumentType('令')).toBe(DocumentType.Order);
    expect(resolveDocumentType('令字')).toBe(DocumentType.Order);
    expect(resolveDocumentType('公告')).toBe(DocumentType.Announcement);
    expect(resolveDocumentType('函')).toBe(DocumentType.Advisory);
    expect(resolveDocumentType('咨')).toBe(DocumentType.Message);
  });

  it('accepts both spellings of 會議記錄/紀錄', () => {
    expect(resolveDocumentType('會議記錄')).toBe(DocumentType.Record);
    expect(resolveDocumentType('會議紀錄')).toBe(DocumentType.Record);
    expect(resolveDocumentType('錄')).toBe(DocumentType.Record);
  });

  it('accepts a 評議委員會 type without its department prefix', () => {
    expect(resolveDocumentType('評議委員會決議')).toBe(DocumentType.JudicialCommitteeDecision);
    expect(resolveDocumentType('決議')).toBe(DocumentType.JudicialCommitteeDecision);
    expect(resolveDocumentType('決')).toBe(DocumentType.JudicialCommitteeDecision);
    expect(resolveDocumentType('釋字')).toBe(DocumentType.JudicialCommitteeExplanation);
    expect(resolveDocumentType('釋')).toBe(DocumentType.JudicialCommitteeExplanation);
  });

  it('resolves the court types by their unique 字', () => {
    expect(resolveDocumentType('訴')).toBe(DocumentType.CourtIndictment);
    expect(resolveDocumentType('判')).toBe(DocumentType.CourtVerdict);
    expect(resolveDocumentType('卷')).toBe(DocumentType.CourtScrolls);
    expect(resolveDocumentType('上')).toBe(DocumentType.CourtAppeals);
    expect(resolveDocumentType('啟')).toBe(DocumentType.CourtProsecutions);
    expect(resolveDocumentType('CourtVerdict')).toBe(DocumentType.CourtVerdict);
  });

  it('asks which one when a 字 is shared (通: 開會通知 and 法庭文書-通; 文: four types)', () => {
    expect(() => resolveDocumentType('通')).toThrowError(/可以指 MeetingNotice（開會通知）、CourtNotification（法庭文書-通）/);
    expect(() => resolveDocumentType('文')).toThrowError(/CourtReviewReport1.*CourtReviewReport2.*CourtReviewReport3.*CourtDocuments/);
  });

  it('refuses an unknown type with the accepted values', () => {
    expect(() => resolveDocumentType('不存在')).toThrowError(/找不到公文類型「不存在」。可用的值：Announcement（公告）/);
  });
});

describe('resolveOffices', () => {
  it('names one office for a specific name or key', () => {
    expect([...resolveOffices('議長')]).toEqual(['Speaker']);
    expect([...resolveOffices('Speaker')]).toEqual(['Speaker']);
    expect([...resolveOffices('財政委員會')]).toEqual(['FinancialCommittee']);
    expect([...resolveOffices('憲章法庭')]).toHaveLength(1);
  });

  it('expands a department to everyone in it', () => {
    const council = resolveOffices('班代大會');
    expect(council.has('Speaker')).toBe(true);
    expect(council.has('StudentCouncil')).toBe(true);
    expect(council.has('FinancialCommittee')).toBe(true);
    expect(council.has('Chairman')).toBe(false);
    const executive = resolveOffices('行政部門');
    expect(executive.has('ExecutiveDepartment')).toBe(true);
    expect(executive.has('Speaker')).toBe(false);
    const judicial = resolveOffices('評議委員會');
    expect(judicial.has('JudicialCommitteeChairman')).toBe(true);
    expect(judicial.has('GeneralCourt')).toBe(true);
  });

  it('leaves 其他 out of every department, though models.ts files it under 班代大會', () => {
    expect(DocumentSpecificIdentity.Other.generic.firebase).toBe('StudentCouncil');
    expect(resolveOffices('班代大會').has('Other')).toBe(false);
    // ... but it can still be asked for by name.
    expect([...resolveOffices('其他')]).toEqual(['Other']);
  });

  it('an office the department list shares is expanded by its own key, not the department', () => {
    // `Chairman` is both an office and a department with the same key; the department branch applies and holds only that office.
    expect([...resolveOffices('Chairman')]).toEqual(['Chairman']);
  });

  it('throws a ToolError for an unknown name', () => {
    expect(() => resolveOffices('不存在')).toThrowError(ToolError);
    expect(() => resolveOffices('不存在')).toThrowError(/找不到機關或職位「不存在」/);
  });
});

describe('walk (the lawsuit chain walk, over the public snapshot)', () => {
  const corpus = (links: Record<string, string>) =>
    new Map(Object.entries(links).map(([id, prosecutionId]) => [id, { id, prosecutionId } as PublicDocument]));

  it('ends at a key that names no document', async () => {
    expect(await walk(corpus({}), '確字第1號')).toBe('確字第1號');
  });

  it('ends at a document that points nowhere', async () => {
    expect(await walk(corpus({ 政字第3號: '' }), '政字第3號')).toBe('政字第3號');
  });

  it('follows a chain of the three key kinds: verdict -> 上字 -> 啟字 -> case number', async () => {
    const byId = corpus({
      政判字第9號: '上字第2號',
      上字第2號: '政字第3號',
      政字第3號: '確字第1號',
    });
    expect(await walk(byId, '政判字第9號')).toBe('確字第1號');
    expect(await walk(byId, '上字第2號')).toBe('確字第1號');
    expect(await walk(byId, '政字第3號')).toBe('確字第1號');
    expect(await walk(byId, '確字第1號')).toBe('確字第1號');
  });

  it('ends a cycle at its least key, from any entry point, including a document leading into it', async () => {
    const byId = corpus({ b: 'c', c: 'a', a: 'b', entry: 'c' });
    for (const key of ['a', 'b', 'c', 'entry']) expect(await walk(byId, key)).toBe('a');
  });

  it('a self-pointing document is its own root', async () => {
    expect(await walk(corpus({ x: 'x' }), 'x')).toBe('x');
  });

  it('gives up after 32 hops and returns the key it reached', async () => {
    const links: Record<string, string> = {};
    for (let i = 0; i < 100; i++) links[`k${i}`] = `k${i + 1}`;
    // 32 keys are visited (k0..k31) and the walk returns the next one, k32.
    expect(await walk(corpus(links), 'k0')).toBe('k32');
  });

  it('follows a chain of exactly 32 documents to its true end', async () => {
    const links: Record<string, string> = {};
    for (let i = 0; i < 31; i++) links[`k${i}`] = `k${i + 1}`;
    // k0..k30 point on, k31 is not a document: 32 keys are visited and k31 is the answer.
    expect(await walk(corpus(links), 'k0')).toBe('k31');
  });

  it('stops at an unusable prosecutionId (empty, too long) even when it is a string', async () => {
    expect(await walk(corpus({ a: '' }), 'a')).toBe('a');
    expect(await walk(corpus({ a: 'x'.repeat(201) }), 'a')).toBe('a');
    expect(await walk(corpus({ a: 'x'.repeat(200) }), 'a')).toBe('x'.repeat(200));
  });
});

describe('Snapshot', () => {
  /** A snapshot over a counter, with a controllable clock and stamp. `stamp` may be a number, null, or an Error to throw. */
  function setup(initial: { now?: number; stamp?: number | null | Error } = {}) {
    const state = { now: initial.now ?? 10_000_000, stamp: initial.stamp === undefined ? 0 : initial.stamp };
    const load = vi.fn(async () => ({ n: load.mock.calls.length }));
    const readStamp = vi.fn(async () => {
      if (state.stamp instanceof Error) throw state.stamp;
      return state.stamp;
    });
    const snapshot = new Snapshot(load, readStamp, () => state.now);
    return { state, load, readStamp, snapshot };
  }

  it('loads on first use, after reading the stamp (stamp first, so a change that lands mid-load is seen next check)', async () => {
    const order: string[] = [];
    const snapshot = new Snapshot(
      async () => {
        order.push('load');
        return 1;
      },
      async () => {
        order.push('stamp');
        return 0;
      },
      () => 1_000_000,
    );
    expect(await snapshot.get()).toBe(1);
    expect(order).toEqual(['stamp', 'load']);
  });

  it('answers from memory, with no stamp read and no load, for SNAPSHOT_CHECK_MS (5 min)', async () => {
    const { state, load, readStamp, snapshot } = setup();
    const first = await snapshot.get();
    state.now += CHECK_MS - 1;
    expect(await snapshot.get()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    expect(readStamp).toHaveBeenCalledTimes(1);
  });

  it('after SNAPSHOT_CHECK_MS it reads the stamp and, when it has not moved, keeps the value', async () => {
    const { state, load, readStamp, snapshot } = setup();
    const first = await snapshot.get();
    state.now += CHECK_MS;
    expect(await snapshot.get()).toBe(first);
    expect(readStamp).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
    // The check restarted the 5 minutes.
    state.now += CHECK_MS - 1;
    await snapshot.get();
    expect(readStamp).toHaveBeenCalledTimes(2);
    state.now += 1;
    await snapshot.get();
    expect(readStamp).toHaveBeenCalledTimes(3);
  });

  it('reloads when the stamp has moved', async () => {
    const { state, load, snapshot } = setup({ stamp: 100 });
    const first = await snapshot.get();
    state.now += CHECK_MS;
    state.stamp = 200;
    const second = await snapshot.get();
    expect(second).not.toBe(first);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reloads when the stamp moved to an OLDER value too (any difference counts)', async () => {
    const { state, load, snapshot } = setup({ stamp: 200 });
    await snapshot.get();
    state.now += CHECK_MS;
    state.stamp = 100;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reloads at every check while the stamp is unreadable (null), because null is never trusted', async () => {
    const { state, load, snapshot } = setup({ stamp: null });
    await snapshot.get();
    for (let i = 2; i <= 4; i++) {
      state.now += CHECK_MS;
      await snapshot.get();
      expect(load).toHaveBeenCalledTimes(i);
    }
  });

  it('treats a stamp read that throws as unreadable', async () => {
    const { state, load, snapshot } = setup({ stamp: new Error('offline') });
    await snapshot.get();
    state.now += CHECK_MS;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reloads once more a snapshot that was loaded within SNAPSHOT_SETTLE_MS (1 min) of its stamp, then keeps it', async () => {
    const now = 10_000_000;
    const { state, load, snapshot } = setup({ now, stamp: now - 10_000 });
    await snapshot.get(); // loaded 10 s after the change
    state.now += CHECK_MS;
    await snapshot.get(); // same stamp, but loaded too soon after it: reload
    expect(load).toHaveBeenCalledTimes(2);
    state.now += CHECK_MS;
    await snapshot.get(); // now loaded 5 min after the stamp: kept
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('the settle test is >= 60 s: exactly 60 s after the stamp is kept, 1 ms short is not', async () => {
    const now = 10_000_000;
    const exact = setup({ now, stamp: now - SETTLE_MS });
    await exact.snapshot.get();
    exact.state.now += CHECK_MS;
    await exact.snapshot.get();
    expect(exact.load).toHaveBeenCalledTimes(1);

    const short = setup({ now, stamp: now - SETTLE_MS + 1 });
    await short.snapshot.get();
    short.state.now += CHECK_MS;
    await short.snapshot.get();
    expect(short.load).toHaveBeenCalledTimes(2);
  });

  it('a stamp in the future (clock skew) is never settled: it reloads at every check', async () => {
    const now = 10_000_000;
    const { state, load, snapshot } = setup({ now, stamp: now + 60 * MINUTE });
    await snapshot.get();
    state.now += CHECK_MS;
    await snapshot.get();
    state.now += CHECK_MS;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('a stamp of 0 (nothing has ever changed) is settled at once', async () => {
    const { state, load, snapshot } = setup({ stamp: 0 });
    await snapshot.get();
    state.now += CHECK_MS;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('drops a snapshot after SNAPSHOT_MAX_AGE_MS (6 h) whatever the stamp says', async () => {
    const { state, load, snapshot } = setup({ stamp: 0 });
    await snapshot.get();
    // Checked every 5 minutes, always unchanged, kept up to 5 minutes short of 6 hours...
    for (let minute = 5; minute < 360; minute += 5) {
      state.now += CHECK_MS;
      await snapshot.get();
    }
    expect(load).toHaveBeenCalledTimes(1);
    // ... and reloaded at the 6th hour.
    state.now += CHECK_MS;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('measures the age from the load, so a reload starts the 6 hours again', async () => {
    const { state, load, snapshot } = setup({ stamp: 0 });
    await snapshot.get();
    state.now += 360 * MINUTE;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(2);
    state.now += 359 * MINUTE;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('files the snapshot under the stamp read BEFORE the load: a change landing mid-load is caught by the next check', async () => {
    const state = { now: 10_000_000, stamp: 100 };
    const readStamp = vi.fn(async () => state.stamp);
    const load = vi.fn(async () => {
      state.stamp = 200; // the stamp moves while the collection is being read
      return load.mock.calls.length;
    });
    const snapshot = new Snapshot(load, readStamp, () => state.now);
    await snapshot.get();
    state.now += CHECK_MS;
    await snapshot.get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('concurrent callers share one stamp read and one load', async () => {
    const { load, readStamp, snapshot } = setup();
    const [a, b, c] = await Promise.all([snapshot.get(), snapshot.get(), snapshot.get()]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(load).toHaveBeenCalledTimes(1);
    expect(readStamp).toHaveBeenCalledTimes(1);
  });

  it('concurrent callers at a check share it as well', async () => {
    const { state, load, readStamp, snapshot } = setup();
    await snapshot.get();
    state.now += CHECK_MS;
    await Promise.all([snapshot.get(), snapshot.get()]);
    expect(readStamp).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed load: the error reaches the caller and the next call tries again', async () => {
    const state = { fail: true };
    const load = vi.fn(async () => {
      if (state.fail) throw new Error('boom');
      return 'ok';
    });
    const snapshot = new Snapshot(
      load,
      async () => 0,
      () => 1_000_000,
    );
    await expect(snapshot.get()).rejects.toThrow('boom');
    state.fail = false;
    expect(await snapshot.get()).toBe('ok');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a failed reload rejects without renewing the check, so the very next call tries again', async () => {
    const state = { now: 10_000_000, stamp: 1, fail: false };
    const load = vi.fn(async () => {
      if (state.fail) throw new Error('boom');
      return load.mock.calls.length;
    });
    const snapshot = new Snapshot(
      load,
      async () => state.stamp,
      () => state.now,
    );
    expect(await snapshot.get()).toBe(1);
    state.now += CHECK_MS;
    state.stamp = 2;
    state.fail = true;
    await expect(snapshot.get()).rejects.toThrow('boom');
    // checkedAt was not renewed, so the very next call checks again (and now loads).
    state.fail = false;
    expect(await snapshot.get()).toBe(3);
  });

  it('uses Date.now by default', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2025-01-01T00:00:00Z'));
      const load = vi.fn(async () => load.mock.calls.length);
      const readStamp = vi.fn(async () => 0);
      const snapshot = new Snapshot(load, readStamp);
      await snapshot.get();
      vi.advanceTimersByTime(CHECK_MS - 1);
      await snapshot.get();
      expect(readStamp).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      await snapshot.get();
      expect(readStamp).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(MAX_AGE_MS);
      await snapshot.get();
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('readContentStamp', () => {
  it('reads legislation/_listing/state/content, as a visitor: no credentials, no API key', async () => {
    const { data, stub } = await loadMcp({ 'legislation/_listing/state': { content: { at: new Date('2025-03-04T00:00:00Z') } } });
    expect(await data.readContentStamp()).toBe(Date.parse('2025-03-04T00:00:00Z'));
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].url).toBe(
      'https://firestore.googleapis.com/v1/projects/cksc-legislation/databases/(default)/documents/legislation/_listing/state/content',
    );
    expect(stub.calls[0].headers).toEqual({});
    expect(stub.calls[0].url).not.toContain('key=');
  });

  it('is 0 when the stamp document does not exist ("never changed")', async () => {
    const { data } = await loadMcp({});
    expect(await data.readContentStamp()).toBe(0);
  });

  it('is 0 when the rules refuse the read (a 403 reads as not found)', async () => {
    const { data } = await loadMcp({}, () => new Response('{}', { status: 403 }));
    expect(await data.readContentStamp()).toBe(0);
  });

  it('is null when the document exists but carries no usable timestamp', async () => {
    const missing = await loadMcp({ 'legislation/_listing/state': { content: { other: 1 } } });
    expect(await missing.data.readContentStamp()).toBeNull();
    const wrong = await loadMcp({ 'legislation/_listing/state': { content: { at: 'yesterday' } } });
    expect(await wrong.data.readContentStamp()).toBeNull();
  });

  it('throws a FirestoreError when Firestore fails (the Snapshot treats that as unreadable)', async () => {
    const { data, firestore } = await loadMcp({}, () => new Response('{"error":{"message":"down"}}', { status: 503 }));
    await expect(data.readContentStamp()).rejects.toBeInstanceOf(firestore.FirestoreError);
    await expect(data.readContentStamp()).rejects.toMatchObject({ status: 503, message: 'Firestore answered 503: down' });
  });

  it('points at the emulator when FIRESTORE_EMULATOR_HOST is set at import', async () => {
    const { data, stub } = await loadMcp({}, undefined, { FIRESTORE_EMULATOR_HOST: 'localhost:8080', GCLOUD_PROJECT: 'demo-x' });
    await data.readContentStamp();
    expect(stub.calls[0].url).toBe('http://localhost:8080/v1/projects/demo-x/databases/(default)/documents/legislation/_listing/state/content');
  });
});

describe('allDocuments / allLaws (read through the rules)', () => {
  const publicDoc = (extra: Record<string, unknown> = {}) => ({
    published: true,
    confidentiality: 'Public',
    type: 'Order',
    subject: '主旨',
    fromSpecific: 'Chairman',
    content: '<p>內文 台北</p>',
    authorEmail: 'secret@example.com',
    viewerEmails: ['v@example.com'],
    ...extra,
  });

  it('lists documents only with the filters the rules require, and never sends a request they would refuse', async () => {
    const { data, stub } = await loadMcp({
      documents: { a: publicDoc(), b: publicDoc({ published: false }), c: publicDoc({ confidentiality: 'Secret' }) },
    });
    const all = await data.allDocuments.get();
    expect(all.map((e) => e.doc.id)).toEqual(['a']);
    const [collection, filters] = stub.queries().filter(([c]) => c === 'documents')[0];
    expect(collection).toBe('documents');
    expect(filters.sort()).toEqual(['confidentiality=Public', 'published=true']);
    // The stub answers 403 to any documents query lacking them, so a pass here also means none was refused.
    expect(stub.calls.every((c) => !c.headers.Authorization)).toBe(true);
  });

  it('copies fields by name: nothing of authorEmail or viewerEmails reaches the record', async () => {
    const { data } = await loadMcp({ documents: { a: publicDoc() } });
    const [{ doc }] = await data.allDocuments.get();
    expect(JSON.stringify(doc)).not.toContain('secret@example.com');
    expect(JSON.stringify(doc)).not.toContain('v@example.com');
    expect(Object.keys(doc).sort()).toEqual(
      [
        'attachments',
        'cc',
        'ccOther',
        'createdAt',
        'from',
        'fromName',
        'html',
        'id',
        'lawsuitRoot',
        'location',
        'meetingTime',
        'prosecutionId',
        'publishedAt',
        'reign',
        'secretary',
        'secretaryName',
        'subject',
        'to',
        'toOther',
        'type',
      ].sort(),
    );
  });

  it('builds a haystack from 字號, subject, sender and body, normalized (台 -> 臺)', async () => {
    const { data } = await loadMcp({ documents: { 'ID 1': publicDoc({ fromName: '王\u3000小明', toOther: ['外賓'] }) } });
    const [entry] = await data.allDocuments.get();
    expect(entry.text).toBe('內文 台北');
    expect(entry.haystack).toBe('id1主旨主席王小明外賓內文臺北');
  });

  it('pages through more than one runQuery page (300 per page) without losing or repeating a document', async () => {
    const documents: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 650; i++) documents[`d${String(i).padStart(4, '0')}`] = publicDoc();
    const { data, stub } = await loadMcp({ documents });
    const all = await data.allDocuments.get();
    expect(all).toHaveLength(650);
    expect(new Set(all.map((e) => e.doc.id)).size).toBe(650);
    expect(stub.queries().filter(([c]) => c === 'documents')).toHaveLength(3);
  });

  it('allLaws reads the whole legislation collection with no filter, and sorts by the site order', async () => {
    const { data, stub } = await loadMcp({
      legislation: {
        SC001: { name: '班代', category: 'StudentCouncil' },
        CO001: { name: '憲章', category: 'Constitution' },
        ZZ001: { name: '無類別' },
        // The path above the listing stamp is never a document, so a query of the collection cannot return it.
      },
    });
    const laws = await data.allLaws.get();
    expect(laws.map((l) => l.id)).toEqual(['CO001', 'SC001', 'ZZ001']);
    expect(stub.queries().find(([c]) => c === 'legislation')).toEqual(['legislation', []]);
  });

  it('serves a second call from memory (and checks the stamp, not the collection, after 5 minutes)', async () => {
    const { data, stub } = await loadMcp({ legislation: { CO001: { name: '憲章', category: 'Constitution' } } });
    await data.allLaws.get();
    const before = stub.calls.length;
    await data.allLaws.get();
    expect(stub.calls.length).toBe(before);
  });
});

describe('findLawsuit and the lawsuit-root parity with src/lawsuits.ts', () => {
  const judicial = (type: string, prosecutionId = '', extra: Record<string, unknown> = {}) => ({
    published: true,
    confidentiality: 'Public',
    type,
    subject: type,
    publishedAt: new Date('2025-01-01T00:00:00Z'),
    ...(prosecutionId ? { prosecutionId } : {}),
    ...extra,
  });

  it('finds a thread from any of its keys: case number, 啟字, 上字, verdict', async () => {
    const { data } = await loadMcp({
      documents: {
        政字第3號: judicial('CourtProsecutions', '確字第1號'),
        上字第2號: judicial('CourtAppeals', '政字第3號'),
        政判字第9號: judicial('CourtVerdict', '上字第2號'),
        建班主令字第0790100001號: judicial('Order'),
      },
    });
    for (const key of ['確字第1號', '政字第3號', '上字第2號', '政判字第9號']) {
      const found = await data.findLawsuit(key);
      expect(found.root).toBe('確字第1號');
      expect(found.docs.map((d) => d.id).sort()).toEqual(['政判字第9號', '政字第3號', '上字第2號'].sort());
    }
  });

  it('prefers a stored lawsuitRoot over the chain (NOTE: it can disagree with the chain when stale)', async () => {
    const { data } = await loadMcp({
      documents: {
        a: judicial('CourtVerdict', 'b', { lawsuitRoot: 'STALE' }),
        b: judicial('CourtAppeals', '確字第1號'),
      },
    });
    const found = await data.findLawsuit('a');
    expect(found.root).toBe('STALE');
    expect(found.docs.map((d) => d.id)).toEqual(['a']);
    // 'b' by itself is filed under the chain's answer.
    expect((await data.findLawsuit('b')).root).toBe('確字第1號');
  });

  it('a key that matches nothing is its own root with no documents', async () => {
    const { data } = await loadMcp({});
    expect(await data.findLawsuit('不存在')).toEqual({ root: '不存在', docs: [] });
  });

  it('DIVERGENCE from functions/src/lawsuits.ts rootOf: a public document in no thread is a one-document thread here, and no thread there', async () => {
    // lawsuits.ts rootOf() answers null for an ordinary document that nothing points at and that is not a 啟字/上字
    // (so threadDocument stores no lawsuitRoot for it). data.ts findLawsuit() has no such notion: it files the document under walk(), its own ID.
    // So get_lawsuit on any public document returns that one document as a "case".
    const { data } = await loadMcp({ documents: { 建班主令字第0790100001號: judicial('Order') } });
    const found = await data.findLawsuit('建班主令字第0790100001號');
    expect(found.root).toBe('建班主令字第0790100001號');
    expect(found.docs.map((d) => d.id)).toEqual(['建班主令字第0790100001號']);
  });
});

describe('Snapshot with a copy shared between instances', () => {
  type Copy = { stamp: number; loadedAt: number; rows: string };
  const NOW = 100_000_000;
  const STAMP = NOW - 60 * MINUTE;

  function setup({ copy = null as Copy | null, stamp = STAMP as number | null } = {}) {
    const state = { now: NOW, stamp };
    const load = vi.fn(async () => 'fresh');
    const shared = { read: vi.fn(async () => copy), write: vi.fn<(written: Copy) => Promise<void>>(async () => {}) };
    const snapshot = new Snapshot(
      load,
      async () => state.stamp,
      () => state.now,
      { build: (rows: string) => `built ${rows}`, shared },
    );
    return { state, load, shared, snapshot };
  }
  const copy = (extra: Partial<Copy> = {}): Copy => ({ stamp: STAMP, loadedAt: NOW - 10 * MINUTE, rows: 'copied', ...extra });

  it('takes a current copy instead of reading the collection, and writes nothing back', async () => {
    const { load, shared, snapshot } = setup({ copy: copy() });
    expect(await snapshot.get()).toBe('built copied');
    expect(load).not.toHaveBeenCalled();
    expect(shared.write).not.toHaveBeenCalled();
  });

  it('counts the age of a copy from when its rows left Firestore, not from when this instance took it', async () => {
    const unchanged = NOW - 2 * MAX_AGE_MS; // long before the copy was read
    const old = copy({ stamp: unchanged, loadedAt: NOW - MAX_AGE_MS + CHECK_MS });
    const { state, load, snapshot } = setup({ copy: old, stamp: unchanged });
    expect(await snapshot.get()).toBe('built copied');
    state.now += CHECK_MS;
    expect(await snapshot.get()).toBe('built fresh');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['filed under another stamp', copy({ stamp: STAMP - 1 })],
    ['as old as the maximum age', copy({ loadedAt: NOW - MAX_AGE_MS })],
    ['read too soon after its stamp', copy({ loadedAt: STAMP + SETTLE_MS - 1 })],
  ])('reads the collection when the copy is %s, and replaces it', async (_, stale) => {
    const { shared, snapshot } = setup({ copy: stale });
    expect(await snapshot.get()).toBe('built fresh');
    expect(shared.write).toHaveBeenCalledWith({ stamp: STAMP, loadedAt: NOW, rows: 'fresh' });
  });

  it('neither takes nor offers a copy while the stamp cannot be read', async () => {
    const { shared, snapshot } = setup({ copy: copy(), stamp: null });
    expect(await snapshot.get()).toBe('built fresh');
    expect(shared.read).not.toHaveBeenCalled();
    expect(shared.write).not.toHaveBeenCalled();
  });

  it('does not offer rows that were read too soon after a change', async () => {
    const { shared, snapshot } = setup({ stamp: NOW - 10_000 });
    expect(await snapshot.get()).toBe('built fresh');
    expect(shared.write).not.toHaveBeenCalled();
  });

  it('still answers when the copy can be neither read nor written', async () => {
    const { shared, snapshot } = setup();
    shared.read.mockRejectedValue(new Error('down'));
    shared.write.mockRejectedValue(new Error('down'));
    expect(await snapshot.get()).toBe('built fresh');
  });

  it('lets a second instance answer a search without querying the collection', async () => {
    const copies = new Map<string, string>();
    const keep = (name: string) => ({
      read: async () => (copies.has(name) ? JSON.parse(copies.get(name)!) : null),
      write: async (value: unknown) => void copies.set(name, JSON.stringify(value)),
    });
    const db = {
      documents: { a: { published: true, confidentiality: 'Public', subject: '主旨', content: '<p>內文</p>', publishedAt: new Date('2025-03-04') } },
    };
    const first = await loadMcp(db);
    first.data.shareSnapshots(keep);
    const read = await first.data.allDocuments.get();

    const second = await loadMcp(db);
    second.data.shareSnapshots(keep);
    const taken = await second.data.allDocuments.get();
    expect(second.stub.queries()).toEqual([]);
    expect(taken.map((e) => [e.doc.id, e.haystack, e.doc.publishedAt])).toEqual(read.map((e) => [e.doc.id, e.haystack, e.doc.publishedAt]));
  });
});
