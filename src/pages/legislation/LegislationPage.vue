<template>
  <q-page padding>
    <ais-instant-search-ssr :insights="true" :search-client="searchClient" index-name="legislation">
      <ais-configure v-bind="searchParameters" />
      <q-no-ssr>
        <ais-search-box :query-hook="searchQueryHook">
          <template v-slot="{ isSearchStalled, refine }">
            <q-input
              :model-value="typed"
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
                <q-icon
                  :name="matClose"
                  @click="
                    typed = '';
                    refine('');
                  "
                />
              </template>
            </q-input>
            <span :hidden="!isSearchStalled">請稍後...</span>
          </template>
        </ais-search-box>
      </q-no-ssr>
      <div class="row">
        <q-no-ssr class="col-2" style="min-width: 250px">
          <ais-menu attribute="category">
            <template v-slot="{ refine }">
              <div class="q-pt-md">
                點擊以按類別篩選：(再次點擊可取消)
                <q-list bordered class="rounded-borders q-mr-md q-mt-md" padding>
                  <q-item
                    v-for="category of Object.values(LegislationCategory.VALUES)"
                    :key="category.idPrefix"
                    :active="selected == category.firebase"
                    clickable
                    @click="
                      selected = selected == category.firebase ? '' : category.firebase;
                      refine(selected);
                    "
                  >
                    <q-item-section avatar>
                      <q-icon :name="icon(category.icon)" />
                    </q-item-section>
                    <q-item-section>
                      <q-item-label>
                        {{ category.translation }}
                      </q-item-label>
                    </q-item-section>
                  </q-item>
                </q-list>
              </div>
            </template>
          </ais-menu>
        </q-no-ssr>
        <div class="col" style="min-width: 350px">
          <ais-hits class="q-pa-none">
            <template v-slot:item="{ item, sendEvent }">
              <q-card class="q-mb-md">
                <q-card-section>
                  <ais-panel>
                    <template #default>
                      <ais-highlight :class-names="{ 'ais-Highlight': 'text-h6' }" :hit="item" attribute="name" highlightedTagName="mark" />
                    </template>
                  </ais-panel>
                </q-card-section>
                <q-separator />
                <q-card-section class="row">
                  <div v-for="i in Object.keys(item.content ?? {})" :key="i">
                    <!-- prettier-ignore -->
                    <div v-if="(item._highlightResult?.content?.[i]?.content?.matchedWords?.length ?? 0) > 0 ||
                        (item._highlightResult?.content?.[i]?.subtitle?.matchedWords?.length ?? 0) > 0">
                      <span>{{ `${item.content[i].title}` }}<span v-if="(item._highlightResult.content[i].subtitle?.value?.length ?? 0) > 0">
                        【<ais-highlight :attribute="`content.${i}.subtitle`" :hit="item" highlightedTagName="mark" />】</span>：</span>
                      <ais-highlight :attribute="`content.${i}.content`" :hit="item" highlightedTagName="mark" />
                    </div>
                  </div>
                  <q-btn v-if="$props.manage" :to="`/manage/legislation/${item.objectID}`" color="secondary" flat label="編輯" :icon="matEdit" />
                  <q-btn
                    :to="`/legislation/${item.objectID}`"
                    color="primary"
                    flat
                    :icon="matVisibility"
                    label="檢視全文"
                    role="link"
                    :title="item.name"
                    @click="sendEvent('view', item, 'Legislation viewed')"
                  />
                  <q-no-ssr>
                    <q-btn
                      color="primary"
                      flat
                      :icon="matLink"
                      label="複製連結"
                      @click="
                        sendEvent('click', item, 'Legislation link copied');
                        copyLawLink(item.objectID);
                      "
                    />
                    <q-btn
                      color="primary"
                      flat
                      :icon="matDraw"
                      label="起草修正"
                      :to="`/legislation/${item.objectID}/amendment`"
                      @click="sendEvent('click', item, 'Legislation amendment clicked')"
                    />
                  </q-no-ssr>
                </q-card-section>
              </q-card>
            </template>
          </ais-hits>
        </div>
      </div>
    </ais-instant-search-ssr>
  </q-page>
</template>

<script lang="ts" setup>
import { matClose, matDraw, matEdit, matLink, matSearch, matVisibility } from '@quasar/extras/material-icons';
import { icon } from 'src/ts/icons.ts';
import { LegislationCategory } from 'src/ts/models.ts';
import { rememberSearchState } from 'src/ts/search-state-cache.ts';
import { AIS_SSR_INSTANCE_KEY, createAisRootMixin, searchClient } from 'src/ts/algolia.ts';
import { AisConfigure, AisHighlight, AisHits, AisInstantSearchSsr, AisMenu, AisPanel, AisSearchBox } from 'vue-instantsearch/vue3/es';
import { computed, getCurrentInstance, inject, onBeforeMount, onBeforeUnmount, onServerPrefetch, onUnmounted, provide, ref, useSSRContext } from 'vue';
import { copyLawLink, notifyError } from 'src/ts/utils.ts';
import { getMeta } from 'src/ts/text-utils.ts';
import { explainSearchError } from 'src/ts/firebase-errors.ts';
import { renderToString } from 'vue/server-renderer';
import { useMeta } from 'quasar';
import { useRoute } from 'vue-router';
import { useAlgoliaStore } from 'stores/algolia.ts';

const selected = ref('');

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

defineProps({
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
const instantsearch = inheritedInstantSearch ?? (createAisRootMixin() as any).data().instantsearch;
provide(AIS_SSR_INSTANCE_KEY, instantsearch);

if (!import.meta.env.QUASAR_SERVER) {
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

<style>
/* The search results are an <ol> (instantsearch's ais-Hits-list) that should look like a plain stack of cards. Not a bare `ol` rule: this stylesheet is
   global, and once this page's chunk had loaded it stripped the numbering from every ordered list a law or a document is written with. */
.ais-Hits-list {
  list-style-type: none !important;
  padding-left: 0;
}
</style>
