// The council mailbox every notification is sent from. One transport and one sender for the whole project: publishing a 公文, granting access
// to one, and the amendment workflow each used to build their own. Credentials come from functions/.env (written by the deploy workflow);
// a deploy without them still succeeds and mail then fails with `Missing credentials for PLAIN` (see CLAUDE.md > Functions deploy).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTransport } from 'nodemailer';
import type { Transport } from 'nodemailer';
import { IN_EMULATOR } from '../emulator';

export const MAIL_FROM = '建中班聯會法律與公文系統 <cksc77th@gmail.com>';

// In the emulator nothing is sent: each mail is written to sandbox/out/mail, the page to open in a browser and its envelope beside it.
const outbox: Transport = {
  name: 'sandbox-outbox',
  version: '1',
  send(mail, done) {
    const { from, to, subject, html, attachments } = mail.data;
    const folder = resolve('..', 'sandbox', 'out', 'mail'); // the emulator runs in functions/
    const name = `${Date.now()}-${String(subject ?? 'mail')
      .replace(/[\\/:*?"<>|\s]+/g, '_')
      .slice(0, 60)}`;
    try {
      mkdirSync(folder, { recursive: true });
      writeFileSync(resolve(folder, `${name}.html`), String(html ?? ''));
      const envelope = { from, to, subject, attachments: attachments?.map((a) => a.filename) };
      writeFileSync(resolve(folder, `${name}.json`), JSON.stringify(envelope, null, 2));
      done(null, { envelope: mail.message.getEnvelope(), messageId: name });
    } catch (e) {
      done(e as Error, undefined);
    }
  },
};

export const mailTransport = IN_EMULATOR
  ? createTransport(outbox)
  : createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_EMAIL,
        pass: process.env.GMAIL_PASSWORD,
      },
    });
