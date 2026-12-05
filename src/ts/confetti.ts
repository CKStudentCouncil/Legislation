// The confetti on a published document or an approved amendment. js-confetti adds a canvas to the page as soon as it is constructed, so the two
// pages that used to build one at setup left a canvas behind on every visit, whether or not anything was ever published. It is now fetched and
// built on the first celebration, and the one instance is reused. Client-only: it touches `document`.
import type JSConfetti from 'js-confetti';

let confetti: Promise<JSConfetti> | undefined;

export async function celebrate(): Promise<void> {
  confetti ??= import('js-confetti').then(({ default: Confetti }) => new Confetti());
  try {
    await (await confetti).addConfetti();
  } catch {
    // Decorative: a chunk that would not load, or a canvas that could not be drawn, must not turn a successful publish into an error.
    confetti = undefined;
  }
}
