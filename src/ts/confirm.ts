// The confirmation asked before something that is hard to take back. Client-only: it opens a Quasar dialog.
import { Dialog } from 'quasar';

export interface Confirmation {
  title: string;
  message: string;
  /** The button that goes ahead, naming what it does (刪除公文, not 確定). */
  ok: string;
  /** Red, with 取消 focused, for what removes something. */
  danger?: boolean;
}

export function confirmAction({ title, message, ok, danger = false }: Confirmation, then: () => void): void {
  Dialog.create({
    title,
    message,
    focus: danger ? 'cancel' : 'ok',
    cancel: { label: '取消', flat: true, noCaps: true },
    ok: { label: ok, color: danger ? 'negative' : 'primary', unelevated: true, noCaps: true },
  }).onOk(then);
}
