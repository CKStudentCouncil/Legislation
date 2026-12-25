// Joining and leaving the list. Anyone may, without signing in, so every door here is narrow: an address is written to only to confirm itself
// (a few times a day at most), the day's confirmation letters are capped, and nothing says whether an address is already on the list.
import { createHash, randomBytes } from 'node:crypto';
import { HttpsError } from 'firebase-functions/https';
import { isEmailShaped } from '../email-address';
import { db } from '../firebase';
import { gazetteConfirmMail } from '../mail/gazette';
import { MAIL_FROM, mailTransport } from '../mail/transport';
import { globalFunctionOptions } from '../options';
import { onCall, onRequest } from '../sentry';
import { DAILY_CONFIRM_LIMIT, SITE, confirmLink, quota, subscribers, unsubscribeLink } from './store';
import type { Subscriber } from './store';

const HOUR = 60 * 60 * 1000;
const RESEND_AFTER_MS = 10 * 60 * 1000;
const SENDS_PER_DAY = 3;
const SENDS_PER_SOURCE = 5;
const PENDING_KEPT_MS = 7 * 24 * HOUR;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The key an address is filed under, so that signing up twice finds the first record. */
export const subscriberId = (email: string) => sha256(email);

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export const subscribeGazette = onCall(globalFunctionOptions, async (request) => {
  // A field people never see and form-filling robots fill in.
  if (request.data?.website) return { success: true };
  const email = normalizeEmail(request.data?.email);
  if (email.length > 254 || !isEmailShaped(email)) throw new HttpsError('invalid-argument', '電子郵件格式不正確。');

  const now = Date.now();
  const ref = subscribers().doc(subscriberId(email));
  const counts = quota(now);
  const source = sha256(request.rawRequest?.ip ?? '').slice(0, 16);

  // The token to mail, or null when nothing is to be sent.
  const token = await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data() as Subscriber | undefined;
    const day = (await tx.get(counts)).data() ?? {};
    if (current?.status === 'confirmed') return null;
    const sends = (current?.confirmSends ?? []).filter((t) => t > now - 24 * HOUR);
    if (sends.length >= SENDS_PER_DAY || sends.some((t) => t > now - RESEND_AFTER_MS)) return null;
    const confirmations = (day.confirmations as number | undefined) ?? 0;
    const fromSource = (day.sources as Record<string, number> | undefined)?.[source] ?? 0;
    if (confirmations >= DAILY_CONFIRM_LIMIT || fromSource >= SENDS_PER_SOURCE) {
      throw new HttpsError('resource-exhausted', '今天寄出的確認信已達上限，請明天再試。');
    }
    const issued = current?.token ?? randomBytes(24).toString('base64url');
    const record: Subscriber = { email, status: 'pending', token: issued, createdAt: current?.createdAt ?? now, confirmSends: [...sends, now] };
    tx.set(ref, record);
    tx.set(counts, { confirmations: confirmations + 1, sources: { [source]: fromSource + 1 } }, { merge: true });
    return issued;
  });

  if (token) {
    try {
      await mailTransport.sendMail({
        from: MAIL_FROM,
        to: email,
        subject: '[公報] 請確認訂閱',
        html: gazetteConfirmMail(confirmLink(token)),
      });
    } catch (error) {
      // Nothing arrived, so trying again must send again.
      await ref.update({ confirmSends: [] });
      throw error;
    }
  }
  return { success: true };
});

function tokenOf(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 64) {
    throw new HttpsError('invalid-argument', '連結不完整，請從信中重新點選。');
  }
  return value;
}

async function findByToken(token: string) {
  return (await subscribers().where('token', '==', token).limit(1).get()).docs[0];
}

/** `ab***@gmail.com`: enough for the reader to know which address this was, and no more. */
export function maskEmail(email: string) {
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}

export const confirmGazetteSubscription = onCall(globalFunctionOptions, async (request) => {
  const found = await findByToken(tokenOf(request.data?.token));
  if (!found) throw new HttpsError('not-found', '這個確認連結已經失效，請重新訂閱。');
  const subscriber = found.data() as Subscriber;
  if (subscriber.status !== 'confirmed') await found.ref.update({ status: 'confirmed', confirmedAt: Date.now(), failures: 0 });
  return { success: true, email: maskEmail(subscriber.email) };
});

/** Leaving deletes the address: there is no reason to keep it. Asking twice is not an error. */
async function removeByToken(token: string) {
  const found = await findByToken(token);
  if (found) await found.ref.delete();
}

export const unsubscribeGazette = onCall(globalFunctionOptions, async (request) => {
  await removeByToken(tokenOf(request.data?.token));
  return { success: true };
});

// What a mail client's own unsubscribe button posts to (RFC 8058): no page, no question. A person who opens the address is sent to the page
// that asks first, because mail scanners open links.
export const gazetteOneClick = onRequest(globalFunctionOptions, async (request, response) => {
  const token = request.query.t;
  if (typeof token !== 'string' || token.length < 8 || token.length > 64) {
    response.status(400).send('Bad Request');
    return;
  }
  if (request.method !== 'POST') {
    response.redirect(302, token === 'test' ? `${SITE}/gazette` : unsubscribeLink(token));
    return;
  }
  await removeByToken(token);
  response.status(200).send('OK');
});

/** Addresses that never confirmed are forgotten after a week. */
export async function dropUnconfirmed(now: number) {
  const pending = await subscribers().where('status', '==', 'pending').get();
  const stale = pending.docs.filter((d) => {
    const { confirmSends, createdAt } = d.data() as Subscriber;
    return Math.max(createdAt, ...(confirmSends ?? [])) < now - PENDING_KEPT_MS;
  });
  await Promise.all(stale.map((d) => d.ref.delete()));
}
