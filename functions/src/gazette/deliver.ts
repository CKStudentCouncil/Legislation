// Mails queued issues, one letter per reader, within the day's allowance. Safe to run again: each reader's record says what they have had.
import { FieldValue } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { db } from '../firebase';
import { gazetteIssueMail, gazetteSubject } from '../mail/gazette';
import { MAIL_FROM, bulkMailTransport } from '../mail/transport';
import { report } from '../sentry';
import { DAILY_ISSUE_LIMIT, SITE, config, deliveries, issues, oneClickLink, quota, subscribers, unsubscribeLink } from './store';
import type { Delivery, Subscriber } from './store';
import type { GazetteIssue } from '../../../src/ts/gazette';

const LEASE_MS = 10 * 60 * 1000;
const MAX_FAILURES = 3;

/** Whether a failed send says something about the account or the connection rather than about this one address. */
export function isSystemicMailError(error: unknown): boolean {
  const { code, responseCode, response } = (error ?? {}) as { code?: string; responseCode?: number; response?: string };
  if (code && ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNRESET', 'EPROTOCOL'].includes(code)) return true;
  if (responseCode && (responseCode < 500 || [530, 534, 535].includes(responseCode))) return true;
  // Gmail's answer when the day's allowance is used up is a 550 with 5.4.5.
  return /5\.4\.5|quota|rate limit|too many/i.test(response ?? '');
}

export function issueLetter(issue: GazetteIssue, token: string, email: string) {
  return {
    from: MAIL_FROM,
    to: email,
    subject: gazetteSubject(issue.period),
    html: gazetteIssueMail(issue, { base: SITE, unsubscribeLink: unsubscribeLink(token) }),
    headers: {
      'List-Unsubscribe': `<${oneClickLink(token)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

export interface DeliveryRun {
  sent: number;
  failed: number;
  /** Readers still waiting after this run, over all queued issues. */
  remaining: number;
  paused: boolean;
}

/** Sends what is queued until the day's allowance or `deadline` (ms since the epoch) is reached. */
export async function deliverPending(deadline: number): Promise<DeliveryRun> {
  const run: DeliveryRun = { sent: 0, failed: 0, remaining: 0, paused: (await config().get()).data()?.paused === true };
  if (run.paused) return run;
  const queued = (await deliveries().where('status', '==', 'pending').get()).docs.sort((a, b) => a.id.localeCompare(b.id));
  for (const queuedIssue of queued) {
    const stopped = await deliverIssue(queuedIssue.id, deadline, run);
    if (stopped) break;
  }
  return run;
}

// Resolves to true when nothing more should be sent in this run.
async function deliverIssue(period: string, deadline: number, run: DeliveryRun): Promise<boolean> {
  const ref = deliveries().doc(period);
  const claimed = await db.runTransaction(async (tx) => {
    const delivery = (await tx.get(ref)).data() as Delivery | undefined;
    if (!delivery || delivery.status !== 'pending' || (delivery.lockedUntil ?? 0) > Date.now()) return null;
    tx.update(ref, { lockedUntil: Date.now() + LEASE_MS });
    return delivery;
  });
  if (!claimed) return false;

  const issue = (await issues().doc(period).get()).data() as GazetteIssue | undefined;
  if (!issue) {
    await ref.update({ status: 'done', finishedAt: Date.now(), lockedUntil: 0 });
    return false;
  }

  let sent = 0;
  let failed = 0;
  let stop = false;
  const transport = bulkMailTransport();
  try {
    const confirmed = await subscribers().where('status', '==', 'confirmed').get();
    const waiting = confirmed.docs
      .map((d) => ({ ref: d.ref, data: d.data() as Subscriber }))
      .filter(({ data }) => (data.confirmedAt ?? Infinity) <= claimed.createdAt && (data.lastSentPeriod ?? '') < period)
      // An address that has been giving trouble goes to the back, so that it cannot hold up everyone else.
      .sort((a, b) => (a.data.failures ?? 0) - (b.data.failures ?? 0));
    let allowance = DAILY_ISSUE_LIMIT - (((await quota(Date.now()).get()).data()?.issueSends as number | undefined) ?? 0);
    let handled = 0;
    for (const reader of waiting) {
      if (allowance <= 0 || Date.now() >= deadline) {
        stop = true;
        break;
      }
      try {
        await transport.sendMail(issueLetter(issue, reader.data.token, reader.data.email));
        await reader.ref.update({ lastSentPeriod: period, failures: 0 });
        sent++;
        allowance--;
        await quota(Date.now()).set({ issueSends: FieldValue.increment(1) }, { merge: true });
      } catch (error) {
        const failures = (reader.data.failures ?? 0) + 1;
        if (isSystemicMailError(error)) {
          await reader.ref.update({ failures });
          logger.error('Gazette mailing stopped: the mail service refused', { period, error: String(error) });
          await report(error, 'gazette-delivery');
          stop = true;
          break;
        }
        logger.warn('Gazette mail to one reader failed', { period, error: String(error) });
        // Passed over for this issue; an address that fails issue after issue is not written to again.
        await reader.ref.update({ lastSentPeriod: period, failures, ...(failures >= MAX_FAILURES ? { status: 'bounced' } : {}) });
        failed++;
      }
      handled++;
    }
    const left = waiting.length - handled;
    run.remaining += left;
    await ref.update({
      sent: FieldValue.increment(sent),
      failed: FieldValue.increment(failed),
      lockedUntil: 0,
      ...(left === 0 ? { status: 'done', finishedAt: Date.now() } : {}),
    });
  } finally {
    transport.close();
    run.sent += sent;
    run.failed += failed;
  }
  return stop;
}
