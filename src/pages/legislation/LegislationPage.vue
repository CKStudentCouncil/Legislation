<template>
  <q-page class="page-container">
    <header class="page-head">
      <h1 class="page-title">{{ $props.manage ? '編輯法令' : '法令' }}</h1>
      <slot name="actions" />
    </header>
    <ais-instant-search-ssr :insights="true" :search-client="searchClient" index-name="legislation">
      <ais-configure v-bind="searchParameters" />
      <q-no-ssr>
        <ais-search-box :query-hook="searchQueryHook">
          <template v-slot="{ isSearchStalled, refine }">
            <q-input
              :model-value="typed"
              aria-label="以關鍵字搜尋法律"
              autocomplete="off"
              class="law-search"
              enterkeyhint="search"
              :loading="isSearchStalled"
              outlined
              placeholder="以關鍵字搜尋法律"
              type="search"
              @update:model-value="
                typed = String($event ?? '');
                refine(typed);
              "
            >
              <template v-slot:prepend>
                <q-icon :name="matSearch" />
              </template>
              <template v-slot:append>
                <q-btn
                  v-if="typed"
                  :icon="matClose"
                  aria-label="清除搜尋文字"
                  dense
                  flat
                  round
                  @click="
                    typed = '';
                    refine('');
                  "
                />
              </template>
            </q-input>
          </template>
        </ais-search-box>
        <!-- The same field, inert: it holds the box's place until the widgets are up. -->
        <template v-slot:placeholder>
          <q-input class="law-search" model-value="" outlined placeholder="以關鍵字搜尋法律" readonly tabindex="-1">
            <template v-slot:prepend>
              <q-icon :name="matSearch" />
            </template>
          </q-input>
        </template>
      </q-no-ssr>
      <q-no-ssr class="law-filters">
        <!-- The list is here for the facet and its counts; what is searched within is set as a whole, by applyFilter(). -->
        <ais-refinement-list :limit="20" attribute="category" operator="or">
          <template v-slot="{ items }">
            <LegislationFilters :counts="items" :filter="filter" @change="applyFilter" />
          </template>
        </ais-refinement-list>
        <template v-slot:placeholder>
          <LegislationFilters :filter="NO_LAW_FILTER" />
        </template>
      </q-no-ssr>
      <ais-hits>
        <template v-slot="{ items, sendEvent }">
          <transition-group v-if="items.length" class="rows surface" name="list" tag="ol">
            <li v-for="item of items" :key="item.objectID" class="law-row hover-row">
              <div class="law-row__main">
                <router-link
                  :title="item.name"
                  :to="lawPath(item.objectID)"
                  class="law-row__title row-link"
                  @click="sendEvent('view', item, 'Legislation viewed')"
                >
                  <ais-highlight :hit="item" attribute="name" highlightedTagName="mark" />
                </router-link>
                <span v-if="categoryOf(item)" class="tag">{{ categoryOf(item)!.translation }}</span>
                <!-- The clauses the search words were found in; each link lands on its clause. -->
                <ul v-if="matchedClauses(item).length" class="law-row__matches row-actions">
                  <li v-for="i of visibleMatches(item)" :key="i">
                    <router-link :to="clauseLink(item, i)" class="law-match">
                      <span class="law-match__title"
                        >{{ item.content[i].title
                        }}<span v-if="(item._highlightResult.content[i].subtitle?.value?.length ?? 0) > 0">
                          【<ais-highlight :attribute="`content.${i}.subtitle`" :hit="item" highlightedTagName="mark" />】</span
                        ></span
                      >
                      <ais-highlight :attribute="`content.${i}.content`" :hit="item" highlightedTagName="mark" />
                    </router-link>
                  </li>
                </ul>
                <q-btn
                  v-if="matchedClauses(item).length > MATCH_LIMIT"
                  :label="openMatches.has(item.objectID) ? '收合' : `顯示其餘 ${matchedClauses(item).length - MATCH_LIMIT} 條符合的條文`"
                  class="row-actions law-row__more"
                  color="primary"
                  dense
                  flat
                  @click="toggleMatches(item.objectID)"
                />
              </div>
              <div class="law-row__actions row-actions">
                <q-btn v-if="$props.manage" :icon="matEdit" :to="`/manage/legislation/${item.objectID}`" class="btn-tinted" label="編輯" unelevated />
                <q-no-ssr>
                  <q-btn :aria-label="`更多操作：${item.name}`" :icon="matMoreHoriz" class="law-row__menu" flat round>
                    <q-menu anchor="bottom right" self="top right">
                      <q-list style="min-width: 180px">
                        <q-item
                          v-close-popup
                          clickable
                          @click="
                            sendEvent('click', item, 'Legislation link copied');
                            trackChoice('law_action', 'copy_link');
                            copyLawLink(item.objectID);
                          "
                        >
                          <q-item-section avatar><q-icon :name="matLink" /></q-item-section>
                          <q-item-section>複製連結</q-item-section>
                        </q-item>
                        <q-item
                          v-close-popup
                          :to="`/legislation/${item.objectID}/amendment`"
                          clickable
                          @click="
                            sendEvent('click', item, 'Legislation amendment clicked');
                            trackChoice('law_action', 'draft');
                          "
                        >
                          <q-item-section avatar><q-icon :name="matDraw" /></q-item-section>
                          <q-item-section>起草修正</q-item-section>
                        </q-item>
                      </q-list>
                    </q-menu>
                  </q-btn>
                </q-no-ssr>
              </div>
            </li>
          </transition-group>
          <div v-else-if="searched" class="surface empty-state" role="status">
            <q-icon :name="matSearchOff" size="40px" />
            <h2>找不到符合的法令</h2>
            <p>換一個關鍵字，或把篩選改回「全部」再試一次。</p>
          </div>
          <div v-else aria-label="載入中" class="surface law-skeleton" role="status">
            <div v-for="n of 6" :key="n" class="law-skeleton__row">
              <q-skeleton type="text" width="60%" />
              <q-skeleton type="text" width="20%" />
            </div>
          </div>
        </template>
      </ais-hits>
    </ais-instant-search-ssr>
  </q-page>
