// The pure decisions of the SSR render middleware (middlewares/render.ts): which URLs are redirected to their canonical form, how long the CDN may
// keep a rendered page, and how a failed render is recognised. Kept apart from the middleware, which needs Quasar's runtime (`#q-app`), so that they
// can be tested on their own. No imports at runtime.
import type { SsrRenderRedirectError, SsrRenderRouteNotFoundError } from '#q-app';

// Since @quasar/app-vite v3, render() rejects with plain shapes rather than a
// single RenderError, so narrow on the discriminating properties.
export function isRedirectError(err: unknown): err is SsrRenderRedirectError {
  return typeof err === 'object' && err !== null && 'redirectUrl' in err && 'redirectHttpStatusCode' in err;
}

export function isRouteNotFoundError(err: unknown): err is SsrRenderRouteNotFoundError {
  return typeof err === 'object' && err !== null && 'routeNotFound' in err;
}

/**
 * SSR paths that render byte-identical output no matter what query string they are handed.
 * `/` and `/legislation` are both LegislationPage, which reads nothing from route.query —
 * its search box is client-only and InstantSearch has no `routing` here. Nor does the gazette's
 * archive, `/gazette`. (`/document` is deliberately absent: its filter UI genuinely syncs into
 * the query string.)
 *
 * Firebase Hosting keys its CDN on the full URL, query string included, so every distinct
 * `?…` a crawler invents or a referrer appends is a guaranteed cache miss on the two most
 * requested URLs of the site — a fresh Cloud Run render, and a full page down the wire, for
 * a response we already had cached. Collapsing them to the canonical path (which is what
 * the page's own <link rel="canonical"> already claims) turns an unbounded family of cache
 * entries back into one.
 */
const CANONICAL_QUERYLESS_PATHS = new Set(['/', '/legislation', '/legislation/', '/gazette', '/gazette/']);

/** The Cache-Control of the 301 that sends a junk query string back to the canonical path. The redirect is itself cached at the edge. */
export const REDIRECT_CACHE_CONTROL = 'public, max-age=0, s-maxage=86400';

/**
 * Where a request for `path` (with `originalUrl`, query string included) is redirected to, or null when it is served as it is.
 * Only the paths above are redirected, and only when a query string is present.
 */
export function canonicalRedirectTarget(path: string, originalUrl: string): string | null {
  if (!CANONICAL_QUERYLESS_PATHS.has(path) || !originalUrl.includes('?')) return null;
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/**
 * How long the CDN may serve a rendered page before it asks for a fresh one (s-maxage, seconds).
 *
 * Nothing purges the CDN: a change reaches a page only when its cached copy expires, and each expiry costs a render and the Firestore
 * reads behind it. A page for ONE law or ONE document (`/legislation/:id`, `/document/:id`) is what crawlers walk in full (1,300 URLs) and
 * what changes least, so it keeps its copy longer. Lists and everything else stay at ten minutes: they change whenever anything is
 * published.
 *
 * The cost of the longer time is the time it takes a correction, or the withdrawal of a document, to reach the server-rendered copy of
 * its page. Withdrawing a document is the case to keep in mind: the copy can be served for this long, plus what stale-while-revalidate
 * adds, after it was unpublished. (A page the server finds nothing for is a 404, which is never cached.)
 */
const SINGLE_PAGE_PATH = /^\/(legislation|document)\/[^/]+$/;
export const SINGLE_PAGE_TTL_S = 3600;
export const DEFAULT_TTL_S = 600;

export function edgeTtl(path: string): number {
  // /document/judicial is the judicial index, a list, though it looks like a single segment.
  return SINGLE_PAGE_PATH.test(path) && path !== '/document/judicial' ? SINGLE_PAGE_TTL_S : DEFAULT_TTL_S;
}

/** The Cache-Control of a successfully rendered page. */
export function pageCacheControl(path: string): string {
  return `public, max-age=0, s-maxage=${edgeTtl(path)}, stale-while-revalidate=86400`;
}
