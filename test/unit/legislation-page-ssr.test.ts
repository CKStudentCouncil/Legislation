import type * as AlgoliaLite from 'algoliasearch/lite';
import { createPinia } from 'pinia';
import {
  ClosePopup,
  Meta,
  QBtn,
  QIcon,
  QInput,
  QItem,
  QItemSection,
  QLayout,
  QList,
  QMenu,
  QNoSsr,
  QPage,
  QPageContainer,
  QSkeleton,
  Quasar,
} from 'quasar';
import { createSSRApp, h, type Plugin } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { renderToString } from 'vue/server-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The server render of the list of laws, end to end: the real page, the real vue-instantsearch and the real Algolia client, with only the
// client's HTTP requests and the read of the listing stamp faked. A break anywhere between them leaves a page that answers 200 with no
// laws on it, which nothing else notices: the browser searches for itself and looks right.

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('algoliasearch/lite', async (importOriginal) => {
  const real = await importOriginal<typeof AlgoliaLite>();
  return { liteClient: (appId: string, apiKey: string) => real.liteClient(appId, apiKey, { requester: { send } }) };
});
// Client-only helpers the page imports for its buttons; loading them would bring up Firebase and Sentry.
vi.mock('src/ts/utils.ts', () => ({ copyLawLink: vi.fn(), notifyError: vi.fn() }));

const LAWS = [
  { objectID: 'CO001', name: '建國中學班聯會憲章', category: 'Constitution' },
  { objectID: 'SC001', name: '班代大會組織法', category: 'StudentCouncil' },
];

/** Algolia's answer to a search that found `laws`. */
function found(laws: typeof LAWS) {
  const hits = laws.map((law) => ({ ...law, _highlightResult: { name: { value: law.name, matchLevel: 'none', matchedWords: [] } } }));
  const result = { index: 'legislation', hits, nbHits: hits.length, page: 0, nbPages: 1, hitsPerPage: 20, processingTimeMS: 1, query: '' };
  return { status: 200, isTimedOut: false, content: JSON.stringify({ results: [{ ...result, params: '', exhaustiveNbHits: true }] }) };
}

const refused = { status: 403, isTimedOut: false, content: JSON.stringify({ message: 'refused', status: 403 }) };

/** A server process: the page and, with it, a search-state cache that remembers nothing yet. */
async function startServer() {
  vi.resetModules();
  const { default: LegislationPage } = await import('pages/legislation/LegislationPage.vue');
  const { useAlgoliaStore } = await import('stores/algolia.ts');

  return async function render(path: string) {
    const blank = { render: () => null };
    const router = createRouter({
      history: createMemoryHistory(),
      routes: ['/', '/legislation', '/legislation/:id', '/legislation/:id/amendment'].map((route) => ({ path: route, component: blank })),
    });
    await router.push(path);

    // <q-page> renders nothing without the layout around it, as in SSRLayout.vue.
    const app = createSSRApp({ render: () => h(QLayout, null, () => h(QPageContainer, null, () => h(LegislationPage))) });
    const pinia = createPinia();
    const ssrContext = { req: { headers: {} }, res: { setHeader: () => {} } };
    app.use(pinia);
    app.use(router);
    // Quasar takes the server's request context as a third argument, which its types leave out.
    app.use(
      Quasar as Plugin<unknown[]>,
      {
        components: { QBtn, QIcon, QInput, QItem, QItemSection, QLayout, QList, QMenu, QNoSsr, QPage, QPageContainer, QSkeleton },
        directives: { ClosePopup },
        plugins: { Meta },
      },
      ssrContext,
    );
    const html = await renderToString(app, ssrContext);
    // The store is what Quasar serializes into window.__INITIAL_STATE__ for the browser to hydrate from.
    return { html, state: useAlgoliaStore(pinia).algoliaState };
  };
}

function expectLaws(html: string) {
  for (const law of LAWS) {
    expect(html).toContain(`href="/legislation/${law.objectID}"`);
    expect(html).toContain(law.name);
  }
}

describe('server render of the law list', () => {
  beforeEach(() => {
    vi.stubEnv('QUASAR_SERVER', 'true');
    // The listing stamp does not exist: no law has changed, so a good result may be kept.
    vi.stubGlobal('fetch', async () => ({ status: 404, ok: false }));
    send.mockReset().mockImplementation(async () => found(LAWS));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each(['/', '/legislation'])('lists the laws on %s and hands the results to the browser', async (path) => {
    const render = await startServer();
    const { html, state } = await render(path);

    expectLaws(html);
    expect(state.legislation.results[0].hits.map((hit: { name: string }) => hit.name)).toEqual(LAWS.map((law) => law.name));
    expect(console.error).not.toHaveBeenCalled();
  });

  it('lists them on the next render too, from memory and without searching again', async () => {
    const render = await startServer();
    await render('/');
    const { html, state } = await render('/legislation');

    expectLaws(html);
    expect(state.legislation.results[0].hits).toHaveLength(LAWS.length);
    expect(send).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('still renders when the search fails, and keeps nothing from it', async () => {
    send.mockResolvedValueOnce(refused);
    const render = await startServer();

    const failed = await render('/');
    expect(failed.html).toContain('class="page-title"');
    expect(failed.html).not.toContain(LAWS[0]!.name);
    expect(failed.state).toEqual({});

    expectLaws((await render('/')).html);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('keeps nothing from a search that found no law', async () => {
    send.mockResolvedValueOnce(found([]));
    const render = await startServer();

    expect((await render('/')).html).not.toContain(LAWS[0]!.name);
    expectLaws((await render('/')).html);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
