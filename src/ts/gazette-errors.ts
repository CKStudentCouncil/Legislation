// What to tell someone whose gazette request failed. The functions word their own refusals for the reader (a bad address, a used-up
// allowance, a dead link), so those are shown as they come.
import { errorCode, explainFunctionError } from './firebase-errors.ts';
import type { ExplainedError } from './firebase-errors.ts';

const ANSWERED = new Set(['invalid-argument', 'not-found', 'failed-precondition', 'resource-exhausted']);

export function explainGazetteError(e: unknown, fallback: string): ExplainedError {
  const code = errorCode(e).replace(/^functions\//, '');
  if (ANSWERED.has(code) && e instanceof Error) return { message: e.message, report: false };
  return explainFunctionError(e, fallback);
}
