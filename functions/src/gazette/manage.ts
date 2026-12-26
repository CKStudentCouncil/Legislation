// The monthly run, and what the 主席 can do about it from /manage/gazette.
//
// `gazetteDaily` runs every day at noon: it builds any issue that is missing (on the 1st, the month just ended, which it also queues for mailing)
// and sends what is queued. Running it daily is what finishes a list longer than one day's allowance, and what retries a run that failed.
import { HttpsError } from 'firebase-functions/https';
import * as logger from 'firebase-functions/logger';
import { checkRole } from '../auth';
import { mailTransport } from '../mail/transport';
import { globalFunctionOptions } from '../options';
import { onCall, onSchedule } from '../sentry';
import { assembleIssue } from './assemble';
import { deliverPending, issueLetter } from './deliver';
import { DAILY_ISSUE_LIMIT, config, deliveries, issues, quota, subscribers } from './store';
import type { Delivery } from './store';
import { dropUnconfirmed } from './subscriptions';
import { GAZETTE_ARCHIVE_START, GAZETTE_EMAIL_START, isPeriod, periodOf, shiftPeriod } from '../../../src/ts/gazette';
import type { GazetteIssue } from '../../../src/ts/gazette';

/** Collects the month and stores it; null when the month has nothing to print, and then nothing is stored. */
export async function buildIssue(period: string, now: number): Promise<GazetteIssue | null> {
  const issue = await assembleIssue(period, now);
  if (issue.laws.length + issue.documents.length === 0) return null;
  await issues().doc(period).set(issue);
  return issue;
}

/**
 * Builds the issues that are due and missing. Only the month just ended is ever queued for mailing, so that a long outage, or the first run, can
 * never send a pile of old issues at once.
 */
export async function ensureIssues(now: number) {
  const last = shiftPeriod(periodOf(now), -1);
  for (let period = GAZETTE_ARCHIVE_START; period <= last; period = shiftPeriod(period, 1)) {
    if (period === last && period >= GAZETTE_EMAIL_START) {
      if ((await deliveries().doc(period).get()).exists) continue;
      const issue = await buildIssue(period, now);
      const delivery: Delivery = { status: issue ? 'pending' : 'empty', createdAt: now, sent: 0, failed: 0 };
      await deliveries().doc(period).create(delivery);
      logger.info('Gazette issue queued', { period, status: delivery.status });
    } else if (!(await issues().doc(period).get()).exists) {
      await buildIssue(period, now);
    }
  }
}

async function runDaily(deadline: number) {
  const now = Date.now();
  await ensureIssues(now);
  await dropUnconfirmed(now);
  return deliverPending(deadline);
}

export const gazetteDaily = onSchedule(
  { ...globalFunctionOptions, schedule: '0 12 * * *', timeZone: 'Asia/Taipei', timeoutSeconds: 540 },
  async () => {
    const run = await runDaily(Date.now() + 8 * 60 * 1000);
    logger.info('Gazette daily run', run);
  },
);

async function status(now: number) {
  const [confirmed, pending, paused, day, built, mailed] = await Promise.all([
    subscribers().where('status', '==', 'confirmed').count().get(),
    subscribers().where('status', '==', 'pending').count().get(),
    config().get(),
    quota(now).get(),
    issues().get(),
    deliveries().get(),
  ]);
  const delivery = new Map(mailed.docs.map((d) => [d.id, d.data() as Delivery]));
  return {
    paused: paused.data()?.paused === true,
    subscribers: { confirmed: confirmed.data().count, pending: pending.data().count },
    sentToday: (day.data()?.issueSends as number | undefined) ?? 0,
    dailyLimit: DAILY_ISSUE_LIMIT,
    currentPeriod: periodOf(now),
    emailStart: GAZETTE_EMAIL_START,
    issues: built.docs
      .map((d) => {
        const issue = d.data() as GazetteIssue;
        const sending = delivery.get(d.id);
        return {
          period: d.id,
          laws: issue.laws.length,
          documents: issue.documents.length,
          delivery: sending ? { status: sending.status, sent: sending.sent, failed: sending.failed } : null,
        };
      })
      .sort((a, b) => b.period.localeCompare(a.period)),
  };
}

/** The month an action names: any up to this one, or, to be stored, any that has ended. */
function periodArgument(value: unknown, now: number, completed: boolean): string {
  const current = periodOf(now);
  if (!isPeriod(value) || value > current || (completed && value === current)) {
    throw new HttpsError('invalid-argument', completed ? '只能建立已經結束的月份。' : '月份不正確。');
  }
  return value;
}

export const manageGazette = onCall({ ...globalFunctionOptions, timeoutSeconds: 120 }, async (request) => {
  await checkRole(request, 'Chairman');
  const now = Date.now();
  const { action, period } = (request.data ?? {}) as { action?: string; period?: unknown };
  switch (action) {
    case 'status':
      return status(now);
    case 'preview':
      return assembleIssue(periodArgument(period, now, false), now);
    case 'build': {
      const issue = await buildIssue(periodArgument(period, now, true), now);
      if (!issue) throw new HttpsError('failed-precondition', '這個月沒有可收錄的法規異動或公開公文。');
      return { success: true };
    }
    case 'test': {
      const month = periodArgument(period, now, false);
      const to = request.auth?.token.email;
      if (!to) throw new HttpsError('failed-precondition', '這個帳號沒有電子郵件。');
      const issue = (await issues().doc(month).get()).data() as GazetteIssue | undefined;
      const letter = issueLetter(issue ?? (await assembleIssue(month, now)), 'test', to);
      await mailTransport.sendMail({ ...letter, subject: `[測試] ${letter.subject}` });
      return { success: true, email: to };
    }
    case 'pause':
    case 'resume':
      await config().set({ paused: action === 'pause' }, { merge: true });
      logger.info(`Gazette mailing ${action}d`, { uid: request.auth?.uid });
      return { success: true };
    case 'run':
      // Shorter than the daily run: the page is waiting for the answer.
      return runDaily(now + 50 * 1000);
    default:
      throw new HttpsError('invalid-argument', 'Unknown action.');
  }
});
