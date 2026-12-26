/** What an issue holds (assemble.ts), how it follows later writes (sync.ts) and when one is queued for mailing (manage.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeEvent } from './helpers/fake-collection';
import { readCount, resetDb, stored, storedAll } from './helpers/fake-db';
import { assembleIssue, documentEntry, excerptOf, lawEntries } from '../src/gazette/assemble';
import { ensureIssues } from '../src/gazette/manage';
import { syncGazette } from '../src/gazette/sync';
import { periodRange } from '../../src/ts/gazette';
import type { GazetteIssue } from '../../src/ts/gazette';

vi.mock('../src/firebase', async () => ({ db: (await import('./helpers/fake-db')).fakeDb, auth: {} }));
vi.mock('../src/mail/transport', () => ({ MAIL_FROM: 'from@example.test', mailTransport: { sendMail: vi.fn() }, bulkMailTransport: vi.fn() }));

const at = (iso: string) => new Date(iso);

const published = (over: Record<string, unknown> = {}) => ({
  type: 'Announcement',
  subject: '公告期末大會時間',
  content: '<p>訂於 <b>十二月</b> 召開。</p>',
  fromSpecific: 'Chairman',
  fromName: '王小明',
  published: true,
  publishedAt: at('2026-11-12T10:00:00+08:00'),
  confidentiality: 'Public',
  authorEmail: 'author@example.test',
  viewerEmails: ['viewer@example.test'],
  ...over,
});

const law = (history: Record<string, unknown>[]) => ({ name: '班聯會組織章程', category: 'Chairman', history });

beforeEach(() => resetDb());

describe('an entry', () => {
  it('copies only what a visitor sees', () => {
    const entry = documentEntry('建班主公字第0810100001號', published());

    expect(entry).toEqual({
      id: '建班主公字第0810100001號',
      type: 'Announcement',
      subject: '公告期末大會時間',
      from: '主席',
      fromName: '王小明',
      excerpt: '訂於 十二月 召開。',
      date: at('2026-11-12T10:00:00+08:00').getTime(),
    });
    expect(JSON.stringify(entry)).not.toContain('example.test');
  });

  it('cuts a long body by code point and keeps headings as written', () => {
    expect(excerptOf('<h2>Budget 預算</h2>')).toBe('Budget 預算');
    expect(Array.from(excerptOf(`<p>${'𠮷'.repeat(200)}</p>`))).toHaveLength(141);
    expect(excerptOf(undefined)).toBe('');
  });

  it('takes the history lines of the month, and no others', () => {
    const { start, end } = periodRange('2026-11');
    const entries = lawEntries(
      'SC001',
      law([
        { amendedAt: at('2025-03-01T00:00:00+08:00'), brief: '制定全文' },
        { amendedAt: new Date(start), brief: '修正第三條', link: 'https://law.cksc.tw/document/x' },
        { amendedAt: new Date(end), brief: '修正第四條' },
      ]),
      start,
      end,
    );

    expect(entries).toEqual([
      {
        lawId: 'SC001',
        name: '班聯會組織章程',
        category: 'Chairman',
        action: '修正',
        brief: '修正第三條',
        date: start,
        link: 'https://law.cksc.tw/document/x',
      },
    ]);
  });

  it('calls a law’s first line its enactment', () => {
    const { start, end } = periodRange('2026-11');
    expect(lawEntries('SC002', law([{ amendedAt: new Date(start), brief: '公布全文共 16 條' }]), start, end)[0]!.action).toBe('制定');
  });
});

describe('assembleIssue', () => {
  it('lists the month’s public 公文 and law changes, oldest first', async () => {
    resetDb({
      documents: {
        later: published({ publishedAt: at('2026-11-30T23:59:00+08:00') }),
        first: published({ publishedAt: at('2026-11-01T00:00:00+08:00') }),
        october: published({ publishedAt: at('2026-10-31T23:59:00+08:00') }),
        december: published({ publishedAt: at('2026-12-01T00:00:00+08:00') }),
        confidential: published({ confidentiality: 'Confidential' }),
        draft: published({ published: false }),
      },
      legislation: { SC001: law([{ amendedAt: at('2026-11-05T12:00:00+08:00'), brief: '修正第一條' }]) },
    });

    const issue = await assembleIssue('2026-11', 42);

    expect(issue.documents.map((d) => d.id)).toEqual(['first', 'later']);
    expect(issue.laws.map((l) => l.lawId)).toEqual(['SC001']);
    expect(issue).toMatchObject({ period: '2026-11', assembledAt: 42 });
  });
});

describe('ensureIssues', () => {
  const noonOn = (day: string) => at(`${day}T12:00:00+08:00`).getTime();
  const inNovember = published({ publishedAt: at('2026-11-12T10:00:00+08:00') });
  const inJanuary = published({ publishedAt: at('2027-01-12T10:00:00+08:00') });

  it('builds November for the web and never queues it', async () => {
    resetDb({ documents: { a: inNovember } });

    await ensureIssues(noonOn('2026-12-01'));

    expect(Object.keys(storedAll('gazettes'))).toEqual(['2026-11']);
    expect(storedAll('gazetteDeliveries')).toEqual({});
  });

  it('after a long outage queues only the month just ended', async () => {
    resetDb({ documents: { a: inNovember, b: inJanuary } });

    await ensureIssues(noonOn('2027-02-01'));

    expect(Object.keys(storedAll('gazettes'))).toEqual(['2026-11', '2027-01']);
    expect(Object.keys(storedAll('gazetteDeliveries'))).toEqual(['2027-01']);
    expect(stored('gazetteDeliveries', '2027-01')).toMatchObject({ status: 'pending', sent: 0 });
  });

  it('stores nothing for an empty month and does not look at it again', async () => {
    await ensureIssues(noonOn('2027-01-01'));
    expect(storedAll('gazettes')).toEqual({});
    expect(stored('gazetteDeliveries', '2026-12')).toMatchObject({ status: 'empty' });

    resetDb({
      gazetteDeliveries: storedAll('gazetteDeliveries') as never,
      documents: { a: published({ publishedAt: at('2026-12-05T00:00:00+08:00') }) },
    });
    await ensureIssues(noonOn('2027-01-02'));
    expect(stored('gazettes', '2026-12')).toBeUndefined();
  });
});

describe('syncGazette', () => {
  const assembledAt = at('2026-12-01T12:00:00+08:00').getTime();
  const id = '建班主公字第0810100001號';
  const issue = (): GazetteIssue => ({ period: '2026-11', assembledAt, laws: [], documents: [documentEntry(id, published())] });
  const entries = () => (stored('gazettes', '2026-11') as unknown as GazetteIssue).documents;

  beforeEach(() => resetDb({ gazettes: { '2026-11': issue() as never } }));

  it.each([
    ['deleted', null],
    ['unpublished', published({ published: false })],
    ['made confidential', published({ confidentiality: 'Confidential' })],
  ])('takes out a 公文 that is %s', async (_, after) => {
    await syncGazette(writeEvent(id, published(), after));
    expect(entries()).toEqual([]);
  });

  it('brings a corrected one up to date', async () => {
    await syncGazette(writeEvent(id, published(), published({ subject: '更正後的主旨' })));
    expect(entries().map((d) => d.subject)).toEqual(['更正後的主旨']);
  });

  it('does not add what was first published after the issue was collected', async () => {
    await syncGazette(writeEvent('late', null, published({ publishedAt: new Date(assembledAt + 1) })));
    expect(entries().map((d) => d.id)).toEqual([id]);
  });

  it('reads nothing for a write an issue cannot show', async () => {
    await syncGazette(writeEvent(id, published(), published({ read: ['someone@example.test'] })));
    await syncGazette(writeEvent('draft', published({ published: false }), published({ published: false, subject: '草稿' })));
    expect(readCount()).toBe(0);
  });
});
