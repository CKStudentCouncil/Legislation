// @vitest-environment jsdom
import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { documentConverter } from 'src/ts/model-converters.ts';
import { diffAttachments, diffDocuments, diffList, documentSettings, htmlToLines, revertedForm, summarizeChanges } from 'src/ts/document-history.ts';
import type { FieldChange, StoredDocument } from 'src/ts/document-history.ts';
import { TEMPLATE_KEYS } from 'src/ts/document-template.ts';
import { HISTORY_IGNORED_FIELDS } from 'src/ts/shared-utils.ts';
import { makeDocument } from './helpers/fixtures.ts';

const attachment = (description: string, ...urls: string[]) => ({ description, urls });

const stored: StoredDocument = {
  idPrefix: '建班立議函字',
  idNumber: '0810100001',
  type: 'Advisory',
  subject: '請提供預算執行情形',
  content: '<p>說明一。</p>',
  toSpecific: ['ExecutiveDepartment'],
  confidentiality: 'Public',
  published: false,
  publishedAt: null,
  attachments: [attachment('預算表', 'https://example.test/a.pdf')],
};

const changed = (over: StoredDocument, before: StoredDocument = stored) => diffDocuments(before, { ...before, ...over });
const only = (over: StoredDocument, before: StoredDocument = stored): FieldChange => {
  const changes = changed(over, before);
  expect(changes).toHaveLength(1);
  return changes[0]!;
};

describe('diffDocuments', () => {
  it('finds nothing between a version and itself', () => {
    expect(diffDocuments(stored, structuredClone(stored))).toEqual([]);
  });

  it('lists none of the fields that make no version', () => {
    expect(changed(Object.fromEntries(HISTORY_IGNORED_FIELDS.map((key) => [key, 'x'])))).toEqual([]);
  });

  it('takes absent, null, empty string and empty list to be the same nothing', () => {
    expect(changed({ viewers: [], location: '', declassifyAt: null, secretarySpecific: null, toOther: [] })).toEqual([]);
  });

  it('reads a time the same as a Timestamp, a Date or milliseconds', () => {
    const at = 1_760_000_000_000;
    const before = { ...stored, meetingTime: at };
    expect(diffDocuments(before, { ...stored, meetingTime: Timestamp.fromMillis(at) })).toEqual([]);
    expect(diffDocuments(before, { ...stored, meetingTime: new Date(at) })).toEqual([]);
  });

  it('shows the seconds when two times would otherwise read the same', () => {
    const at = Date.UTC(2026, 11, 2, 4, 0, 5);
    const change = only({ publishedAt: at + 20_000 }, { ...stored, publishedAt: at });
    expect(change).toMatchObject({ before: '2026/12/02 12:00:05', after: '2026/12/02 12:00:25' });
  });

  it('shows an added attachment, which changes nothing else', () => {
    const change = only({ attachments: [...(stored.attachments as object[]), attachment('附表', 'https://example.test/b.pdf')] });
    expect(change).toMatchObject({ kind: 'attachments', tag: '附件', unchanged: 1 });
    expect(change.kind === 'attachments' && change.items).toMatchObject([{ state: 'added', position: 2, after: { description: '附表' } }]);
  });

  it('says nothing of a write that only dropped the stray index of an old attachment', () => {
    const before = { ...stored, attachments: [{ ...attachment('預算表', 'https://example.test/a.pdf'), index: 0 }] };
    expect(diffDocuments(before, stored)).toEqual([]);
  });

  it('names the recipients by their titles, and marks who came and went', () => {
    const change = only({ toSpecific: ['Chairman'] });
    expect(change).toMatchObject({
      label: '受文者',
      kind: 'list',
      entries: [
        { text: '主席', state: 'added' },
        { text: '行政部門', state: 'removed' },
      ],
    });
  });

  it('calls them 出席人 on a meeting notice', () => {
    expect(only({ toSpecific: ['Chairman'] }, { ...stored, type: 'MeetingNotice' }).label).toBe('出席人');
  });

  it('shows the roles and the addresses of one tier together', () => {
    const change = only({ editorRoles: ['Speaker'], editorEmails: ['a@example.test'] });
    expect(change).toMatchObject({
      label: '編輯者',
      tag: '權限',
      entries: [
        { text: '議長', state: 'added' },
        { text: 'a@example.test', state: 'added' },
      ],
    });
  });

  it('shows a key nothing registers as it is stored', () => {
    expect(only({ fromSpecific: 'SpecialCommitteeChairman' })).toMatchObject({ after: 'SpecialCommitteeChairman' });
  });

  it('sums up publishing as 發布 and retracting as 撤回, without the time beside them', () => {
    const published = { ...stored, published: true, publishedAt: 1_760_000_000_000 };
    expect(summarizeChanges(diffDocuments(stored, published))).toEqual(['發布']);
    expect(summarizeChanges(diffDocuments(published, stored))).toEqual(['撤回']);
  });

  it('shows a change of the number as one 公文字號', () => {
    expect(only({ idNumber: '0810100002' })).toMatchObject({
      label: '公文字號',
      before: '建班立議函字第0810100001號',
      after: '建班立議函字第0810100002號',
    });
  });

  it('still shows a field it has no name for', () => {
    expect(only({ somethingNew: { b: 1, a: 'x' } })).toMatchObject({
      section: 'other',
      label: 'somethingNew',
      before: '',
      after: '{"a":"x","b":1}',
    });
  });

  // A field added to Document would show under its own key until it is named here; these are the ones there are.
  it('has a name for every field a 公文 is stored with', () => {
    const document = makeDocument({
      location: 'x',
      fromName: 'x',
      secretaryName: 'x',
      meetingTime: new Date(),
      declassifyAt: new Date(),
      authorEmail: 'x@example.test',
      viewerEmails: ['x'],
      editorRoles: ['x'],
      editorEmails: ['x'],
      managerRoles: ['x'],
      managerEmails: ['x'],
      lastEditedAt: new Date(),
      lastEditedBy: { email: 'x', uid: 'x', name: 'x' },
      prosecutionId: 'x',
      renamedFrom: 'x',
      lawsuitRoot: 'x',
    });
    const written = documentConverter.toFirestore(document) as StoredDocument;
    const keys = [...Object.keys(written), ...TEMPLATE_KEYS];
    const everything = Object.fromEntries(keys.map((key) => [key, written[key] ?? 'x']));
    expect(diffDocuments({}, everything).filter((change) => change.section === 'other')).toEqual([]);
  });
});

