import { matCheckCircle, matReportProblem } from '@quasar/extras/material-icons';
import { Notify } from 'quasar';
import type { DocumentSpecificIdentity, DocumentType } from './models.ts';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { captureError } from 'boot/sentry.ts';
import { exception } from 'vue-gtag';

// This page's URL, pointing at one part of it when given one: a clause (`?c=`) by default, or another query parameter such as the lawsuit
// page's document (`?d=`).
export function copyLink(href?: string | number | null, param = 'c') {
  void copyText(location.protocol + '//' + location.host + location.pathname + (href ? `?${param}=${encodeURIComponent(href)}` : ''));
}

export function copyLawLink(id: string) {
  void copyText(window.location.origin + (window.location.origin.endsWith('/') ? '' : '/') + 'legislation/' + id);
}

export function copyDocLink(id: string) {
  void copyText(window.location.origin + (window.location.origin.endsWith('/') ? '' : '/') + 'document/' + id);
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notifySuccess('已複製連結');
  } catch (e) {
    notifyError('無法複製連結', e);
  }
}

export async function generateDocumentIdNumber(specific: DocumentSpecificIdentity, type: DocumentType) {
  // e.g. 07620000001，1.公文之文號,由十二碼組成,前三碼為屆次,第四碼為期間次,第五碼為部門碼,第六、七碼為機關碼,第八碼為該公文類型,後四碼為流水號。
  // Computing the next serial requires scanning every document of this type — including confidential
  // ones the caller cannot read — so a client list query is (rightly) blocked by firestore.rules.
  // The generateDocumentId Cloud Function does it with the Admin SDK and returns only the number.
  const generateDocumentId = await useFunctionAsync('generateDocumentId');
  const result = await generateDocumentId({ fromSpecific: specific.firebase, type: type.firebase });
  return (result.data as { idNumber: string }).idNumber;
}

export function notifySuccess(message: string): void {
  Notify.create({
    message,
    color: 'positive',
    icon: matCheckCircle,
    position: 'top',
  });
}

/**
 * `report: false` says the toast is the whole response — the failure is the visitor's browser,
 * their connection or an access policy answering correctly, and there is no defect of ours for
 * anyone to fix. It still reaches the console and the GA4 counter, which is where you look to
 * see whether one of these is becoming common; it just does not open an issue. See
 * src/ts/firebase-errors.ts for which failures qualify.
 */
export function notifyError(message: string, e?: any, options?: { report?: boolean }): void {
  Notify.create({
    message,
    color: 'negative',
    icon: matReportProblem,
    position: 'top',
  });
  if (e) {
    console.error(e);
    exception({
      description: message + ': ' + e?.message,
      fatal: false,
      stack: e?.stack,
    });
    // GA4 exceptions are a counter; Sentry keeps the stack, the user and the release.
    if (options?.report !== false) captureError(e, message);
  }
}
