import { describe, expect, it } from 'vitest';
import { accessGrantedMail } from '../src/mail/access-granted';
import { amendmentNotificationMail } from '../src/mail/amendment-notification';
import { amendmentResolvedMail } from '../src/mail/amendment-resolved';
import { newDocMail } from '../src/mail/new-doc';
import { newMeetingNotice } from '../src/mail/new-meeting-notice';
import { escapeHtml, getMailTemplate } from '../src/mail/template';

const ATTACKS = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  '\x27 onmouseover=\x27alert(1)',
  '<a href="javascript:alert(1)">x</a>',
  '&lt;already&gt;',
];

/** What an escaped attack must never leave in an e-mail: live markup of the attacker's making. */
function expectInert(html: string) {
  expect(html).not.toContain('<script');
  expect(html).not.toContain('<img src=x');
  expect(html).not.toContain('<a href="javascript:');
  expect(html).not.toContain('\x27 onmouseover=\x27');
  expect(html).not.toContain('onerror=alert(1)>');
}

describe('escapeHtml', () => {
  it('escapes & < > " and \' (element content and double-quoted attribute values)', () => {
    expect(escapeHtml('&')).toBe('&amp;');
    expect(escapeHtml('<')).toBe('&lt;');
    expect(escapeHtml('>')).toBe('&gt;');
    expect(escapeHtml('"')).toBe('&quot;');
    expect(escapeHtml('\x27')).toBe('&#39;');
    expect(escapeHtml('<a href="x" title=\'y\'>&</a>')).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });

  it('escapes the ampersand first, so it does not double-escape its own output within one pass', () => {
    expect(escapeHtml('<')).toBe('&lt;');
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });

  it('is not idempotent: escaping twice escapes the entities', () => {
    expect(escapeHtml(escapeHtml('<'))).toBe('&amp;lt;');
  });

  it('leaves Chinese, full-width forms and ordinary punctuation alone', () => {
    expect(escapeHtml('主旨：「公告」（第１號）')).toBe('主旨：「公告」（第１號）');
    expect(escapeHtml('')).toBe('');
  });

  it('turns any value into text first (null, undefined and numbers included)', () => {
    expect(escapeHtml(null)).toBe('null');
    expect(escapeHtml(undefined)).toBe('undefined');
    expect(escapeHtml(5)).toBe('5');
    expect(escapeHtml({ toString: () => '<b>' })).toBe('&lt;b&gt;');
  });

  it('leaves no raw angle bracket or quote for any attack string', () => {
    for (const attack of ATTACKS) expect(escapeHtml(attack)).not.toMatch(/[<>"']/);
  });
});

describe('getMailTemplate', () => {
  const base = { title: '標題', contentLines: ['第一行', '第二行'] };

  it('is a whole HTML document with the council footer and no script', () => {
    const html = getMailTemplate(base);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
    expect(html).toContain('班聯會法律與公文系統 敬上');
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/javascript:/i);
  });

  it('renders the title with a link when there is one, and without when there is not', () => {
    const linked = getMailTemplate({ ...base, titleLink: 'https://law.cksc.tw/x' });
    expect(linked).toContain('<a href="https://law.cksc.tw/x" rel="noopener"');
    expect(linked).toContain('<strong>標題</strong>');
    const plain = getMailTemplate(base);
    expect(plain).not.toContain('<a href="https://law.cksc.tw/x"');
    expect(plain).toContain('<strong>標題</strong>');
  });

  it('renders each content line in its own paragraph, in order', () => {
    const html = getMailTemplate(base);
    const first = html.indexOf('>第一行</span></p>');
    const second = html.indexOf('>第二行</span></p>');
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
  });

  it('renders the greeting, the action message and the buttons only when given', () => {
    const bare = getMailTemplate(base);
    expect(bare).not.toContain('paragraph_block block-3');
    expect(bare).not.toContain('paragraph_block block-7');
    expect(bare).not.toContain('button_block');
    const full = getMailTemplate({
      ...base,
      greeting: '您好，',
      actionMessage: '請點擊',
      actionText: '前往',
      actionLink: 'https://a',
      actionText2: '另一個',
      actionLink2: 'https://b',
    });
    expect(full).toContain('>您好，</span>');
    expect(full).toContain('>請點擊</span>');
    expect(full.match(/button_block/g)).toHaveLength(2);
    expect(full).toContain('href="https://a"');
    expect(full).toContain('href="https://b"');
    expect(full).toContain('>前往</span>');
    expect(full).toContain('>另一個</span>');
  });

  it('draws a button only when both its link and its text are present', () => {
    expect(getMailTemplate({ ...base, actionText: '前往' })).not.toContain('button_block');
    expect(getMailTemplate({ ...base, actionLink: 'https://a' })).not.toContain('button_block');
    expect(getMailTemplate({ ...base, actionText2: 'x', actionLink2: 'https://b' }).match(/button_block/g)).toHaveLength(1);
  });

  it('emits its text slots VERBATIM: it does not escape, so the callers must (NOTE)', () => {
    // NOTE: not a bug in itself, but the contract that makes escapeHtml() at every call site load-bearing. Anything a caller forgets to escape
    // reaches the recipient as live HTML.
    const html = getMailTemplate({ title: '<b>t</b>', contentLines: ['<i>c</i>'], greeting: '<u>g</u>', actionMessage: '<s>m</s>' });
    expect(html).toContain('<strong><b>t</b></strong>');
    expect(html).toContain('<i>c</i>');
    expect(html).toContain('<u>g</u>');
    expect(html).toContain('<s>m</s>');
  });

  it('copes with no content lines', () => {
    expect(() => getMailTemplate({ title: 't', contentLines: [] })).not.toThrow();
  });
});

describe('the mails escape what their callers do not control', () => {
  it('accessGrantedMail escapes the subject and percent-encodes the ID in its links', () => {
    for (const attack of ATTACKS) expectInert(accessGrantedMail('建班主令字第1號', attack));
    const html = accessGrantedMail('建班主令字第1號', '預算');
    expect(html).toContain('https://law.cksc.tw/document/%E5%BB%BA%E7%8F%AD%E4%B8%BB%E4%BB%A4%E5%AD%97%E7%AC%AC1%E8%99%9F');
    expect(html).toContain('「預算」');
    expect(html).toContain('您已獲授公文存取權限');
  });

  it('accessGrantedMail tolerates a missing subject', () => {
    expect(() => accessGrantedMail('x', undefined as unknown as string)).not.toThrow();
    expect(accessGrantedMail('x', undefined as unknown as string)).toContain('「」');
  });

  it('accessGrantedMail cannot be made to break out of its link by an ID', () => {
    const html = accessGrantedMail('"><script>alert(1)</script>', 's');
    expect(html).not.toContain('<script');
    expect(html).toContain(encodeURIComponent('"><script>alert(1)</script>'));
  });

  it('amendmentNotificationMail escapes the law name, the petitioner and their e-mail', () => {
    for (const attack of ATTACKS) {
      expectInert(amendmentNotificationMail(attack, attack, attack, 'https://law.cksc.tw/manage/amendments/1', '主席'));
    }
    const html = amendmentNotificationMail('預算法', '王小明', 'a@x.com', 'https://law.cksc.tw/manage/amendments/1', '主席');
    expect(html).toContain('<strong>預算法</strong>');
    expect(html).toContain('提案人：王小明');
    expect(html).toContain('聯絡信箱：a@x.com');
    expect(html).toContain('主席 您好，');
    expect(html).toContain('href="https://law.cksc.tw/manage/amendments/1"');
  });

  it('amendmentNotificationMail leaves out the contact line when there is no e-mail', () => {
    expect(amendmentNotificationMail('法', '人', undefined, 'https://x', '主席')).not.toContain('聯絡信箱');
  });

  it('amendmentResolvedMail escapes the law name, petitioner and reason, and turns newlines in the reason into <br>', () => {
    for (const attack of ATTACKS) expectInert(amendmentResolvedMail(attack, attack, 'rejected', attack, 'https://x', 'https://y'));
    const html = amendmentResolvedMail('預算法', '王小明', 'rejected', '第一行\n第二行<b>', undefined, undefined);
    expect(html).toContain('審查意見 / 退回理由：<br>第一行<br>第二行&lt;b&gt;');
    expect(html).toContain('王小明 您好，');
  });

  it('amendmentResolvedMail says approved or rejected, and only an approval with a document URL gets the buttons', () => {
    const approved = amendmentResolvedMail(
      '法',
      '人',
      'approved',
      undefined,
      'https://law.cksc.tw/document/x',
      'https://law.cksc.tw/legislation/L001',
    );
    expect(approved).toContain('已核可並公布');
    expect(approved).toContain('修正草案審查結果：核可');
    expect(approved).toContain('查看發布公文');
    expect(approved).toContain('查看法規條文');
    expect(approved.match(/button_block/g)).toHaveLength(2);
    const noLaw = amendmentResolvedMail('法', '人', 'approved', undefined, 'https://law.cksc.tw/document/x');
    expect(noLaw.match(/button_block/g)).toHaveLength(1);
    const noDoc = amendmentResolvedMail('法', '人', 'approved', undefined, undefined, 'https://law.cksc.tw/legislation/L001');
    expect(noDoc).not.toContain('button_block');
    const rejected = amendmentResolvedMail('法', '人', 'rejected', '理由', 'https://law.cksc.tw/document/x', 'https://law.cksc.tw/legislation/L001');
    expect(rejected).toContain('已退回');
    expect(rejected).toContain('修正草案審查結果：退回');
    expect(rejected).not.toContain('button_block');
    expect(rejected).toContain('理由');
    // No reason, no reason line.
    expect(amendmentResolvedMail('法', '人', 'approved')).not.toContain('審查意見');
  });

  it('newDocMail escapes the subject; the recipient names and sender come from enumerations and are trusted (NOTE)', () => {
    for (const attack of ATTACKS) expectInert(newDocMail('建班主令字第1號', attack, '議長', '主席'));
    const html = newDocMail('建班主令字第1號', '預算', '議長、副議長', '主席');
    expect(html).toContain('議長、副議長 您好，');
    expect(html).toContain('您收到了一封來自主席的新公文，主旨「預算」。');
    // NOTE: `user` and `from` are interpolated without escaping. publishDocument builds them from DocumentSpecificIdentity translations, which
    // no user can edit; a caller that ever passed a user-authored name here would be open to injection.
    expect(newDocMail('x', 's', '<b>u</b>', '<i>f</i>')).toContain('<b>u</b> 您好');
  });

  it('newMeetingNotice escapes the subject and the location', () => {
    const date = new Date(2025, 2, 4, 9, 30);
    for (const attack of ATTACKS) expectInert(newMeetingNotice('建班通字第1號', attack, '議長', '主席', date, attack));
    const html = newMeetingNotice('建班通字第1號', '第一次會議', '議長', '主席', date, '會議室');
    expect(html).toContain('會議名稱「第一次會議」');
    expect(html).toContain('會議地點：會議室');
    expect(html).toContain('煩請出席及列席人準時與會。');
  });

  it('newMeetingNotice writes the date as 民國 year, month, day and weekday, and ADDS 8 to the local hour (NOTE: possible bug)', () => {
    // NOTE (possible bug): the hour is `getHours() + 8`, which is only right when the process runs in UTC (Cloud Functions do), and then the
    // date, weekday and month are the UTC ones. A meeting at or after 16:00 UTC (00:00 Taiwan next day) prints 24時 or later on the PREVIOUS day.
    // Here the date is built in local time, so the test does not depend on the machine's zone: 09:30 local prints 17時 30分.
    const morning = newMeetingNotice('x', 's', 'u', 'f', new Date(2025, 2, 4, 9, 30), 'l');
    expect(morning).toContain('會議時間：民國114年3月4日 星期二 17時 30分');
    const late = newMeetingNotice('x', 's', 'u', 'f', new Date(2025, 2, 4, 16, 30), 'l');
    expect(late).toContain('會議時間：民國114年3月4日 星期二 24時 30分');
    const sunday = newMeetingNotice('x', 's', 'u', 'f', new Date(2025, 2, 9, 1, 0), 'l');
    expect(sunday).toContain('民國114年3月9日 星期日 9時 0分');
  });
});
