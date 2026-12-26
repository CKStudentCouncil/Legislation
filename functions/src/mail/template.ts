export interface MailTemplateOptions {
  title: string;
  titleLink?: string;
  greeting?: string;
  contentLines: string[];
  actionText?: string;
  actionLink?: string;
  actionText2?: string;
  actionLink2?: string;
  actionMessage?: string;
  /** Black and white, for the gazette's letters: the ink stands where the accent does. */
  mono?: boolean;
}

// getMailTemplate emits its text slots verbatim (the templates carry their own trusted markup in them), so any
// user-controlled value (document subject/location, display names, e-mail addresses, review comments, ...) must be
// passed through this before it is interpolated. Safe for element content and for double-quoted attribute values.
export function escapeHtml(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// The look follows law.cksc.tw: the same ground, ink and accent as the site's tokens (src/css/app.scss), so the letter and the page it leads to
// read as one thing. Everything a client needs is inline; the <style> block only adds the narrow screen and the dark appearance.
const IMAGES = 'https://raw.githubusercontent.com/CKStudentCouncil/Legislation/refs/heads/main/mail/images';
/** The crest as the letters show it. Its file has white corners, which a round border cuts off on a dark card. */
export const CREST_URL = `${IMAGES}/_0.png`;
// Family names with spaces are valid unquoted, which keeps them out of the way of the attribute's quotes.
const FONT = '-apple-system, BlinkMacSystemFont, Segoe UI, PingFang TC, Noto Sans TC, Microsoft JhengHei, sans-serif';
const INK = '#16181b';
const INK_2 = '#565d66';
const ACCENT = '#0f6e4b';

/** The color of links and buttons, in the light and the dark appearance, and what is written on a filled button in the dark. */
const ACCENTS = {
  color: { light: ACCENT, dark: '#55d3a0', onDark: '#06251a' },
  mono: { light: INK, dark: '#f1f2f4', onDark: INK },
};

/** A link inside a line of text. The address and the label are emitted as they are, so both must already be safe. */
export function inlineLink(href: string, label: string) {
  return `<a href="${href}" class="mail-link" rel="noopener" style="color: ${ACCENT}; text-decoration: underline;" target="_blank">${label}</a>`;
}

/** A paragraph in a table of its own, which every mail client spaces the same way. */
function block(name: string, padding: string, style: string, inner: string) {
  return `<table border="0" cellpadding="0" cellspacing="0" class="paragraph_block ${name}" role="presentation" width="100%">
<tr>
<td class="mail-pad" style="padding: ${padding}; font-family: ${FONT}; word-break: break-word; ${style}">
${inner}
</td>
</tr>
</table>`;
}

/** The first button is filled and the second outlined, so that one of them is plainly the thing to do. */
function button(link: string, text: string, primary: boolean, accent: string) {
  const fill = primary ? accent : '#ffffff';
  const color = primary ? '#ffffff' : accent;
  return `<table border="0" cellpadding="0" cellspacing="0" class="button_block" role="presentation" width="100%">
<tr>
<td class="mail-pad" style="padding: 8px 32px 0;">
<table border="0" cellpadding="0" cellspacing="0" class="mail-button" role="presentation">
<tr>
<td align="center" bgcolor="${fill}" class="${primary ? 'mail-primary' : 'mail-secondary'}" style="border: 1px solid ${accent}; border-radius: 8px; mso-padding-alt: 12px 24px;">
<a href="${link}" style="display: inline-block; padding: 12px 24px; font-family: ${FONT}; font-size: 16px; font-weight: 700; line-height: 20px; color: ${color}; text-decoration: none;" target="_blank"><span>${text}</span></a>
</td>
</tr>
</table>
</td>
</tr>
</table>`;
}

export function getMailTemplate(options: MailTemplateOptions) {
  const { title, titleLink, greeting, contentLines, actionText, actionLink, actionText2, actionLink2, actionMessage } = options;

  const accent = ACCENTS[options.mono ? 'mono' : 'color'];

  const renderTitle = titleLink
    ? `<a href="${titleLink}" rel="noopener" class="mail-title" style="color: ${INK}; text-decoration: none;" target="_blank"><strong>${title}</strong></a>`
    : `<strong>${title}</strong>`;

  const renderGreetingBlock = greeting
    ? block('block-3', '20px 32px 0', `font-size: 16px; line-height: 1.7; color: ${INK};`, `<span class="mail-ink">${greeting}</span>`)
    : '';

  const renderContentLines = contentLines.map((line) => `<p style="margin: 0 0 6px;"><span class="mail-ink">${line}</span></p>`).join('\n');

  const renderActionMessage = actionMessage
    ? block('block-7', '14px 32px 6px', `font-size: 15px; line-height: 1.7; color: ${INK_2};`, `<span class="mail-ink-2">${actionMessage}</span>`)
    : '';

  const renderActionBlock =
    (actionLink && actionText ? button(actionLink, actionText, true, accent.light) : '') +
    (actionLink2 && actionText2 ? button(actionLink2, actionText2, false, accent.light) : '');

  // The name beside the crest is part of the logo, so it takes the ink colour and not the secondary grey. The crest's file has white corners,
  // which the radius cuts off on a dark card.
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<title>班聯會法律與公文系統</title>
<meta content="text/html; charset=utf-8" http-equiv="Content-Type"/>
<meta content="width=device-width, initial-scale=1.0" name="viewport"/>
<meta content="light dark" name="color-scheme"/>
<meta content="light dark" name="supported-color-schemes"/>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch><o:AllowPNG/></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  body { margin: 0; padding: 0; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: inherit !important; }
  @media (max-width: 620px) {
    .mail-outer { padding: 0 !important; }
    .mail-card { border-radius: 0 !important; }
    .mail-pad { padding-left: 20px !important; padding-right: 20px !important; }
    .mail-button { width: 100% !important; }
  }
  @media (prefers-color-scheme: dark) {
    .mail-ground { background-color: #101113 !important; }
    .mail-card { background-color: #1b1d20 !important; }
    .mail-rule { border-color: #303338 !important; }
    .mail-ink, .mail-title { color: #f1f2f4 !important; }
    .mail-ink-2 { color: #a9b0b9 !important; }
    .mail-link { color: ${accent.dark} !important; }
    .mail-primary { background-color: ${accent.dark} !important; border-color: ${accent.dark} !important; }
    .mail-primary a { color: ${accent.onDark} !important; }
    .mail-secondary { background-color: #1b1d20 !important; border-color: ${accent.dark} !important; }
    .mail-secondary a { color: ${accent.dark} !important; }
  }
</style>
</head>
<body class="mail-ground" style="margin: 0; padding: 0; background-color: #f3f4f6; -webkit-text-size-adjust: none; text-size-adjust: none;">
<table border="0" cellpadding="0" cellspacing="0" class="mail-ground" role="presentation" style="background-color: #f3f4f6;" width="100%">
<tr>
<td align="center" class="mail-outer" style="padding: 24px 12px;">
<!--[if mso]><table align="center" border="0" cellpadding="0" cellspacing="0" role="presentation" width="600"><tr><td><![endif]-->
<table border="0" cellpadding="0" cellspacing="0" class="mail-card" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; text-align: left;" width="100%">
<tr>
<td>
<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%">
<tr>
<td class="mail-pad mail-rule" style="padding: 20px 32px 16px; border-bottom: 1px solid #dde0e4;">
<table border="0" cellpadding="0" cellspacing="0" role="presentation">
<tr>
<td style="padding-right: 12px;"><img alt="建中班聯會會徽" height="40" src="${CREST_URL}" style="display: block; border: 0; border-radius: 50%; width: 40px; height: 40px;" width="40"/></td>
<td class="mail-ink" style="font-family: ${FONT}; font-size: 15px; font-weight: 700; line-height: 1.4; color: ${INK};">臺北市立建國高級中學<br/>班聯會法律與公文系統</td>
</tr>
</table>
</td>
</tr>
</table>
<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%">
<tr>
<td class="mail-pad" style="padding: 24px 32px 0;">
<h1 class="mail-ink" style="margin: 0; font-family: ${FONT}; font-size: 24px; line-height: 1.35; color: ${INK}; word-break: break-word;">${renderTitle}</h1>
</td>
</tr>
</table>
${renderGreetingBlock}
${block('block-5', '10px 32px 0', `font-size: 16px; line-height: 1.7; color: ${INK};`, renderContentLines)}
${renderActionMessage}
${renderActionBlock}
${block('block-9', '24px 32px 28px', `font-size: 14px; line-height: 1.6; color: ${INK_2};`, '<p class="mail-ink-2" style="margin: 0;">班聯會法律與公文系統 敬上</p>')}
</td>
</tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
<p class="mail-ink-2" style="margin: 16px 0 0; font-family: ${FONT}; font-size: 13px; line-height: 2.6; color: ${INK_2};">
<a class="mail-link" href="https://law.cksc.tw" style="color: ${accent.light}; margin: 0 10px;" target="_blank">law.cksc.tw</a>
<a class="mail-link" href="https://www.facebook.com/%E5%BB%BA%E4%B8%AD%E7%8F%AD%E8%81%AF%E6%9C%83%E7%AB%8B%E6%B3%95%E9%83%A8%E9%96%80%E7%8F%AD%E4%BB%A3%E5%A4%A7%E6%9C%83-296993321019463" style="color: ${accent.light}; margin: 0 10px;" target="_blank">Facebook</a>
<a class="mail-link" href="https://www.instagram.com/cksc.rep?utm_source=mail" style="color: ${accent.light}; margin: 0 10px;" target="_blank">Instagram</a>
<a class="mail-link" href="https://sites.google.com/gl.ck.tp.edu.tw/cksc/%E7%8F%AD%E4%BB%A3%E5%A4%A7%E6%9C%83" style="color: ${accent.light}; margin: 0 10px;" target="_blank">班代大會網站</a>
</p>
</td>
</tr>
</table>
</body>
</html>`;
}
