// What the public site reads about which pages exist: the sitemap and the cache behind it (`settings/cache`), the two public stamps the SSR
// server and the MCP server watch, and the IndexNow ping. Plus the triggers that keep them right, and the one trigger that follows every write
// to a document.
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { SitemapStream } from 'sitemap';
import type { SitemapItemLoose } from 'sitemap';
import * as https from 'https';
import { pipeline as streamPipeline } from 'stream';
import type { Writable } from 'stream';
import { createGzip } from 'zlib';
import * as logger from 'firebase-functions/logger';
import { isPublicDocument } from './access';
import { checkRole } from './auth';
import { db } from './firebase';
import { meaningfulChange, recordHistory } from './history';
import { onlyJudicialShareChanged } from './judicial-share';
import { onlyLawsuitRootChanged, threadDocument } from './lawsuits';
import { globalFunctionOptions } from './options';
// Trigger wrappers, not the raw firebase-functions ones: same signatures, plus Sentry reporting of anything a handler throws. See ./sentry.
import { onCall, onDocumentWritten, onRequest, report } from './sentry';
import type { WriteEvent } from './write-event';
import { LEGISLATION_LISTING_STAMP, PUBLIC_CONTENT_STAMP, listingChanged } from '../../src/ts/shared-utils';

// IndexNow: instantly notify Bing/Yandex (which feed ChatGPT & Perplexity) of changed
// URLs. The key is verified via the matching public/<key>.txt file served at the domain root.
const INDEXNOW_KEY = '1e97df272cbfcb532673b3550ccd6a16';
const INDEXNOW_HOST = 'law.cksc.tw';

export const buildIdCache = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, 'Chairman');
  const documents = await db.collection('documents').get();
  const legislation = await db.collection('legislation').get();
  const docCache = {} as { [id: string]: number };
  const lawCache = {} as { [id: string]: number };
  for (const doc of documents.docs) {
    const data = doc.data();
    // Same filter as the ID-cache trigger: settings/cache feeds the public sitemap, so only published, Public documents may be listed.
    if (!isPublicDocument(data)) continue;
    docCache[doc.id] = data.publishedAt?.toMillis() ?? data.createdAt.toMillis();
  }
  for (const law of legislation.docs) {
    const data = law.data();
    lawCache[law.id] = data.createdAt.toMillis();
  }
  await db.doc('settings/cache').set({
    documents: docCache,
    legislation: lawCache,
  });
  return { success: true };
});

export const sitemap = onRequest(globalFunctionOptions, async (request, response) => {
  response.header('Content-Type', 'application/xml');
  response.header('Content-Encoding', 'gzip');
  // Without an explicit Cache-Control, Firebase Hosting stamps `private` on a Cloud
  // Function response and its CDN never stores it — so every crawler fetch of a 1300-URL
  // sitemap was a cold invocation plus a `settings/cache` read. The document this is built
  // from only changes when the ID-cache trigger fires on a publish, so an hour at the edge (with a
  // day of stale-while-revalidate behind it) costs nothing in freshness.
  response.header('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');

  try {
    const cache = await db.doc('settings/cache').get();

    const entries: SitemapItemLoose[] = [
      { url: '/', priority: 1.0 },
      { url: '/legislation/', priority: 0.9 },
      { url: '/document/', priority: 0.8 },
      { url: '/document/judicial', priority: 0.7 },
      { url: '/document/judicial/lawsuit', priority: 0.7 },
      { url: '/document/judicial/resolution', priority: 0.7 },
      { url: '/about', priority: 0.5 },
    ];
    if (cache.data()) {
      for (const doc of Object.entries(cache.data()!.legislation ?? {})) {
        entries.push({ url: `/legislation/${doc[0]}`, lastmod: new Date(doc[1] as number).toISOString(), priority: 0.6 });
      }
      for (const doc of Object.entries(cache.data()!.documents ?? {})) {
        entries.push({ url: `/document/${doc[0]}`, lastmod: new Date(doc[1] as number).toISOString(), priority: 0.5 });
      }
    }
    await writeSitemap(response, entries);
  } catch (e) {
    console.error(e);
    // Once the first bytes have gone out the status is already sent, and the response was torn down with the stream that failed.
    if (!response.headersSent) response.status(500).end();
  }
});

/**
 * Sends `entries` to `output` as a gzipped sitemap. Settles once the last byte is out, or rejects if any of the three streams (the sitemap,
 * gzip, the output) fails — `stream.pipeline` tears the rest down, where an 'error' listener that threw was an uncaught exception, which takes
 * the whole instance down rather than failing one request.
 */
export function writeSitemap(output: Writable, entries: SitemapItemLoose[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const sitemapStream = new SitemapStream({ hostname: 'https://law.cksc.tw/' });
    streamPipeline(sitemapStream, createGzip(), output, (e) => (e ? reject(e) : resolve()));
    for (const entry of entries) sitemapStream.write(entry);
    sitemapStream.end();
  });
}