</template>

<script lang="ts" setup>
import { matClose, matDraw, matEdit, matLink, matMoreHoriz, matSearch, matSearchOff } from '@quasar/extras/material-icons';
import LegislationFilters from 'components/legislation/LegislationFilters.vue';
import { LegislationCategory } from 'src/ts/models.ts';
import { lawCategoriesFor, lawFilterFor, NO_LAW_FILTER, type LawFilter } from 'src/ts/legislation-filters.ts';
import { rememberSearchState } from 'src/ts/search-state-cache.ts';
import { AIS_SSR_INSTANCE_KEY, createAisRootMixin, searchClient } from 'src/ts/algolia.ts';
import { AisConfigure, AisHighlight, AisHits, AisInstantSearchSsr, AisPanel, AisRefinementList, AisSearchBox } from 'vue-instantsearch/vue3/es';
import {
  computed,
  getCurrentInstance,
  inject,
  onBeforeMount,
  onBeforeUnmount,
  onServerPrefetch,
  onUnmounted,
  provide,
  reactive,
  ref,
  useSSRContext,
} from 'vue';
import { copyLawLink, notifyError } from 'src/ts/utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { getMeta } from 'src/ts/text-utils.ts';
import { explainSearchError } from 'src/ts/firebase-errors.ts';
import { renderToString } from 'vue/server-renderer';
import { useMeta } from 'quasar';
import { useRoute } from 'vue-router';
import { useAlgoliaStore } from 'stores/algolia.ts';

const filter = ref<LawFilter>(NO_LAW_FILTER);

// Both tiers come down to a set of categories, put to the index in one search: refine() on the list would search once for each.
function applyFilter(next: LawFilter) {
  filter.value = next;
  instantsearch.setUiState((ui: any) => ({
    ...ui,
    legislation: { ...ui.legislation, page: 1, refinementList: { category: lawCategoriesFor(next) } },
  }));
}

function categoryOf(item: { category?: string }) {
  return (LegislationCategory.VALUES as Record<string, LegislationCategory>)[item.category ?? ''];
}

// How many matching clauses a result lists before asking.
const MATCH_LIMIT = 3;
const openMatches = reactive(new Set<string>());

function matchedClauses(item: any): string[] {
  return Object.keys(item.content ?? {}).filter(
    (i) =>
      (item._highlightResult?.content?.[i]?.content?.matchedWords?.length ?? 0) > 0 ||
      (item._highlightResult?.content?.[i]?.subtitle?.matchedWords?.length ?? 0) > 0,
  );
}

function visibleMatches(item: any) {
  const matches = matchedClauses(item);
  return openMatches.has(item.objectID) ? matches : matches.slice(0, MATCH_LIMIT);
}

function toggleMatches(id: string) {
  if (!openMatches.delete(id)) openMatches.add(id);
  trackChoice('law_search_matches', openMatches.has(id) ? 'all' : 'some');
}

