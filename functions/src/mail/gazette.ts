// The two letters the gazette sends: the confirmation of a new subscription (the ordinary template) and an issue (laid out as the gazette itself).
import { CREST_URL, escapeHtml, getMailTemplate } from './template';
import { GAZETTE_NAME, chineseMonth, entryDay, issueDate, issueLabel, issueSections, periodParts, rocMonth } from '../../../src/ts/gazette';
import type { GazetteDocumentEntry, GazetteIssue, GazetteLawEntry, GazetteSection } from '../../../src/ts/gazette';
import { DocumentType } from '../../../src/ts/models';

export function gazetteConfirmMail(confirmLink: string) {
  return getMailTemplate({
    title: '請確認訂閱公報',
    contentLines: [
      `有人用這個電子郵件訂閱《${GAZETTE_NAME}》。按下按鈕確認後，每月一號會寄上個月的公報給您。`,
      '如果不是您本人，不必理會這封信，我們不會再寄。',
    ],
    actionText: '確認訂閱',
    actionLink: confirmLink,
    mono: true,
  });
}

export function gazetteSubject(period: string) {
  const { year, month } = periodParts(period);
  return `${GAZETTE_NAME} ${year - 1911} 年 ${month} 月號`;
}

/* ------------------------------------------------------------------ the issue */

// Sans-serif and black and white throughout, as on the page. No web font: Gmail loads none.
const SANS = '-apple-system, BlinkMacSystemFont, Segoe UI, PingFang TC, Noto Sans TC, Microsoft JhengHei, sans-serif';
const INK = '#16181b';
const INK_2 = '#565d66';
// The full-width space Chinese sets between fields. Written as an escape: a literal one is invisible in the source.
const GAP = '\u3000';

// Gmail cuts a message off at about 100 KB, so a heavy month is summarised: every entry keeps its line, the index stops at this many.
const INDEX_LIMIT = 40;
const EXCERPT_LIMIT = 40;

const text = (style: string, inner: string, cls = 'gz-ink') =>
  `<div class="${cls}" style="font-family: ${SANS}; word-break: break-word; ${style}">${inner}</div>`;

const link = (href: string, label: string, style: string, cls = 'gz-ink') =>
  `<a href="${href}" class="${cls}" style="text-decoration: none; ${style}" target="_blank">${label}</a>`;

function row(inner: string, padding = '0 32px', cls = 'gz-pad', style = '') {
  return `<tr><td class="${cls}" style="padding: ${padding}; ${style}">${inner}</td></tr>`;
}

function masthead(period: string) {
  return (
    row(
      `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tr>
<td style="vertical-align: bottom;">
<div class="gz-ink" style="font-family: ${SANS}; font-size: 15px; letter-spacing: 3px; color: ${INK};">臺北市立建國高級中學</div>
<div class="gz-ink gz-title" style="font-family: ${SANS}; font-size: 38px; line-height: 1.3; letter-spacing: 4px; font-weight: 700; color: ${INK};">班聯會公報</div>
</td>
<td align="right" style="vertical-align: bottom; padding-bottom: 6px; width: 64px;"><img alt="" height="64" src="${CREST_URL}" style="display: block; border: 0; border-radius: 50%; width: 64px; height: 64px;" width="64"/></td>
</tr></table>`,
      '28px 32px 12px',
    ) +
    row(
      `<div class="gz-rule-heavy" style="border-top: 3px solid ${INK}; font-size: 0; line-height: 0;">&nbsp;</div>
<div class="gz-rule-heavy" style="border-top: 1px solid ${INK}; margin-top: 2px; font-size: 0; line-height: 0;">&nbsp;</div>`,
    ) +
    row(
      `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tr>
<td>${text(`font-size: 14px; color: ${INK};`, issueLabel(period))}</td>
<td align="right">${text(`font-size: 14px; color: ${INK_2};`, `${rocMonth(period)}號`, 'gz-ink-2')}</td>
</tr></table>`,
      '10px 32px 10px',
    ) +
    row('<div class="gz-rule" style="border-top: 1px solid #dde0e4; font-size: 0; line-height: 0;">&nbsp;</div>')
  );
}