// Notify IndexNow of a newly-published/updated public URL. Failures are swallowed so a
// flaky ping never blocks the cache write that triggered it.
function pingIndexNow(path: string): Promise<void> {
  return new Promise((resolve) => {
    const body = JSON.stringify({
      host: INDEXNOW_HOST,
      key: INDEXNOW_KEY,
      keyLocation: `https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`,
      urlList: [encodeURI(`https://${INDEXNOW_HOST}${path}`)],
    });
    const req = https.request(
      'https://api.indexnow.org/indexnow',
      { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
          logger.warn(`IndexNow ping failed (${res.statusCode}) for ${path}`);
        }
        res.resume(); // drain the response so the socket can be freed
        resolve();
      },
    );
    req.on('error', (e) => {
      logger.warn(`IndexNow ping error for ${path}: ${e.message}`);
      resolve();
    });
    req.write(body);
    req.end();
  });
}

// Keeps settings/cache (the sitemap), the two public stamps and IndexNow in step with a write to a document or a law. One trigger per collection,
// not one on '{type}/{docId}': that wildcard also matched settings/cache, which this writes, so every run started a second one that did nothing
// but throw 'not found', and every edit of settings/mailingList and amendmentRequests/* started one too.
export async function refreshIdCache(type: 'documents' | 'legislation', event: WriteEvent) {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (type === 'documents') {
    // threadLawsuit re-filing a thread is not a change to the page, so its lastmod and IndexNow stay as they were.
    if (onlyLawsuitRootChanged(before, after)) return;
    // Likewise backfillJudicialShare stamping the Judicial Committee into editorRoles.
    if (onlyJudicialShareChanged(before, after)) return;
    // A document that was not listed and is not now (every save of a draft or a confidential document) has nothing to add to the cache or
    // take out of it. This used to delete a field that was never there, on every save.
    if (!isPublicDocument(before) && !isPublicDocument(after)) return;
    // Still public and changed only in what recordDocumentHistory ignores (read, lastEdited…): the page is the same, so its lastmod stays and
    // IndexNow is not told of an edit that was not one.
    if (isPublicDocument(before) && isPublicDocument(after) && !meaningfulChange(before, after)) return;
  }
  // The ID is read off the document the event carries, not out of `event.params`: the path parameters of a Firestore trigger arrive in a
  // form that depends on the runtime (percent-encoded, or UTF-8 bytes read as Latin-1), and every document ID here is Chinese. The snapshot's
  // reference is the Firestore name itself. The params only stand in when the event carries no document at all.
  const docId = event.data?.after.ref.id ?? event.data?.before.ref.id ?? event.params.docId;
  // Removed from the cache: a deletion, or (documents only) a document that is no longer public.
  const del = type === 'documents' ? !isPublicDocument(after) : !event.data?.after.exists;
  const writes: Promise<unknown>[] = [db.doc('settings/cache').update(new FieldPath(type, docId), del ? FieldValue.delete() : new Date().valueOf())];
  // The SSR server keeps the search result behind the list on `/` and `/legislation` until this stamp moves, so a law appearing,
  // disappearing or being renamed or recategorised must move it. Editing a law's articles does not change that list, so it does not.
  if (type === 'legislation' && listingChanged(before, after)) {
    writes.push(db.doc(LEGISLATION_LISTING_STAMP.path).set({ [LEGISLATION_LISTING_STAMP.field]: FieldValue.serverTimestamp() }));
  }
  // The MCP server's snapshot of every law and public 公文 lasts until this moves. Everything that gets this far is a change to one of them:
  // any write to a law, and (documents) one that was or is public and changed in more than the bookkeeping fields.
  writes.push(db.doc(PUBLIC_CONTENT_STAMP.path).set({ [PUBLIC_CONTENT_STAMP.field]: FieldValue.serverTimestamp() }));
  // Independent writes: let all of them finish whichever fails, so a failing sitemap cache never leaves a stamp unmoved or the other way round,
  // then raise the first failure for the wrapper to report.
  const failed = (await Promise.allSettled(writes)).find((write): write is PromiseRejectedResult => write.status === 'rejected');
  if (failed) throw failed.reason;
  // Tell IndexNow about newly public/updated URLs (skip deletions / freshly-hidden docs).
  if (!del) {
    await pingIndexNow(type === 'documents' ? `/document/${docId}` : `/legislation/${docId}`);
  }
}

// Everything that follows a write to a document, in ONE function. These were three (the history, the ID cache, the lawsuit threading), each woken
// by every write and each paying its own invocation, so a save cost three and a threading write that fired them again cost three more. The jobs
// are independent: each runs to the end whichever of the others fails, and the first failure is raised for the wrapper to report (the others
// are reported here, since the wrapper only ever sees one).
//
// The name is the history trigger's, kept so that trigger is updated in place rather than deleted and created again: nothing a document is
// edited into while a function is being replaced would be archived.
export const recordDocumentHistory = onDocumentWritten({ ...globalFunctionOptions, document: 'documents/{docId}' }, async (event) => {
  const results = await Promise.allSettled([recordHistory(event), refreshIdCache('documents', event), threadDocument(event)]);
  const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  for (const { reason } of failures.slice(1)) {
    await report(reason, 'firestore', (scope) => scope.setContext('event', { id: event.id, params: event.params, document: event.document }));
  }
  if (failures.length > 0) throw failures[0].reason;
});

export const updateLegislationIdCache = onDocumentWritten({ ...globalFunctionOptions, document: 'legislation/{docId}' }, (event) =>
  refreshIdCache('legislation', event),
);