// The editing list (`manage`) opens a law to edit it; the public list opens it to read.
function lawPath(id: string) {
  return `${props.manage ? '/manage' : ''}/legislation/${id}`;
}

function clauseLink(item: any, i: string) {
  const index = item.content[i]?.index;
  return { path: lawPath(item.objectID), query: index === undefined ? {} : { c: String(index) } };
}

// Tells an empty result from one that has not arrived, which the hits widget reports the same way.
const searched = ref(false);

// The text last SEARCHED for. Always '' during SSR — the search box lives inside
// <q-no-ssr>, and this page reads nothing from the URL query — so the server render always
// takes the narrow branch of searchParameters below. It moves with the search, not with the
// keystroke (see searchQueryHook), so that the parameters below and the query reach Algolia together.
const query = ref('');

// What the box shows. Kept apart from `query` because the search is delayed and the box must not be:
// a box bound to the connector's currentRefinement would not change until the search ran, and a
// controlled input that lags its own typing drops characters and cuts an IME composition short.
const typed = ref('');

// Every keystroke used to be an Algolia search request, so typing a word was one request per letter.
// The search now waits for a pause in typing. Clearing the box searches at once, since the list it
// goes back to is the one already on the page. Debounced here and not with QInput's `debounce`,
// which breaks IME input (see src/boot/ime-composition.ts): the box above is not delayed, only the
// search is. A stable function: vue-instantsearch rebuilds the widget when the hook changes.
const SEARCH_DELAY_MS = 300;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
function searchQueryHook(text: string, search: (text: string) => void) {
  clearTimeout(searchTimer);
  const run = () => {
    query.value = text;
    search(text);
  };
  if (text === '') run();
  else searchTimer = setTimeout(run, SEARCH_DELAY_MS);
}
onBeforeUnmount(() => clearTimeout(searchTimer));

/**
 * What Algolia is allowed to put in each hit. Without this the index defaults apply, and
 * the empty-query render — which is every SSR render of `/` and `/legislation` — shipped
 * ~250 KB of JSON per response to display 15 law names:
 *
 *   _highlightResult 119 KB · content[] 87 KB · _snippetResult 36 KB · actually rendered 10 KB
 *
 * All of it rode into the browser inside window.__INITIAL_STATE__, on the site's two most
 * crawled URLs. The per-clause block in the template is gated on matchedWords, which is
 * empty for every clause when there is no query, so none of those three attributes can
 * render anything until the visitor actually types something. So don't fetch them until
 * they do — and never fetch _snippetResult, which nothing in this app has ever read.
 */
const searchParameters = computed(() =>
  query.value === ''
    ? { attributesToRetrieve: ['name', 'category'], attributesToHighlight: ['name'], attributesToSnippet: [] }
    : { attributesToSnippet: [] },
);

const props = defineProps({
  manage: {
    type: Boolean,
    default: false,
  },
});

// findResultsState() collects the Algolia results by rendering a *clone* of this page, and
// that clone runs this same setup(). It must search on the very instance we then read the
// results off, so reuse the one the original provided rather than building a second one.
// Outside the clone nothing provides this key, so each real page instance — i.e. each SSR
// request — gets its own instance. See createAisRootMixin() for why that matters.
const inheritedInstantSearch = inject<any>(AIS_SSR_INSTANCE_KEY, null);
const isAisResultsClone = inheritedInstantSearch !== null;
const instantsearch = inheritedInstantSearch ?? createAisRootMixin().data().instantsearch;
provide(AIS_SSR_INSTANCE_KEY, instantsearch);

