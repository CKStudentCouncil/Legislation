/**
 * A connection the page holds open, and how to drop it for a moment.
 *
 * WebKit (Safari, and every browser on iOS) does not print while the page has a request open: `window.print()` returns, and the
 * dialog waits for the last one to close. Firestore's stays open for as long as anything listens, and a minute past the last read,
 * so 列印 did nothing. `usePrint()` (print.ts) drops the connection before it prints.
 *
 * A module of its own, so that what opens the connection can offer it without bringing in the printing, and the printing can ask
 * for it without bringing in the SDK, which the server-rendered pages do without.
 */
export interface HeldConnection {
  drop: () => Promise<void>;
  restore: () => Promise<void>;
}

let held: HeldConnection | undefined;

export function offerHeldConnection(connection: HeldConnection) {
  held = connection;
}

/** `undefined` while nothing that opens one has been loaded. */
export function heldConnection() {
  return held;
}
