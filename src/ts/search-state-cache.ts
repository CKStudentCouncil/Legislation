/**
 * The SSR server's memory of the search behind the list of laws on `/` and `/legislation`.
 *
 * That list is the same for every visitor (the server always renders the empty query), yet it cost one Algolia search per render, and
 * the crawlers that fetch `/` every few minutes were most of the site's searches. So the result is kept in this process and handed back
 * for as long as the list has not changed.
 *
 * "Has not changed" is read from a stamp that the ID-cache trigger (functions/src/idcache.ts) moves whenever a law appears, disappears or is
 * renamed or recategorised (listingChanged in shared-utils). Cloud Run runs many instances and a Cloud Function cannot reach into one,
 * so the stamp is a Firestore document each instance looks at; it is read as a signed-out visitor, like the MCP server reads, so
 * firestore.rules decide what it can see and this needs no credentials.
 *
 * Whatever goes wrong, the answer is to search, never to serve something doubtful:
 *   - no readable stamp: search, keep nothing (the page works exactly as it did before this cache existed);
 *   - the stamp moved since the result was kept: search again;
 *   - the result is older than MAX_AGE_MS: search again;
 *   - the result was fetched too soon after the stamp moved (SETTLE_MS): search again;
 *   - the search failed, or came back without a single law (no widget searched, or an empty index): keep nothing.
 *
 * SSR-safe and server-only in practice: pure fetch and Maps, no browser, Quasar or Firebase imports. Module state lives as long as the
 * server process and is shared by every request it handles, so everything held here is a plain value and each caller gets its own copy.
 */
import { LEGISLATION_LISTING_STAMP } from './shared-utils.ts';

// This project, as src/boot/vuefire.ts has it.
const STAMP_URL = `https://firestore.googleapis.com/v1/projects/cksc-legislation/databases/(default)/documents/${LEGISLATION_LISTING_STAMP.path}`;

// The longest a result is kept whatever the stamp says: the net under every way the stamp can be wrong or late (a change this does not
// model, an index rebuilt by hand, the trigger not deployed yet).
const MAX_AGE_MS = 60 * 60_000;

// The Algolia index is fed by the firestore-algolia-search extension through a task queue, so it learns of a change some time after
// Firestore does. A search made sooner than this after the stamp moved may predate the change, so it is not trusted for the next one.
const SETTLE_MS = 2 * 60_000;

// How long one read of the stamp answers for: a burst of renders makes one read, and a change reaches this instance within this long.
// Half a minute is invisible next to the ten minutes the CDN holds the page (render.ts), and a busy instance reads the stamp a sixth as often.
const STAMP_CHECK_MS = 30_000;
// A render must not wait on Firestore for long: past this the stamp is unknown and the render searches.
const STAMP_TIMEOUT_MS = 1_500;

const MAX_KEPT = 20;

interface Kept {
  json: string; // kept as text so every request parses its own copy and none can change what the next one gets
  stamp: number;
  storedAt: number;
}

const kept = new Map<string, Kept>();
// Searches in progress, so renders that arrive while one runs share it instead of each making their own.
const searching = new Map<string, Promise<{ state: unknown; json: string }>>();

/** When the list of laws last changed (ms), 0 if it never has, null if that cannot be told. */
async function readStamp(): Promise<number | null> {
  const res = await fetch(STAMP_URL, { signal: AbortSignal.timeout(STAMP_TIMEOUT_MS) });
  // No document: no law has changed since the trigger that writes it went live. A trigger that has not gone live is covered by MAX_AGE_MS.
  if (res.status === 404) return 0;
  if (!res.ok) return null;
  const body = (await res.json()) as { fields?: Record<string, { timestampValue?: string }> };
  const at = body.fields?.[LEGISLATION_LISTING_STAMP.field]?.timestampValue;
  const ms = at ? Date.parse(at) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

let lastCheck: { at: number; stamp: Promise<number | null> } | undefined;

function currentStamp(): Promise<number | null> {
  if (lastCheck && Date.now() - lastCheck.at < STAMP_CHECK_MS) return lastCheck.stamp;
  const stamp = readStamp().catch(() => null);
  lastCheck = { at: Date.now(), stamp };
  return stamp;
}

/** Whether a search state (InstantSearch's initial results, `{ [indexId]: { results: [{ hits }] } }`) has a law in it. */
function hasLaws(state: unknown): boolean {
  const indexes = Object.values((state ?? {}) as Record<string, { results?: { hits?: unknown[] }[] }>);
  return indexes.some((index) => index.results?.some((result) => result.hits?.length));
}

function isCurrent(entry: Kept, stamp: number, now: number): boolean {
  return entry.stamp === stamp && entry.storedAt - stamp >= SETTLE_MS && now - entry.storedAt < MAX_AGE_MS;
}

/**
 * The search state for `key` (the search parameters), from `search` only when the kept one cannot be trusted.
 *
 * `searched` is true when this call ran `search`. A caller that did not (the state came from memory, or from a search another render
 * was already running) has not had the side effects of searching, so it must do them itself; for findResultsState() that is hydrate().
 */
export async function rememberSearchState<T>(key: string, search: () => Promise<T>): Promise<{ state: T; searched: boolean }> {
  const stamp = await currentStamp();
  if (stamp === null) return { state: await search(), searched: true };

  const entry = kept.get(key);
  if (entry && isCurrent(entry, stamp, Date.now())) return { state: JSON.parse(entry.json) as T, searched: false };

  // Keyed by the stamp too: a search that began before the list changed must not be shared with one that began after.
  const flightKey = `${stamp}\n${key}`;
  const running = searching.get(flightKey);
  if (running) return { state: JSON.parse((await running).json) as T, searched: false };

  const flight = search().then((state) => {
    const json = JSON.stringify(state);
    if (hasLaws(state)) {
      // Recorded under the stamp read before the search began: if the list changed meanwhile, the next render sees a newer stamp.
      if (kept.size >= MAX_KEPT && !kept.has(key)) kept.delete(kept.keys().next().value!);
      kept.set(key, { json, stamp, storedAt: Date.now() });
    }
    return { state, json };
  });
  searching.set(flightKey, flight);
  try {
    return { state: (await flight).state, searched: true };
  } finally {
    searching.delete(flightKey);
  }
}
