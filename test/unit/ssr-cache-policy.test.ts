import { describe, expect, it } from 'vitest';
import {
  canonicalRedirectTarget,
  DEFAULT_TTL_S,
  edgeTtl,
  isRedirectError,
  isRouteNotFoundError,
  pageCacheControl,
  REDIRECT_CACHE_CONTROL,
  SINGLE_PAGE_TTL_S,
} from '../../src-ssr/cache-policy.ts';

describe('canonicalRedirectTarget', () => {
  it('sends a junk query string on / or /legislation back to the canonical path', () => {
    expect(canonicalRedirectTarget('/', '/?utm_source=x')).toBe('/');
    expect(canonicalRedirectTarget('/', '/?')).toBe('/');
    expect(canonicalRedirectTarget('/legislation', '/legislation?fbclid=abc&x=1')).toBe('/legislation');
  });

  it('also folds /legislation/ into /legislation', () => {
    expect(canonicalRedirectTarget('/legislation/', '/legislation/?x=1')).toBe('/legislation');
  });

  it('does the same for the gazette’s archive', () => {
    expect(canonicalRedirectTarget('/gazette', '/gazette?utm_source=mail')).toBe('/gazette');
    expect(canonicalRedirectTarget('/gazette/', '/gazette/?x=1')).toBe('/gazette');
    expect(canonicalRedirectTarget('/gazette/2026-11', '/gazette/2026-11?x=1')).toBeNull();
  });

  it('leaves the same paths alone when there is no query string', () => {
    expect(canonicalRedirectTarget('/', '/')).toBeNull();
    expect(canonicalRedirectTarget('/legislation', '/legislation')).toBeNull();
    // Only the canonical form is served as is; the trailing-slash form is not redirected without a query.
    expect(canonicalRedirectTarget('/legislation/', '/legislation/')).toBeNull();
  });

  it('never redirects a page whose query string means something', () => {
    // The document list syncs its filters into the query string.
    expect(canonicalRedirectTarget('/document', '/document?type=Order')).toBeNull();
    expect(canonicalRedirectTarget('/document/judicial', '/document/judicial?q=1')).toBeNull();
    expect(canonicalRedirectTarget('/legislation/CH003', '/legislation/CH003?c=3')).toBeNull();
    expect(canonicalRedirectTarget('/about', '/about?x=1')).toBeNull();
  });

  it('is cached at the edge for a day', () => {
    expect(REDIRECT_CACHE_CONTROL).toBe('public, max-age=0, s-maxage=86400');
  });
});

describe('edgeTtl', () => {
  it('keeps the page of one law or one document for an hour', () => {
    expect(SINGLE_PAGE_TTL_S).toBe(3600);
    for (const path of [
      '/legislation/CH003',
      '/document/%E5%AF%A9%E8%A3%81%E5%AD%97%E7%AC%AC0801001%E8%99%9F',
      '/document/政字第1號',
      '/legislation/CO001',
    ]) {
      expect(edgeTtl(path), path).toBe(3600);
    }
  });

  it('keeps lists and everything else for ten minutes', () => {
    expect(DEFAULT_TTL_S).toBe(600);
    for (const path of [
      '/',
      '/legislation',
      '/document',
      '/about',
      '/document/judicial/lawsuit',
      '/document/judicial/resolution',
      '/legislation/CH003/extra',
    ]) {
      expect(edgeTtl(path), path).toBe(600);
    }
  });

  it('treats /document/judicial as the list it is, though it looks like one document', () => {
    expect(edgeTtl('/document/judicial')).toBe(600);
  });
});

describe('pageCacheControl', () => {
  it('serves from the CDN for the TTL and revalidates in the background for a day', () => {
    expect(pageCacheControl('/legislation/CH003')).toBe('public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    expect(pageCacheControl('/')).toBe('public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  });
});

describe('render error shapes', () => {
  it('recognises a redirect by its URL and status', () => {
    expect(isRedirectError({ redirectUrl: '/x', redirectHttpStatusCode: 302 })).toBe(true);
    expect(isRedirectError({ redirectUrl: '/x' })).toBe(false);
    expect(isRedirectError(new Error('boom'))).toBe(false);
    expect(isRedirectError(null)).toBe(false);
    expect(isRedirectError('redirectUrl')).toBe(false);
  });

  it('recognises a route that was not found', () => {
    expect(isRouteNotFoundError({ routeNotFound: true })).toBe(true);
    expect(isRouteNotFoundError(new Error('boom'))).toBe(false);
    expect(isRouteNotFoundError(undefined)).toBe(false);
  });
});