function contents(sections: GazetteSection[]) {
  const lines = sections
    .map(
      (s) => `<tr>
<td style="padding: 3px 0;">${text(`font-size: 16px; color: ${INK};`, `${s.ordinal}${s.title}`)}</td>
<td align="right" style="padding: 3px 0;">${text(`font-size: 14px; color: ${INK_2};`, `${s.laws.length + s.documents.length} 件`, 'gz-ink-2')}</td>
</tr>`,
    )
    .join('');
  return row(`<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%">${lines}</table>`, '18px 32px 6px');
}

function heading(section: GazetteSection) {
  return row(
    `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tr>
<td class="gz-rule-heavy" style="border-bottom: 1px solid ${INK}; padding: 0 0 6px;">
<span class="gz-ink" style="font-family: ${SANS}; font-size: 22px; font-weight: 700; letter-spacing: 2px; color: ${INK};">${section.ordinal}${section.title}</span>
</td></tr></table>`,
    '30px 32px 4px',
  );
}

function entry(body: string) {
  return row(`<div class="gz-rule" style="border-bottom: 1px solid #dde0e4; padding: 12px 0;">${body}</div>`);
}

function lawRow(law: GazetteLawEntry, base: string) {
  const source = law.link ? `${GAP}${link(escapeHtml(law.link), '公布公文', `color: ${INK}; text-decoration: underline;`)}` : '';
  return entry(
    text(
      `font-size: 17px; font-weight: 700; line-height: 1.5; color: ${INK};`,
      `<span class="gz-rule-heavy" style="border: 1px solid ${INK}; border-radius: 4px; padding: 0 5px; margin-right: 8px; font-size: 13px;">${law.action}</span>${link(`${base}/legislation/${encodeURIComponent(law.lawId)}`, escapeHtml(law.name), `color: ${INK};`)}`,
    ) +
      text(`font-size: 15px; line-height: 1.7; color: ${INK};`, escapeHtml(law.brief)) +
      text(`font-size: 13px; line-height: 1.7; color: ${INK_2};`, `${entryDay(law.date)}${source}`, 'gz-ink-2'),
  );
}

function documentRow(doc: GazetteDocumentEntry, base: string, withExcerpt: boolean) {
  const issuer = `${doc.from}${doc.fromName ? ` ${doc.fromName}` : ''}`;
  return entry(
    text(
      `font-size: 17px; font-weight: 700; line-height: 1.5; color: ${INK};`,
      link(`${base}/document/${encodeURIComponent(doc.id)}`, escapeHtml(doc.subject), `color: ${INK};`),
    ) +
      (withExcerpt && doc.excerpt ? text(`font-size: 14px; line-height: 1.7; color: ${INK};`, escapeHtml(doc.excerpt)) : '') +
      text(
        `font-size: 13px; line-height: 1.7; color: ${INK_2};`,
        `${escapeHtml(doc.id)}${GAP}${escapeHtml(issuer)}${GAP}${entryDay(doc.date)}`,
        'gz-ink-2',
      ),
  );
}

function indexRows(documents: GazetteDocumentEntry[], base: string, issueLink: string) {
  const lines = documents
    .slice(0, INDEX_LIMIT)
    .map(
      (d) => `<tr>
<td style="vertical-align: top; padding: 5px 10px 5px 0; white-space: nowrap;">${text(`font-size: 13px; color: ${INK_2};`, entryDay(d.date), 'gz-ink-2')}</td>
<td style="vertical-align: top; padding: 5px 10px 5px 0;">${text('font-size: 14px; line-height: 1.5;', link(`${base}/document/${encodeURIComponent(d.id)}`, escapeHtml(d.subject), `color: ${INK};`))}</td>
<td align="right" style="vertical-align: top; padding: 5px 0; white-space: nowrap;">${text(`font-size: 13px; color: ${INK_2};`, DocumentType.VALUES[d.type]?.translation ?? '', 'gz-ink-2')}</td>
</tr>`,
    )
    .join('');
  const rest =
    documents.length > INDEX_LIMIT
      ? text(
          'font-size: 14px; padding-top: 8px;',
          link(issueLink, `另有 ${documents.length - INDEX_LIMIT} 件，請見網頁版`, `color: ${INK}; text-decoration: underline;`),
        )
      : '';
  return row(`<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%">${lines}</table>${rest}`, '8px 32px 0');
}