if (!import.meta.env.QUASAR_SERVER) {
  instantsearch.on('render', () => {
    if (instantsearch.mainIndex?.getResults()) searched.value = true;
    // A failed search is taken back: InstantSearch returns to the last one that was answered, and the filter shown has to go with it.
    // Left as chosen, it names laws the list is not showing, and tapping it again clears it instead of trying again. With the category menu
    // this page had before, that second tap threw (LEGISLATION-V, -T).
    if (instantsearch.status === 'error') {
      const categories: string[] = instantsearch.getUiState().legislation?.refinementList?.category ?? [];
      if ([...categories].sort().join() !== lawCategoriesFor(filter.value).sort().join()) filter.value = lawFilterFor(categories);
    }
  });

  // InstantSearch and its helper are event emitters that *throw* an 'error' event nobody is
  // listening for, and nothing listened: a failed search, or the analytics script it pulls in failing
  // to load, surfaced as an uncaught exception instead of anything the reader could see.
  instantsearch.on('error', (error: unknown) => {
    // Algolia's automatic insights (switched on from the dashboard, announced in the search
    // response) injects search-insights.js from a CDN. Content blockers and Safari's tracker
    // protection refuse it; the search itself is untouched, so there is nothing to tell the
    // reader and nothing to fix (LEGISLATION-G).
    if (error instanceof Error && error.message.startsWith('[insights middleware]')) return;
    const { message, report } = explainSearchError(error);
    notifyError(message, error, { report });
  });

  // Leaving the page disposes the instance, which strips every listener off its helper and
  // drops the helper — but a search still in flight holds on to it and reports its outcome
  // there. A failure arriving after the reader has moved on (LEGISLATION-E, seen on /document)
  // then found no listener and threw. The page it belonged to is gone, so give that orphaned
  // helper — and the instance, whose listener above dispose() also removed — a listener that
  // lets the failure go quietly. The helper has to be caught before <ais-instant-search-ssr>
  // disposes it, and a parent's beforeUnmount runs before its children's.
  let disposedHelper: any = null;
  onBeforeUnmount(() => {
    disposedHelper = instantsearch.mainHelper;
  });
  onUnmounted(() => {
    disposedHelper?.on('error', () => {});
    instantsearch.on('error', () => {});
  });
}

onBeforeMount(() => {
  if (Object.values(useAlgoliaStore().getState()).length > 0) {
    instantsearch.hydrate(useAlgoliaStore().getState());
    useAlgoliaStore().clearState();
  }
});

// Skipped in the clone: it renders this same setup(), so registering the hook there would
// call findResultsState() again, and again, forever. Skipped in the browser too, which never runs
// a server prefetch: the condition lets the build drop the hook, and the server-renderer and
// search-state-cache it pulls in, from the client chunk.
if (import.meta.env.QUASAR_SERVER && !isAisResultsClone) {
  // Taken here, in setup, not in the hook below: once that hook has awaited anything there is no component to find this request's Pinia
  // through, and useStore() falls back to whichever one a request set last — another request's, when several render at once.
  const algoliaStore = useAlgoliaStore();

  onServerPrefetch(async function () {
    try {
      const ctx = useSSRContext();
      // `.proxy`, not the internal instance: findResultsState() clones the component from
      // `component.$options`, which only exists on the public proxy. Passing the internal
      // instance made it clone an empty component that rendered nothing, registered no
      // widgets and always resolved with {}.
      // Read now, before the first await: there is no current component after it.
      const component = getCurrentInstance()!.proxy;
      // The server renders the same empty query for everyone, and the crawlers that fetch `/` every few minutes made that one Algolia
      // search per render, so the result is kept until the list of laws changes (see search-state-cache.ts).
      // Awaited so the results are hydrated onto `instantsearch` before this page renders,
      // and so the real state (not a pending Promise) is what gets serialized for the client.
      const { state, searched } = await rememberSearchState(JSON.stringify(searchParameters.value), () =>
        instantsearch.findResultsState({
          component,
          renderToString: (app: any) => renderToString(app, ctx),
        }),
      );
      // findResultsState() hydrates the instance as it finishes. A state that was kept, or that another render was already fetching, never
      // went through it, so this instance has to be told the results itself.
      if (!searched) instantsearch.hydrate(state);
      algoliaStore.setState(state);
    } catch (error) {
      console.error('Error during server-side rendering:', error);
    }
  });
}

if (useRoute().path !== '/') {
  useMeta({ title: '檢視法令', meta: getMeta('檢視法令') });
}
</script>

<style scoped lang="scss">
.law-search {
  margin-bottom: 12px;
  font-size: 1.0625rem;

  :deep(input[type='search']::-webkit-search-cancel-button) {
    display: none;
  }
}

.law-filters {
  margin-bottom: 16px;
}

.law-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 14px 10px 14px 16px;

  &__main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  &__title {
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.5;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  &__matches {
    align-self: stretch;
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
    border-left: 3px solid var(--fill-strong);
  }

  &__more {
    margin-left: 4px;
  }
}

.law-match {
  display: block;
  padding: 4px 10px;
  border-radius: 0 8px 8px 0;
  color: var(--label-2);
  font-size: 0.95rem;
  line-height: 1.7;
  text-decoration: none;
  white-space: break-spaces;
  overflow-wrap: anywhere;

  @media (hover: hover) {
    &:hover {
      background: var(--fill);
    }
  }

  &__title {
    color: var(--label);
    font-weight: 600;
    margin-right: 8px;
  }
}

.law-skeleton {
  padding: 4px 16px;

  &__row {
    padding: 14px 0;
  }
}
</style>
