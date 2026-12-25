// Where the gazette keeps its things, and the addresses its letters link to.
//
//  gazettes/{period}             an issue: public information only, readable by anyone (firestore.rules)
//  gazetteSubscribers/{sha256}   an address, its state and its secret link token      |
//  gazetteDeliveries/{period}    how far the mailing of an issue has got              |  no client may read or write these
//  gazetteMeta/{config,quota-…}  the pause switch and the day's sending counts        |
import { db } from '../firebase';
import { IN_EMULATOR } from '../emulator';
import { historyDatePrefix } from '../../../src/ts/shared-utils';

export const issues = () => db.collection('gazettes');
export const subscribers = () => db.collection('gazetteSubscribers');
export const deliveries = () => db.collection('gazetteDeliveries');
export const config = () => db.collection('gazetteMeta').doc('config');
/** The day's counts, by the date in Taiwan. */
export const quota = (now: number) => db.collection('gazetteMeta').doc(`quota-${historyDatePrefix(new Date(now))}`);

// The council's mail account takes about 500 recipients a day, and 公文 notifications go out from it too: what the gazette may use in a day
// stays well under that, and a longer list is finished on the following days.
export const DAILY_ISSUE_LIMIT = 350;
export const DAILY_CONFIRM_LIMIT = 50;

export interface Subscriber {
  email: string;
  status: 'pending' | 'confirmed' | 'bounced';
  /** What the confirm and unsubscribe links carry. */
  token: string;
  createdAt: number;
  /** When confirmation letters went out, the last day's only. */
  confirmSends?: number[];
  confirmedAt?: number;
  /** The newest issue this address has been sent. */
  lastSentPeriod?: string;
  failures?: number;
}

export interface Delivery {
  status: 'pending' | 'done' | 'empty';
  /** When the issue was queued. Whoever confirms after this starts with the next one. */
  createdAt: number;
  sent: number;
  failed: number;
  finishedAt?: number;
  /** Held while a run is sending, so that two runs never write to the same reader. */
  lockedUntil?: number;
}

export const SITE = IN_EMULATOR ? 'http://localhost:9500' : 'https://law.cksc.tw';
export const confirmLink = (token: string) => `${SITE}/gazette/confirm?t=${encodeURIComponent(token)}`;
export const unsubscribeLink = (token: string) => `${SITE}/gazette/unsubscribe?t=${encodeURIComponent(token)}`;
/** The address a mail client posts to for its own 取消訂閱 button (RFC 8058), rewritten to gazetteOneClick by firebase.json. */
export const oneClickLink = (token: string) => `${SITE}/gazette/one-click?t=${encodeURIComponent(token)}`;