export interface IssueMailOptions {
  /** The site's address, without a trailing slash. */
  base: string;
  /** This reader's own link for leaving the list. */
  unsubscribeLink: string;
}

export function gazetteIssueMail(issue: GazetteIssue, { base, unsubscribeLink }: IssueMailOptions) {
  const issueLink = `${base}/gazette/${issue.period}`;
  const sections = issueSections(issue);
  const fullEntries = sections.reduce((n, s) => n + (s.key === 'others' ? 0 : s.documents.length), 0);
  const body = sections
    .map((s) => {
      if (s.key === 'others') return heading(s) + indexRows(s.documents, base, issueLink);
      return (
        heading(s) + s.laws.map((l) => lawRow(l, base)).join('') + s.documents.map((d) => documentRow(d, base, fullEntries <= EXCERPT_LIMIT)).join('')
      );
    })
    .join('');

  const button = `<table border="0" cellpadding="0" cellspacing="0" role="presentation" class="gz-button"><tr>
<td align="center" class="gz-primary" bgcolor="${INK}" style="border-radius: 8px; mso-padding-alt: 12px 24px;">
<a href="${issueLink}" style="display: inline-block; padding: 12px 24px; font-family: ${SANS}; font-size: 16px; font-weight: 700; line-height: 20px; color: #ffffff; text-decoration: none;" target="_blank">閱讀${chineseMonth(issue.period)}號全文</a>
</td></tr></table>`;

  const footer = `您收到這封信，是因為您訂閱了《${GAZETTE_NAME}》。<br/>${link(unsubscribeLink, '取消訂閱', `color: ${INK_2}; text-decoration: underline;`, 'gz-ink-2')}${GAP}${link(`${base}/gazette`, '過去各期', `color: ${INK_2}; text-decoration: underline;`, 'gz-ink-2')}`;

  return `<!DOCTYPE html>
<html lang="zh-Hant-TW" xmlns="http://www.w3.org/1999/xhtml">
<head>
<title>${GAZETTE_NAME}</title>
<meta content="text/html; charset=utf-8" http-equiv="Content-Type"/>
<meta content="width=device-width, initial-scale=1.0" name="viewport"/>
<meta content="light dark" name="color-scheme"/>
<meta content="light dark" name="supported-color-schemes"/>
<style>
  body { margin: 0; padding: 0; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: inherit !important; }
  @media (max-width: 620px) {
    .gz-outer { padding: 0 !important; }
    .gz-card { border-radius: 0 !important; }
    .gz-pad { padding-left: 20px !important; padding-right: 20px !important; }
    .gz-title { font-size: 32px !important; letter-spacing: 2px !important; }
    .gz-button { width: 100% !important; }
  }
  @media (prefers-color-scheme: dark) {
    .gz-ground { background-color: #101113 !important; }
    .gz-card { background-color: #1b1d20 !important; }
    .gz-ink { color: #f1f2f4 !important; }
    .gz-ink-2 { color: #a9b0b9 !important; }
    .gz-rule { border-color: #303338 !important; }
    .gz-rule-heavy { border-color: #f1f2f4 !important; }
    .gz-primary { background-color: #f1f2f4 !important; }
    .gz-primary a { color: #16181b !important; }
  }
</style>
</head>
<body class="gz-ground" style="margin: 0; padding: 0; background-color: #f3f4f6; -webkit-text-size-adjust: none; text-size-adjust: none;">
<div style="display: none; max-height: 0; overflow: hidden;">${escapeHtml(`${issueLabel(issue.period)}，${issueDate(issue.period)}發行`)}</div>
<table border="0" cellpadding="0" cellspacing="0" class="gz-ground" role="presentation" style="background-color: #f3f4f6;" width="100%">
<tr><td align="center" class="gz-outer" style="padding: 24px 12px;">
<!--[if mso]><table align="center" border="0" cellpadding="0" cellspacing="0" role="presentation" width="600"><tr><td><![endif]-->
<table border="0" cellpadding="0" cellspacing="0" class="gz-card" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; text-align: left;" width="100%">
${masthead(issue.period)}
${contents(sections)}
${body}
${row(button, '28px 32px 8px')}
${row(text(`font-size: 13px; line-height: 2; color: ${INK_2};`, footer, 'gz-ink-2'), '16px 32px 28px')}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}
