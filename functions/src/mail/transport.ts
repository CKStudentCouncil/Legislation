// The council mailbox every notification is sent from. One transport and one sender for the whole project: publishing a 公文, granting access
// to one, and the amendment workflow each used to build their own. Credentials come from functions/.env (written by the deploy workflow);
// a deploy without them still succeeds and mail then fails with `Missing credentials for PLAIN` (see CLAUDE.md > Functions deploy).
import { createTransport } from 'nodemailer';

export const MAIL_FROM = '建中班聯會法律與公文系統 <cksc77th@gmail.com>';

export const mailTransport = createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_EMAIL,
    pass: process.env.GMAIL_PASSWORD,
  },
});
