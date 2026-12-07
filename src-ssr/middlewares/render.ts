import { defineSsrMiddleware } from '#q-app';
import { captureRenderError } from '../sentry.ts';
import { canonicalRedirectTarget, isRedirectError, isRouteNotFoundError, pageCacheControl, REDIRECT_CACHE_CONTROL } from '../cache-policy.ts';

// The decisions this middleware makes (which URLs are redirected to their canonical form, how long the CDN keeps a page, how a failed render is
// recognised) live in ../cache-policy.ts, where they can be tested without Quasar's runtime.

// This middleware should execute as last one
// since it captures everything and tries to
// render the page with Vue

export default defineSsrMiddleware(({ app, resolve, render, serve }) => {
  // we capture any other Express route and hand it
  // over to Vue and Vue Router to render our page
  // ('{*path}' is the Express 5 spelling of the old '*' catch-all)
  app.get(resolve.urlPath('{*path}'), async (req, res) => {
    // Before anything expensive: send junk query strings back to the canonical path. The
    // redirect is itself cached at the edge, so a crawler grinding through a parameter
    // space stops reaching Cloud Run at all after the first hit of each URL.
    const canonical = canonicalRedirectTarget(req.path, req.originalUrl);
    if (canonical !== null) {
      res.setHeader('Cache-Control', REDIRECT_CACHE_CONTROL);
      res.redirect(301, canonical);
      return;
    }

    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Accept-CH', 'Sec-CH-Prefers-Color-Scheme');
    res.setHeader('Vary', 'Sec-CH-Prefers-Color-Scheme');
    res.setHeader('Critical-CH', 'Sec-CH-Prefers-Color-Scheme');

    try {
      const html = await render(/* the ssrContext: */ { req, res });

      // Cache successfully-rendered pages at the Firebase Hosting CDN (honors
      // s-maxage) so crawlers and repeat visitors don't trigger a cold Cloud Run
      // render + Firestore read every time. Nothing purges it: a change shows when
      // the copy expires (see edgeTtl in ../cache-policy.ts for how long that is).
      // Not-found pages (statusCode 404, set in onServerPrefetch) are left uncached.
      if (res.statusCode === 200) {
        res.setHeader('Cache-Control', pageCacheControl(req.path));
      }
      // now let's send the rendered html to the client
      res.send(html);
    } catch (err) {
      // oops, we had an error while rendering the page

      // we were told to redirect to another URL
      if (isRedirectError(err)) {
        res.redirect(err.redirectHttpStatusCode, err.redirectUrl);
        return;
      }

      // hmm, Vue Router could not find the requested route

      // Should reach here only if no "catch-all" route
      // is defined in /src/routes
      if (isRouteNotFoundError(err)) {
        res.status(404).send('404 | Page Not Found');
        return;
      }

      // Everything still here is a genuine render failure — the two rejections handled
      // above are normal control flow. This has to be an explicit capture: the catch
      // never calls next(err), so an Express error handler would never see it.
      captureRenderError(err, req);
      // And always in the log, whatever the build: with no Sentry DSN (or while Sentry is unreachable) Cloud Logging is the only place the stack
      // would otherwise be, and a failed render left nothing there at all unless the build had QUASAR_DEBUG on.
      console.error(err instanceof Error ? err.stack : (err ?? 'Unknown error'));

      // well, we treat any other code as error;
      // if we're in dev mode, then we can use Quasar CLI
      // to display a nice error page that contains the stack
      // and other useful information

      // serve.devError is available on dev only
      if (import.meta.env.QUASAR_DEV) {
        const { errorHeaders, errorHtml } = serve.devError({ err, req });
        res.set(errorHeaders).status(500).send(errorHtml);
        return;
      }

      // we're in production, so we should have another method
      // to display something to the client when we encounter an error
      // (for security reasons, it's not ok to display the same wealth
      // of information as we do in development)

      // Render Error Page on production or
      // create a route (/src/routes) for an error page and redirect to it
      res.status(500).send('500 | Internal Server Error');
    }
  });
});