describe('diffDocuments on the body', () => {
  it('compares it as lines of text', () => {
    expect(only({ content: '<p>說明一。</p><p>說明二。</p>' })).toMatchObject({ kind: 'body', before: '說明一。', after: '說明一。\n說明二。' });
  });

  it('still reports a change of formatting alone', () => {
    expect(only({ content: '<p><strong>說明一。</strong></p>' })).toMatchObject({ kind: 'body', before: '說明一。', after: '說明一。' });
  });
});

describe('htmlToLines', () => {
  it('keeps list markers, table cells, link targets and pictures', () => {
    const html =
      '<ol><li>甲</li><li><p>乙</p></li></ol><ul><li>丙</li></ul><table><tr><td>款</td><td>額</td></tr></table>' +
      '<p>見<a href="https://example.test/x">附件</a><br>圖<img src="data:image/png;base64,AAAA"><img alt="章" src="x.png"></p>';
    expect(htmlToLines(html)).toBe('1. 甲\n2. 乙\n• 丙\n款 ｜ 額\n見附件（https://example.test/x）\n圖［圖片］［圖片：章］');
  });

  it('is empty for what is not a body', () => {
    expect(htmlToLines(undefined)).toBe('');
    expect(htmlToLines({})).toBe('');
  });
});

describe('diffList', () => {
  it('tells apart one of two equal entries being removed', () => {
    expect(diffList(['甲', '甲'], ['甲']).entries).toEqual([
      { text: '甲', state: 'kept' },
      { text: '甲', state: 'removed' },
    ]);
  });

  it('says when what both have changed places', () => {
    expect(diffList(['甲', '乙'], ['乙', '甲']).reordered).toBe(true);
    expect(diffList(['甲', '乙'], ['甲', '丙', '乙']).reordered).toBe(false);
  });
});

describe('diffAttachments', () => {
  const a = attachment('甲', 'u1');
  const b = attachment('乙', 'u2');
  const c = attachment('丙', 'u3');

  it('follows one whose file was replaced by its description, and one that was renamed by its file', () => {
    const { items } = diffAttachments([a, b], [attachment('甲', 'u9'), attachment('乙（修正）', 'u2')]);
    expect(items).toMatchObject([
      {
        state: 'changed',
        position: 1,
        urls: [
          { text: 'u9', state: 'added' },
          { text: 'u1', state: 'removed' },
        ],
      },
      { state: 'changed', position: 2, before: { description: '乙' } },
    ]);
  });

  it('marks only the one that was dragged as moved', () => {
    const { items, unchanged } = diffAttachments([a, b, c], [c, a, b]);
    expect(items).toMatchObject([{ state: 'moved', position: 1, from: 3 }]);
    expect(unchanged).toBe(2);
  });

  it('does not call the ones after a removal moved', () => {
    const { items, unchanged } = diffAttachments([a, b, c], [b, c]);
    expect(items).toMatchObject([{ state: 'removed', position: 1 }]);
    expect(unchanged).toBe(2);
  });
});

describe('diffDocuments across a change of 公文字號', () => {
  it('says the number once, not again as where it came from', () => {
    const renamed = { ...stored, idNumber: '0810100002', renamedFrom: '建班立議函字第0810100001號' };
    expect(diffDocuments(stored, renamed)).toMatchObject([
      { key: 'documentId', before: '建班立議函字第0810100001號', after: '建班立議函字第0810100002號' },
    ]);
  });
});

describe('revertedForm', () => {
  it('keeps the number the document has now, so restoring a version from before a rename does not move it', () => {
    const current = { ...stored, idNumber: '0810100002', renamedFrom: '建班立議函字第0810100001號' };
    const version = { ...stored, subject: '舊主旨' };
    expect(diffDocuments(current, revertedForm(current, version)).map((c) => c.label)).toEqual(['主旨']);
  });

  it('keeps the owner and grants the document has now, as revertDocument does', () => {
    const current = { ...stored, authorEmail: 'new@example.test', editorRoles: ['Speaker'] };
    const version = { ...stored, subject: '舊主旨', authorEmail: 'old@example.test', managerEmails: ['gone@example.test'] };
    expect(diffDocuments(current, revertedForm(current, version)).map((c) => c.label)).toEqual(['主旨']);
  });
});

describe('documentSettings', () => {
  it('says how a version stood', () => {
    expect(documentSettings({ ...stored, viewers: ['Chairman'], viewerEmails: ['a@example.test'] })).toEqual([
      { label: '發布狀態', value: '草稿' },
      { label: '密等', value: '公開' },
      { label: '檢視者', value: '主席、a@example.test' },
    ]);
  });
});
