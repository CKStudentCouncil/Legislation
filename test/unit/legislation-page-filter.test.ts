// @vitest-environment jsdom
import { mount, type VueWrapper } from '@vue/test-utils';
import type * as AlgoliaLite from 'algoliasearch/lite';
import { createPinia } from 'pinia';
import {
  ClosePopup,
  Meta,
  QBtn,
  QBtnToggle,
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
import { h, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LegislationPage from 'pages/legislation/LegislationPage.vue';

// The law list's filter in the browser when a search fails: the real page, the real vue-instantsearch and the real Algolia client, with only
// the client's HTTP requests faked. InstantSearch takes a failed search back to the last one answered, which only a real one shows.

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('algoliasearch/lite', async (importOriginal) => {
  const real = await importOriginal<typeof AlgoliaLite>();
  return { liteClient: (appId: string, apiKey: string) => real.liteClient(appId, apiKey, { requester: { send } }) };
});
// Outside a browser build 'quasar' is its SSR build, which cannot be mounted.
vi.mock('quasar', () => vi.importActual('quasar/dist/quasar.client.js'));
// Client-only helpers the page imports for its buttons and toasts; loading them would bring up Firebase and Sentry.
vi.mock('src/ts/utils.ts', () => ({ copyLawLink: vi.fn(), notifyError: vi.fn() }));
vi.mock('src/ts/analytics.ts', () => ({ trackChoice: vi.fn() }));

const LAWS = [
  { objectID: 'CO001', name: '建國中學班聯會憲章', category: 'Constitution' },
  { objectID: 'SCO001', name: '班代大會議事規則', category: 'StudentCouncilOrder' },
];

/** Algolia's answer: the laws in the categories asked for, or all of them. */
function answer(request: { data?: string }) {
  const { requests } = JSON.parse(request.data!) as { requests: { facetFilters?: string[][] }[] };
  const results = requests.map(({ facetFilters }) => {
    const categories = (facetFilters ?? []).flat().map((filter) => filter.replace('category:', ''));
    const laws = LAWS.filter((law) => !categories.length || categories.includes(law.category));
    const hits = laws.map((law) => ({ ...law, _highlightResult: { name: { value: law.name, matchLevel: 'none', matchedWords: [] } } }));
    const facets = { category: Object.fromEntries(LAWS.map((law) => [law.category, 1])) };
    return {
      index: 'legislation',
      hits,
      facets,
      nbHits: hits.length,
      page: 0,
      nbPages: 1,
      hitsPerPage: 20,
      processingTimeMS: 1,
      query: '',
      params: '',
    };
  });
  return { status: 200, isTimedOut: false, content: JSON.stringify({ results }) };
}
const unreachable = { status: 0, isTimedOut: false, content: 'Network request failed' };

describe('the law list filter when a search fails', () => {
  let page: VueWrapper;
  // Whether the reader is still on the page: it is taken out of the layout as a navigation does, and the app around it stays.
  const open = ref(true);

  const listed = () => page.findAll('.law-row__title').map((title) => title.text());
  const level = (label: string) => page.findAll('.law-filter__levels .q-btn').find((button) => button.text() === label)!;
  const chosen = () =>
    page
      .findAll('.law-filter__levels .q-btn')
      .filter((button) => button.attributes('aria-pressed') === 'true')
      .map((button) => button.text());

  beforeEach(async () => {
    open.value = true;
    // jsdom has none, and Quasar's layout watches its size with one.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    send.mockReset().mockImplementation(async (request) => answer(request));
    const router = createRouter({
      history: createMemoryHistory(),
      routes: ['/legislation', '/legislation/:id', '/legislation/:id/amendment'].map((path) => ({ path, component: { render: () => null } })),
    });
    await router.push('/legislation');
    page = mount(
      { render: () => h(QLayout, null, () => h(QPageContainer, null, () => (open.value ? h(LegislationPage) : null))) },
      {
        global: {
          plugins: [
            createPinia(),
            router,
            [
              Quasar,
              {
                components: { QBtn, QBtnToggle, QIcon, QInput, QItem, QItemSection, QLayout, QList, QMenu, QNoSsr, QPage, QPageContainer, QSkeleton },
                directives: { ClosePopup },
                plugins: { Meta },
              },
            ],
          ],
        },
      },
    );
    await vi.waitFor(() => expect(listed()).toEqual(LAWS.map((law) => law.name)));
  });
  afterEach(() => page.unmount());

  it('goes back to the filter the list is showing, and tapping again searches again', async () => {
    send.mockImplementation(async () => unreachable);
    const { notifyError } = await import('src/ts/utils.ts');
    await level('命令').trigger('click');
    expect(chosen()).toEqual(['命令']);

    await vi.waitFor(() => expect(notifyError).toHaveBeenCalled());
    await vi.waitFor(() => expect(chosen()).toEqual(['全部']));
    expect(listed()).toEqual(LAWS.map((law) => law.name));

    send.mockImplementation(async (request) => answer(request));
    await level('命令').trigger('click');
    await vi.waitFor(() => expect(listed()).toEqual(['班代大會議事規則']));
    expect(chosen()).toEqual(['命令']);
  });

  it('goes back to the filter chosen before, not to none', async () => {
    await level('憲章').trigger('click');
    await vi.waitFor(() => expect(listed()).toEqual(['建國中學班聯會憲章']));

    send.mockImplementation(async () => unreachable);
    await level('命令').trigger('click');
    await vi.waitFor(() => expect(chosen()).toEqual(['憲章']));
    expect(listed()).toEqual(['建國中學班聯會憲章']);
  });

  // InstantSearch drops its listeners with the page, and its emitters throw an 'error' that nobody listens for (LEGISLATION-E).
  it('lets a search go quietly that fails after the page was left', async () => {
    let fail = () => {};
    const connection = new Promise<typeof unreachable>((resolve) => (fail = () => resolve(unreachable)));
    send.mockReset().mockImplementation(() => connection);
    const uncaught = vi.fn();
    process.on('unhandledRejection', uncaught);
    try {
      await level('命令').trigger('click');
      await vi.waitFor(() => expect(send).toHaveBeenCalled());
      open.value = false;
      await nextTick();
      expect(page.find('.law-filter__levels').exists()).toBe(false);

      fail();
      // The client tries its other hosts before it gives up.
      await vi.waitFor(() => expect(send.mock.calls.length).toBeGreaterThan(1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(uncaught).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', uncaught);
    }
  });
});
