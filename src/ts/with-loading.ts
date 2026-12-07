// The write flow nearly every manage page repeats: show the spinner, do the work, and on failure tell the person and stop; either way the
// spinner goes. Client-only: it uses Quasar's Loading and Notify.
import { Loading } from 'quasar';
import type { ExplainedError } from './firebase-errors.ts';
import { notifyError } from './utils.ts';

export interface WithLoadingOptions {
  /** The spinner's text, as `Loading.show({ message })`. A task may change it later by calling `Loading.show({ message })` itself. */
  message?: string;
  /**
   * Turns a failure into the toast's text and says whether it is a defect worth reporting. Pass one of the `explain*` helpers from
   * firebase-errors.ts when the failure may be the person's own (signed out, no permission, offline); without it the toast is the fixed
   * message and the failure is always reported.
   */
  explain?: (e: unknown, fallback: string) => ExplainedError;
}

/**
 * Runs `task` under the loading spinner. Resolves to `true` when it finished, and to `false` after toasting `failure` for a throw. The
 * spinner is hidden in both cases.
 *
 * A task may also resolve to `false` to say it stopped on purpose and has already told the person why (an ID that is taken, say): the
 * result is `false` with no toast of ours, so the caller skips its success path the same way.
 */
export async function withLoading(task: () => unknown, failure: string, options: WithLoadingOptions = {}): Promise<boolean> {
  Loading.show(options.message === undefined ? undefined : { message: options.message });
  try {
    return (await task()) !== false;
  } catch (e) {
    if (options.explain) {
      const { message, report } = options.explain(e, failure);
      notifyError(message, e, { report });
    } else {
      notifyError(failure, e);
    }
    return false;
  } finally {
    Loading.hide();
  }
}
