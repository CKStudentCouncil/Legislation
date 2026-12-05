import { beforeEach, describe, expect, it, vi } from 'vitest';

// src-ssr/sentry.ts imports @sentry/node, which only exists after src-ssr's own `yarn install`. The middleware only needs `captureRenderError`.
const { captureRenderError } = vi.hoisted(() => ({ captureRenderError: vi.fn() }));
vi.mock('../../src-ssr/sentry.ts', () => ({ captureRenderError }));

const { default: middleware } = await import('../../src-ssr/middlewares/render.ts');

beforeEach(() => {
  captureRenderError.mockClear();
});

interface FakeRes {
  statusCode: number;
  headers: Record<string, string>;
  setHeader: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  redirect: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
}

function fakeRes(): FakeRes {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    setHeader: vi.fn((name: string, value: string) => void (res.headers[name] = value)),
    set: vi.fn((headers: Record<string, string>) => {
      Object.assign(res.headers, headers);
      return res;
    }),
    redirect: vi.fn(),
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    send: vi.fn(),
  };
  return res;
}

/** Install the middleware on a fake Express app and return the handler it registered. */
function install(render: (ctx: { req: unknown; res: unknown }) => Promise<string>, serve: unknown = {}) {
  const handlers: Array<(req: unknown, res: unknown) => Promise<void>> = [];
  const app = { get: vi.fn((_path: string, handler: (req: unknown, res: unknown) => Promise<void>) => void handlers.push(handler)) };
  const resolve = { urlPath: vi.fn((path: string) => path) };
  (middleware as unknown as (ctx: unknown) => void)({ app, resolve, render, serve });
  expect(handlers).toHaveLength(1);
  return {
    app,
    resolve,
    handle: (path: string, originalUrl = path) => {
      const res = fakeRes();
      return handlers[0]!({ path, originalUrl }, res).then(() => res);
    },
  };
}

describe('render middleware', () => {
  it('is the last catch-all, registered for every path', () => {
    const { app, resolve } = install(async () => '');
    expect(resolve.urlPath).toHaveBeenCalledWith('{*path}');
    expect(app.get).toHaveBeenCalledWith('{*path}', expect.any(Function));
  });

  describe('canonical redirects', () => {
    it('redirects before rendering anything', async () => {
      const render = vi.fn(async () => '<html>');
      const res = await install(render).handle('/', '/?utm_source=x');
      expect(render).not.toHaveBeenCalled();
      expect(res.redirect).toHaveBeenCalledWith(301, '/');
      expect(res.headers['Cache-Control']).toBe('public, max-age=0, s-maxage=86400');
      expect(res.send).not.toHaveBeenCalled();
    });

    it('sends /legislation/ to /legislation', async () => {
      const res = await install(async () => '').handle('/legislation/', '/legislation/?x=1');
      expect(res.redirect).toHaveBeenCalledWith(301, '/legislation');
    });
  });

  describe('a successful render', () => {
    it('sends the HTML with the client-hint headers and a CDN lifetime for the page', async () => {
      const res = await install(async () => '<html>ok</html>').handle('/legislation/CH003');
      expect(res.send).toHaveBeenCalledWith('<html>ok</html>');
      expect(res.headers).toMatchObject({
        'Content-Type': 'text/html',
        'Accept-CH': 'Sec-CH-Prefers-Color-Scheme',
        Vary: 'Sec-CH-Prefers-Color-Scheme',
        'Critical-CH': 'Sec-CH-Prefers-Color-Scheme',
        'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
      });
    });

    it('keeps a list for ten minutes', async () => {
      const res = await install(async () => '<html>').handle('/');
      expect(res.headers['Cache-Control']).toBe('public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
    });

    it('hands the render the request and the response', async () => {
      const render = vi.fn(async () => '<html>');
      await install(render).handle('/');
      expect(render).toHaveBeenCalledWith({ req: expect.objectContaining({ path: '/' }), res: expect.any(Object) });
    });

    it('never caches a page the render marked as not found', async () => {
      // The page sets statusCode 404 on the response in onServerPrefetch, which is what the middleware looks at.
      const res = await install(async ({ res }) => {
        (res as FakeRes).statusCode = 404;
        return '<html>404</html>';
      }).handle('/document/nope');
      expect(res.send).toHaveBeenCalledWith('<html>404</html>');
      expect(res.headers).not.toHaveProperty('Cache-Control');
    });
  });

  describe('a failed render', () => {
    it('follows a redirect that the render asked for', async () => {
      const res = await install(async () => {
        throw { redirectUrl: '/elsewhere', redirectHttpStatusCode: 302 };
      }).handle('/old');
      expect(res.redirect).toHaveBeenCalledWith(302, '/elsewhere');
      expect(captureRenderError).not.toHaveBeenCalled();
    });

    it('answers 404 when no route matches, without reporting it', async () => {
      const res = await install(async () => {
        throw { routeNotFound: true };
      }).handle('/nope');
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.send).toHaveBeenCalledWith('404 | Page Not Found');
      expect(captureRenderError).not.toHaveBeenCalled();
    });

    it('reports a genuine failure and answers a bare 500 in production', async () => {
      const boom = new Error('firestore down');
      const handled = install(async () => {
        throw boom;
      });
      const res = await handled.handle('/legislation/CH003');
      expect(captureRenderError).toHaveBeenCalledWith(boom, expect.objectContaining({ path: '/legislation/CH003' }));
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.send).toHaveBeenCalledWith('500 | Internal Server Error');
      expect(res.headers).not.toHaveProperty('Cache-Control');
    });

    it('shows the developer error page in dev, and not the bare 500', async () => {
      vi.stubEnv('QUASAR_DEV', 'true');
      const devError = vi.fn(() => ({ errorHeaders: { 'X-Dev': '1' }, errorHtml: '<pre>stack</pre>' }));
      const boom = new Error('dev boom');
      const res = await install(
        async () => {
          throw boom;
        },
        { devError },
      ).handle('/');
      expect(devError).toHaveBeenCalledWith({ err: boom, req: expect.objectContaining({ path: '/' }) });
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.send).toHaveBeenCalledWith('<pre>stack</pre>');
    });

    it('always logs the stack of a genuine failure, in production and in dev, and not for control flow', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const boom = new Error('loud');
      const fail = async () => {
        throw boom;
      };
      await install(fail).handle('/');
      expect(log).toHaveBeenCalledWith(boom.stack);

      log.mockClear();
      vi.stubEnv('QUASAR_DEV', 'true');
      await install(fail, { devError: () => ({ errorHeaders: {}, errorHtml: '' }) }).handle('/');
      expect(log).toHaveBeenCalledWith(boom.stack);

      log.mockClear();
      await install(async () => {
        throw { routeNotFound: true };
      }).handle('/nope');
      expect(log).not.toHaveBeenCalled();
    });

    it('logs a thrown non-Error as it is, and an empty throw as Unknown error', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await install(async () => {
        throw 'plain string';
      }).handle('/');
      expect(log).toHaveBeenCalledWith('plain string');

      await install(async () => {
        throw undefined;
      }).handle('/');
      expect(log).toHaveBeenCalledWith('Unknown error');
    });
  });
});
