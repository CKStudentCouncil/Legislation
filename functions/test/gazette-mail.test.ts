/** Joining and leaving the list (subscriptions.ts) and the mailing of an issue (deliver.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, stored, storedAll } from './helpers/fake-db';
import { deliverPending, isSystemicMailError } from '../src/gazette/deliver';
import { DAILY_ISSUE_LIMIT, quota } from '../src/gazette/store';
import type { Subscriber } from '../src/gazette/store';
import {
  confirmGazetteSubscription,
  dropUnconfirmed,
  gazetteOneClick,
  maskEmail,
  subscribeGazette,
  subscriberId,
  unsubscribeGazette,
} from '../src/gazette/subscriptions';

const sendMail = vi.hoisted(() => vi.fn());
const close = vi.hoisted(() => vi.fn());

vi.mock('../src/firebase', async () => ({ db: (await import('./helpers/fake-db')).fakeDb, auth: {} }));
vi.mock('../src/mail/transport', () => ({
  MAIL_FROM: 'from@example.test',
  mailTransport: { sendMail },
  bulkMailTransport: () => ({ sendMail, close }),
}));

const call = (fn: unknown, data: unknown, ip = '203.0.113.7') =>
  (fn as { run: (request: unknown) => Promise<Record<string, unknown>> }).run({ data, rawRequest: { ip } });
const subscriber = (email: string) => stored('gazetteSubscribers', subscriberId(email)) as unknown as Subscriber;
const linkToken = () => /\/gazette\/confirm\?t=([\w-]+)/.exec(sendMail.mock.lastCall![0].html)![1]!;

beforeEach(() => {
  resetDb();
  sendMail.mockReset().mockResolvedValue({});
  close.mockReset();
});

describe('subscribing', () => {
  it('writes to the address once and confirms through the link', async () => {
    await call(subscribeGazette, { email: '  Reader@Example.TEST ' });

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.lastCall![0]).toMatchObject({ to: 'reader@example.test' });
    expect(subscriber('reader@example.test').status).toBe('pending');

    const result = await call(confirmGazetteSubscription, { token: linkToken() });
    expect(result).toEqual({ success: true, email: 're***@example.test' });
    expect(subscriber('reader@example.test')).toMatchObject({ status: 'confirmed' });
  });

  it('answers the same for an address already on the list, and writes nothing to it', async () => {
    await call(subscribeGazette, { email: 'reader@example.test' });
    await call(confirmGazetteSubscription, { token: linkToken() });
    sendMail.mockClear();

    expect(await call(subscribeGazette, { email: 'reader@example.test' })).toEqual({ success: true });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('does not send a second confirmation right away', async () => {
    await call(subscribeGazette, { email: 'reader@example.test' });
    await call(subscribeGazette, { email: 'reader@example.test' });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('refuses one source after five letters a day', async () => {
    for (let i = 0; i < 5; i++) await call(subscribeGazette, { email: `r${i}@example.test` });
    await expect(call(subscribeGazette, { email: 'r5@example.test' })).rejects.toMatchObject({ code: 'resource-exhausted' });
    await call(subscribeGazette, { email: 'r5@example.test' }, '198.51.100.1');
    expect(sendMail).toHaveBeenCalledTimes(6);
  });

  it('forgets the attempt when the letter could not be sent', async () => {
    sendMail.mockRejectedValueOnce(new Error('down'));
    await expect(call(subscribeGazette, { email: 'reader@example.test' })).rejects.toThrow('down');
    await call(subscribeGazette, { email: 'reader@example.test' });
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('says nothing to a robot that fills in the hidden field, and refuses what is not an address', async () => {
    expect(await call(subscribeGazette, { email: 'bot@example.test', website: 'spam' })).toEqual({ success: true });
    await expect(call(subscribeGazette, { email: 'not an address' })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('refuses a link that matches nothing', async () => {
    await expect(call(confirmGazetteSubscription, { token: 'no-such-token' })).rejects.toMatchObject({ code: 'not-found' });
    await expect(call(confirmGazetteSubscription, {})).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('masks what it repeats back', () => {
    expect(maskEmail('a@b.tw')).toBe('a***@b.tw');
  });
});

const reader = (email: string, over: Partial<Subscriber> = {}): Subscriber => ({
  email,
  status: 'confirmed',
  token: `token-of-${email}`,
  createdAt: 1,
  confirmedAt: 2,
  ...over,
});
const list = (...readers: Subscriber[]) => Object.fromEntries(readers.map((r) => [subscriberId(r.email), r as never]));

describe('leaving', () => {
  beforeEach(() => resetDb({ gazetteSubscribers: list(reader('a@example.test')) }));

  it('deletes the address, and asking twice is not an error', async () => {
    await call(unsubscribeGazette, { token: 'token-of-a@example.test' });
    await call(unsubscribeGazette, { token: 'token-of-a@example.test' });
    expect(storedAll('gazetteSubscribers')).toEqual({});
  });

  it('removes on a mail client’s POST and only asks on a visit', async () => {
    const response = { status: vi.fn().mockReturnThis(), send: vi.fn(), redirect: vi.fn() };
    const request = (method: string) => ({ method, query: { t: 'token-of-a@example.test' }, headers: {}, header: () => undefined });
    const run = gazetteOneClick as unknown as (request: unknown, response: unknown) => Promise<void>;

    await run(request('GET'), response);
    expect(response.redirect).toHaveBeenCalledWith(302, expect.stringContaining('/gazette/unsubscribe?t='));
    expect(Object.keys(storedAll('gazetteSubscribers'))).toHaveLength(1);

    await run(request('POST'), response);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(storedAll('gazetteSubscribers')).toEqual({});
  });

  it('forgets an address that never confirmed, after a week', async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = 100 * day;
    resetDb({
      gazetteSubscribers: list(
        reader('old@example.test', { status: 'pending', createdAt: now - 8 * day }),
        reader('asked-again@example.test', { status: 'pending', createdAt: now - 8 * day, confirmSends: [now - day] }),
        reader('confirmed@example.test', { createdAt: now - 80 * day }),
      ),
    });

    await dropUnconfirmed(now);

    expect(Object.values(storedAll('gazetteSubscribers')).map((s) => s.email)).toEqual(['asked-again@example.test', 'confirmed@example.test']);
  });
});

describe('delivery', () => {
  const issue = { period: '2026-12', assembledAt: 10, laws: [], documents: [] };
  const queued = { status: 'pending', createdAt: 100, sent: 0, failed: 0 };
  const seed = (readers: Subscriber[], more: Record<string, Record<string, Record<string, unknown>>> = {}) =>
    resetDb({ gazettes: { '2026-12': issue }, gazetteDeliveries: { '2026-12': queued }, gazetteSubscribers: list(...readers), ...more });
  const later = () => Date.now() + 60_000;

  it('writes to each reader once, with their own way out', async () => {
    seed([reader('a@example.test'), reader('b@example.test')]);

    expect(await deliverPending(later())).toEqual({ sent: 2, failed: 0, remaining: 0, paused: false });
    expect(await deliverPending(later())).toEqual({ sent: 0, failed: 0, remaining: 0, paused: false });

    expect(sendMail).toHaveBeenCalledTimes(2);
    const letter = sendMail.mock.calls[0]![0];
    expect(letter.headers['List-Unsubscribe']).toContain('/gazette/one-click?t=token-of-a');
    expect(letter.html).toContain('/gazette/unsubscribe?t=token-of-a');
    expect(stored('gazetteDeliveries', '2026-12')).toMatchObject({ status: 'done', sent: 2 });
    expect(subscriber('a@example.test').lastSentPeriod).toBe('2026-12');
    expect(close).toHaveBeenCalled();
  });

  it('leaves out whoever confirmed after the issue was queued, and whoever has not confirmed', async () => {
    seed([reader('late@example.test', { confirmedAt: 101 }), reader('pending@example.test', { status: 'pending' })]);
    expect(await deliverPending(later())).toMatchObject({ sent: 0, remaining: 0 });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('stops at the day’s allowance and keeps the issue queued', async () => {
    seed([reader('a@example.test'), reader('b@example.test'), reader('c@example.test')]);
    await quota(Date.now()).set({ issueSends: DAILY_ISSUE_LIMIT - 2 }, { merge: true });

    expect(await deliverPending(later())).toEqual({ sent: 2, failed: 0, remaining: 1, paused: false });
    expect(stored('gazetteDeliveries', '2026-12')).toMatchObject({ status: 'pending', sent: 2, lockedUntil: 0 });
  });

  it('sends nothing while paused', async () => {
    seed([reader('a@example.test')], { gazetteMeta: { config: { paused: true } } });
    expect(await deliverPending(later())).toMatchObject({ paused: true, sent: 0 });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('stops the whole run when the account is refused', async () => {
    seed([reader('a@example.test'), reader('b@example.test')]);
    sendMail.mockRejectedValue(Object.assign(new Error('auth'), { code: 'EAUTH' }));

    expect(await deliverPending(later())).toEqual({ sent: 0, failed: 0, remaining: 2, paused: false });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(subscriber('a@example.test').status).toBe('confirmed');
  });

  it('passes over one bad address, and gives up on it after three issues', async () => {
    seed([reader('bad@example.test', { failures: 2 }), reader('good@example.test')]);
    sendMail.mockImplementation(async (letter: { to: string }) => {
      if (letter.to === 'bad@example.test') throw Object.assign(new Error('no such user'), { code: 'EENVELOPE', responseCode: 550 });
    });

    expect(await deliverPending(later())).toMatchObject({ sent: 1, failed: 1, remaining: 0 });
    expect(subscriber('bad@example.test')).toMatchObject({ status: 'bounced', failures: 3 });
  });

  it.each([
    [{ code: 'ECONNECTION' }, true],
    [{ responseCode: 421 }, true],
    [{ responseCode: 550, response: '550-5.4.5 Daily user sending limit exceeded' }, true],
    [{ responseCode: 550, response: '550 5.1.1 The email account does not exist' }, false],
    [{ code: 'EENVELOPE', responseCode: 553 }, false],
  ])('reads %o as systemic: %s', (error, systemic) => {
    expect(isSystemicMailError(error)).toBe(systemic);
  });
});
