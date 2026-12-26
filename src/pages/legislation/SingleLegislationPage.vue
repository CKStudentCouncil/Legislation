<template>
  <q-page class="page-container law-page">
    <template v-if="!legislation">
      <div v-if="loadState === 'missing'" class="sheet empty-state" role="status">
        <q-icon :name="matSearchOff" size="40px" />
        <h2>查無此法</h2>
        <p>這個網址沒有對應的法令，它可能已被移除，或網址有誤。</p>
        <q-btn class="q-mt-sm" color="primary" label="瀏覽所有法令" to="/legislation" unelevated />
      </div>
      <div v-else-if="loadState === 'failed'" class="sheet empty-state" role="alert">
        <q-icon :name="matCloudOff" size="40px" />
        <h2>無法載入法令</h2>
        <p>請檢查網路連線，再重新整理頁面。</p>
      </div>
      <div v-else aria-label="載入中" class="sheet" role="status">
        <q-skeleton class="q-mx-auto q-mb-lg" type="text" width="70%" />
        <q-skeleton v-for="n of 8" :key="n" :width="n % 3 === 0 ? '60%' : '100%'" type="text" />
      </div>
    </template>
    <template v-if="legislation">
      <q-no-ssr>
        <div class="sheet-actions no-print">
          <div class="action-tiles">
            <q-btn :icon="matLink" class="btn-tinted" label="複製連結" unelevated @click="copyPageLink" />
            <q-btn :icon="matPrint" class="btn-tinted" label="列印" unelevated @click="printLaw" />
            <q-btn
              :icon="matDraw"
              :to="`/legislation/${route.params.id}/amendment`"
              class="btn-tinted"
              label="起草修正"
              unelevated
              @click="trackChoice('law_action', 'draft')"
            />
            <q-btn
              v-if="hasVersions"
              :icon="matCompareArrows"
              :to="`/legislation/${route.params.id}/compare`"
              class="btn-tinted"
              label="版本比較"
              unelevated
              @click="trackChoice('compare_open', 'versions')"
            />
          </div>
          <q-space />
          <template v-if="Object.keys(expanded).length > 0">
            <q-btn :icon="matUnfoldLess" aria-label="收合所有條文" dense flat round @click="chooseClauses(false)">
              <q-tooltip>收合所有條文</q-tooltip>
            </q-btn>
            <q-btn :icon="matUnfoldMore" aria-label="展開所有條文" dense flat round @click="chooseClauses(true)">
              <q-tooltip>展開所有條文</q-tooltip>
            </q-btn>
          </template>
        </div>
        <template v-slot:placeholder><div aria-hidden="true" class="sheet-actions law-actions-placeholder"></div></template>
      </q-no-ssr>
      <article ref="content" :style="{ '--clause-number-width': numberWidth }" class="sheet law law--reading official-font-when-printing">
        <header class="law-head">
          <h1 class="text-h4 q-mt-none text-center law-title">
            <span v-if="legislation.frozenBy">(失效) </span>
            <template v-for="(part, i) of titleParts" :key="i"><wbr v-if="i" />{{ part }}</template>
          </h1>
          <p class="law-head__meta no-print">
            <span class="tag tag--accent">{{ legislation.category.translation }}</span>
            <span v-if="latestAmendment">最近修訂 {{ latestAmendment }}</span>
          </p>
        </header>
        <div v-if="legislation.frozenBy" class="notice q-mb-md">
          <q-icon :name="matWarning" size="22px" />
          <div>
            本法令部分或全文已遭凍結或失效，詳見
            <a :href="safeUrl(legislation.frozenBy)" class="no-print" rel="noopener" target="_blank">相關決議或公文</a>
          </div>
        </div>
        <p v-if="legislation.preface" class="text-h6 text-bold law-preface">{{ legislation.preface }}</p>
        <section v-if="legislation.history.length > 0" class="law-history">
          <h2 class="text-h6 q-my-none">立法沿革</h2>
          <q-btn
            v-if="sortedHistory.length > HISTORY_SHOWN + 1"
            :aria-expanded="showAllHistory"
            :icon="showAllHistory ? matExpandLess : matExpandMore"
            :label="showAllHistory ? '只顯示近期修訂' : `顯示較早的 ${sortedHistory.length - HISTORY_SHOWN} 次修訂`"
            class="no-print law-history__more"
            color="primary"
            dense
            flat
            @click="toggleHistory"
          />
          <table>
            <caption class="sr-only">
              {{
                legislation.name
              }}
              立法沿革
            </caption>
            <tbody>
              <!-- The older rows are hidden, not left out: crawlers read them and app.scss's print rules show them on paper. -->
              <tr v-for="(history, i) of sortedHistory" v-show="isHistoryShown(i)" :key="history.amendedAt.valueOf()">
                <td class="law-history__date">{{ formatDate(history.amendedAt) }}</td>
                <td class="law-history__brief">{{ history.brief }}</td>
                <td class="no-print law-history__links">
                  <div class="history-actions">
                    <q-btn
                      v-if="history.contentId"
                      :icon="matCompareArrows"
                      :to="{ path: `/legislation/${route.params.id}/compare`, query: { to: history.contentId } }"
                      color="primary"
                      dense
                      flat
                      label="修正差異"
                      rel="nofollow"
                      size="sm"
                      @click="trackChoice('compare_open', 'changes')"
                    />
                    <q-btn
                      v-if="history.contentId"
                      :icon="matMergeType"
                      :to="{ path: `/legislation/${route.params.id}/compare`, query: { from: history.contentId, to: 'current' } }"
                      color="primary"
                      dense
                      flat
                      label="與現行比較"
                      rel="nofollow"
                      size="sm"
                      @click="trackChoice('compare_open', 'current')"
                    />
                    <q-btn
                      v-if="history.link"
                      :href="safeUrl(history.link)"
                      :icon="matOpenInNew"
                      color="primary"
                      dense
                      flat
                      label="公文"
                      size="sm"
                      @click="trackChoice('law_history', 'open_document')"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <LegislationContent
          v-for="(content, i) of legislation.content"
          :id="content.index.toString()"
          :key="i"
          :class="['law-item', { 'is-target': content.index.toString() === hash }]"
          :content="content"
          :expanded="expanded[content.index]"
          :printing="printing"
          @update:expanded="toggleClause(content.index, $event)"
        />
        <LegislationAddendum v-for="addendum of legislation.addendum" :key="addendum.createdAt.valueOf()" :addendum="addendum" />
        <AttachmentDisplay
          v-for="(attachment, index) of legislation.attachments"
          :key="attachment.description + attachment.urls.toString()"
          :attachment="attachment"
          :no-embed="printing"
          :order="Number(index) + 1"
        />
      </article>
      <q-no-ssr>
        <q-page-sticky :offset="[16, 16]" class="no-print" position="bottom-right">
          <div class="column items-end q-gutter-sm">
            <transition name="pop">
              <q-btn v-if="scrolledDown" :icon="matArrowUpward" aria-label="回到頂端" class="floating-btn" round unelevated @click="scrollToTop" />
            </transition>
            <q-btn v-if="$q.screen.lt.md" :icon="matToc" class="floating-btn" label="目錄" rounded unelevated @click="openToc" />
          </div>
        </q-page-sticky>
      </q-no-ssr>
    </template>
  </q-page>
  <q-drawer v-model="tocOpen" :breakpoint="1023" :width="264" bordered class="toc-drawer" show-if-above side="right">
    <q-scroll-area ref="tocScroll" class="fit">
      <nav v-if="!!legislation" aria-label="條文目錄" class="toc">
        <p class="toc__title">目錄</p>
        <ul ref="tocList" class="toc__list">
          <li aria-hidden="true" :style="indicatorStyle" class="toc__indicator"></li>
          <li v-for="(content, i) of legislation.content" :key="i">
            <button
              :aria-current="i === activeIndex ? 'location' : undefined"
              :class="[
                'toc__item',
                `toc__item--${content.type.firebase}`,
                { 'toc__item--active': i === activeIndex, 'text-strike': content.deleted },
              ]"
              type="button"
              @click="chooseInToc(content.index.toString())"
            >
              <template v-if="content.type.firebase !== ContentType.Clause.firebase && content.type.firebase !== ContentType.SpecialClause.firebase">
                {{ content.title }} {{ content.subtitle }}
              </template>
              <template v-else>
                {{ content.title }} <span v-if="content.subtitle && !content.deleted">【{{ content.subtitle }}】</span>
              </template>
            </button>
          </li>
        </ul>
      </nav>
    </q-scroll-area>
  </q-drawer>
</template>

<script lang="ts" setup>
import {
  matArrowUpward,
  matCloudOff,
  matCompareArrows,
  matDraw,
  matExpandLess,
  matExpandMore,
  matLink,
  matMergeType,
  matOpenInNew,
  matPrint,
  matSearchOff,
  matToc,
  matUnfoldLess,
  matUnfoldMore,
  matWarning,
} from '@quasar/extras/material-icons';
import { useRoute } from 'vue-router';
import { ContentType } from 'src/ts/models.ts';
import type { LegislationHistory } from 'src/ts/models.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, onServerPrefetch, reactive, ref, useSSRContext, watch } from 'vue';
import { event } from 'vue-gtag';
import { trackChoice } from 'src/ts/analytics.ts';
import LegislationContent from 'components/legislation/LegislationContent.vue';
import { copyLink } from 'src/ts/utils.ts';
import { formatDate, getMeta } from 'src/ts/text-utils.ts';
import { safeUrl } from 'src/ts/safe-url.ts';
import { legislationJsonLd, ldJsonScript } from 'src/ts/structured-data.ts';
import LegislationAddendum from 'components/legislation/LegislationAddendum.vue';
import { usePrint } from 'src/ts/print.ts';
import AttachmentDisplay from 'components/AttachmentDisplay.vue';
import { useMeta, useQuasar } from 'quasar';
import type { QScrollArea } from 'quasar';
import { useLegislationStore } from 'stores/legislation.ts';

const content = ref();
const printing = ref(false);
const expanded = reactive<Record<number, boolean>>({});
const route = useRoute();
// Filled from the store as the page is set up, not after it is mounted. On a direct load the server has already put the law into the store
// (and the browser got it with the page), so the first client render is the one the server wrote; filling it later made hydration throw the
// server's markup away and draw it again. A law the store does not hold yet (or none at all) leaves it null, and onMounted reads it.
const legislation = ref(useLegislationStore().getLegislation(route.params.id as string));
const ssrContext = import.meta.env.QUASAR_SERVER ? useSSRContext() : null;
const hash = ref(route.hash?.substring(1));

if (!hash.value || hash.value.length === 0) {
  hash.value = route.query.c as string;
}

const sortedHistory = computed(() =>
  (legislation.value?.history ?? []).slice().sort((a: LegislationHistory, b: LegislationHistory) => a.amendedAt.valueOf() - b.amendedAt.valueOf()),
);

// What happens once the law is on screen, in the browser: go to the clause the URL names, and open the special clauses. This used to be a
// `watch(legislation, …, { once: true })`, which only fired because the ref was filled after mount; with it filled at setup there is nothing
// to watch, and it must not run on the server (it would render the special clauses open in the crawlers' copy).
function revealRequestedClause() {
  if (hash.value) {
    setTimeout(() => {
      scrollTo(hash.value);
    }, 250);
  }
  for (const contentItem of legislation.value?.content ?? []) {
    if (contentItem.type.firebase === ContentType.SpecialClause.firebase) {
      expanded[contentItem.index] = true;
    }
  }
}

// Why there is no law on screen. The server leaves this at 'loading' even for a law it could not find (it answers 404 itself): the
// browser does not receive that verdict, and drawing anything else first would not match the server's markup.
const loadState = ref<'loading' | 'missing' | 'failed'>('loading');

async function readLaw(id: string) {
  try {
    legislation.value = await useLegislationStore().loadLegislation(id);
    if (!legislation.value) loadState.value = 'missing';
  } catch (e) {
    loadState.value = 'failed';
    console.error(e);
  }
}

onMounted(async () => {
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  // Held here: by the time a read answers, the reader may have gone elsewhere and the route with them.
  const id = route.params.id as string;
  if (!legislation.value) await readLaw(id);
  revealRequestedClause();
  event('view_legislation', {
    id,
    name: legislation.value?.name,
    category: legislation.value?.category.translation,
    type: legislation.value?.category.type.translation,
  });
});

const { handlePrint } = usePrint({
  content: content,
  documentTitle: () => legislation.value?.name ?? '',
  pageStyle: '@page { margin: 0.5in 0.5in 0.5in 0.5in !important; }',
  onBeforePrint: () => (printing.value = true),
  onAfterPrint: () => (printing.value = false),
});

function collapseAll() {
  for (const key in expanded) {
    expanded[key] = false;
  }
}

function expandAll() {
  for (const key in expanded) {
    expanded[key] = true;
  }
}

// What the reader chose, counted. The plain functions above are also what printing uses, so the counting is apart from them.
function copyPageLink() {
  trackChoice('law_action', 'copy_link');
  copyLink();
}

function printLaw() {
  trackChoice('law_action', 'print');
  void handlePrint();
}

function chooseClauses(open: boolean) {
  trackChoice('law_clauses', open ? 'expand_all' : 'collapse_all');
  if (open) expandAll();
  else collapseAll();
}

function toggleClause(index: number, open: boolean) {
  trackChoice('law_special_clause', open ? 'expand' : 'collapse');
  expanded[index] = open;
}

function toggleHistory() {
  showAllHistory.value = !showAllHistory.value;
  trackChoice('law_history', showAllHistory.value ? 'show_all' : 'show_recent');
}

// Only an amendment whose full text was stored can be compared.
const hasVersions = computed(() => !!legislation.value?.history.some((h: LegislationHistory) => h.contentId));

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

// Where a clause comes to rest, below the fixed header.
const SCROLL_OFFSET = 72;

function scrollTo(index: string) {
  const el = document.getElementById(index);
  if (el) {
    hash.value = index;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - SCROLL_OFFSET,
      behavior: scrollBehavior(),
    });
  }
}

function scrollToTop() {
  trackChoice('law_action', 'scroll_top');
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
}

// One width for the whole law's article-number column, from its longest number ("第 1-2-10 條"), so that the text lines up.
// Every law's name opens with the council's. Where the title has to wrap, it wraps after that and not in the middle of it.
const titleParts = computed(() => {
  const name = legislation.value?.name ?? '';
  const end = name.indexOf('班聯會') + 3;
  return end >= 3 && end < name.length ? [name.slice(0, end), name.slice(end)] : [name];
});

const numberWidth = computed(() => {
  const longest = Math.max(0, ...(legislation.value?.content ?? []).filter((c) => c.type.firebase.endsWith('Clause')).map((c) => c.title.length));
  return `${Math.max(5, Math.ceil(longest * 6.5) / 10)}em`;
});

const HISTORY_SHOWN = 3;
const showAllHistory = ref(false);
const latestAmendment = computed(() => formatDate(sortedHistory.value[sortedHistory.value.length - 1]?.amendedAt));

// One older entry is not worth a button, so the list is only shortened when at least two would be hidden.
function isHistoryShown(i: number) {
  return showAllHistory.value || sortedHistory.value.length <= HISTORY_SHOWN + 1 || i >= sortedHistory.value.length - HISTORY_SHOWN;
}

/* The table of contents follows the reader: the entry for the clause at the top of the screen is marked, and the marker slides to it. */
const $q = useQuasar();
const tocOpen = ref(false);
const tocScroll = ref<QScrollArea | null>(null);
const tocList = ref<HTMLElement | null>(null);
const activeIndex = ref(-1);
const scrolledDown = ref(false);
const indicatorStyle = ref<Record<string, string>>({ opacity: '0' });
let frame = 0;

function onScroll() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    scrolledDown.value = window.scrollY > 600;
    const items = content.value?.querySelectorAll?.('.law-item') as NodeListOf<HTMLElement> | undefined;
    if (!items?.length) return;
    // The last item whose top has passed under the header. They are in document order, so search by halves.
    let low = 0;
    let high = items.length - 1;
    let found = 0;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (items[middle]!.getBoundingClientRect().top <= SCROLL_OFFSET + 40) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    activeIndex.value = found;
  });
}

function placeIndicator() {
  const item = tocList.value?.querySelectorAll<HTMLElement>('.toc__item')[activeIndex.value];
  if (!item) {
    indicatorStyle.value = { opacity: '0' };
    return;
  }
  indicatorStyle.value = { transform: `translateY(${item.offsetTop}px)`, height: `${item.offsetHeight}px`, opacity: '1' };
  // Keep the marked entry in sight inside the list, without moving the list for every clause.
  const area = tocScroll.value;
  if (!area) return;
  const { verticalPosition, verticalContainerSize } = area.getScroll();
  const top = item.offsetTop + 40;
  if (top < verticalPosition + 40 || top + item.offsetHeight > verticalPosition + verticalContainerSize - 40) {
    area.setScrollPosition('vertical', Math.max(0, top - verticalContainerSize / 3), 200);
  }
}

watch(activeIndex, () => void nextTick(placeIndicator));

function openToc() {
  trackChoice('law_toc', 'open');
  tocOpen.value = true;
  // The drawer is off screen until now, where nothing has a size to measure.
  setTimeout(placeIndicator, 200);
}

function chooseInToc(index: string) {
  trackChoice('law_toc', 'choose');
  if ($q.screen.lt.md) tocOpen.value = false;
  scrollTo(index);
}

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  cancelAnimationFrame(frame);
});

defineOptions({
  // For the server render only. In the browser the router shows nothing of the next page until preFetch resolves, and the first read
  // also fetches the Firestore SDK and connects: seconds in which a tap on a law seemed to do nothing. There the page goes up at once,
  // with its skeleton, and onMounted reads the law.
  async preFetch({ store, currentRoute }) {
    if (!import.meta.env.QUASAR_SERVER) return;
    await useLegislationStore(store).loadLegislation(currentRoute.params.id as string);
  },
});

onServerPrefetch(async () => {
  legislation.value = await useLegislationStore().loadLegislation(route.params.id as string);
  // Return a real 404 (instead of a 200 soft-404) when the legislation does not exist.
  if (!legislation.value && ssrContext?.res) {
    ssrContext.res.statusCode = 404;
  }
});

useMeta(() => {
  const store = useLegislationStore();
  const l = store.getLegislation(route.params.id as string);
  if (!l) {
    // Still being read in the browser. On the server the read is over by now, so no law means there is none.
    if (!import.meta.env.QUASAR_SERVER && loadState.value !== 'missing') return { title: '檢視法令', meta: getMeta('檢視法令') };
    return {
      title: '查無此法',
      meta: { ...getMeta('查無此法'), robots: { name: 'robots', content: 'noindex, follow' } },
    };
  }
  let description = undefined as string | undefined;
  const intHash = parseInt(hash.value ?? '0');
  const contentItem = l.content.find((c) => c.index === intHash);
  if (contentItem) {
    description = contentItem.title;
    switch (contentItem.type.firebase) {
      case ContentType.Volume.firebase:
      case ContentType.Chapter.firebase:
      case ContentType.Section.firebase:
      case ContentType.Subsection.firebase:
        description += ' ' + contentItem.subtitle + ' \n' + contentItem.content;
        break;
      case ContentType.SpecialClause.firebase:
      case ContentType.Clause.firebase:
        description += (contentItem.subtitle?.length > 0 ? ' 【' + contentItem.subtitle + '】 \n' : ' \n') + contentItem.content;
        break;
    }
  }
  const sorted = [...(l.history ?? [])].sort((a, b) => new Date(a.amendedAt).valueOf() - new Date(b.amendedAt).valueOf());
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const published = first ? new Date(first.amendedAt).toISOString() : undefined;
  const modified = last ? new Date(last.amendedAt).toISOString() : undefined;
  return {
    title: l.name,
    meta: {
      ...getMeta(l.name, description),
      ogType: { property: 'og:type', content: 'article' },
      articlePublished: { property: 'article:published_time', content: published },
      articleModified: { property: 'article:modified_time', content: modified },
    },
    script: { ldLegislation: ldJsonScript(legislationJsonLd(l, route.params.id as string)) },
  };
});
</script>

<style scoped lang="scss">
th,
td {
  font-weight: normal;
  text-align: left;
  vertical-align: top;
}

.history-actions {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  white-space: nowrap;
}
</style>

<style lang="scss">
/* Screen only: on paper the law keeps the layout it has always been printed with. */
@media screen {
  .law--reading {
    font-size: 1.0625rem;
    line-height: 1.85;
    overflow-wrap: anywhere;

    .law-head {
      container-type: inline-size;
    }

    .law-title {
      word-break: keep-all;
      overflow-wrap: anywhere;
      // Sized to the sheet, so that the council's name (13 characters) stays on one line. The first size is for browsers without cqi.
      font-size: clamp(1.25rem, 1rem + 1.8vw, 2.25rem);
      font-size: clamp(1.25rem, 7.2cqi, 2.25rem);
      font-weight: 700;
      line-height: 1.45;
      letter-spacing: 0.02em;
      margin-bottom: 10px;
      text-wrap: balance;
    }

    .law-preface {
      font-size: 1.0625rem;
      line-height: 1.9;
      letter-spacing: 0;
    }

    // Where the reader was sent.
    .law-item {
      border-radius: 10px;
      margin: 0 -12px;
      padding: 0 12px;
      scroll-margin-top: 72px;
    }

    .law-item.is-target {
      background: var(--accent-tint);
      animation: target-flash 1.6s ease 0.3s;
    }
  }

  .law-head__meta {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 10px;
    margin-bottom: 28px;
    color: var(--label-2);
    font-size: 0.875rem;
  }

  .law-history {
    margin: 24px 0 32px;
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--fill);
    font-size: 0.9rem;
    line-height: 1.6;

    h2 {
      font-size: 0.95rem;
      font-weight: 700;
      line-height: 1.6;
    }

    &__more {
      margin-left: -4px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }

    td {
      padding: 5px 0;
    }

    &__date {
      padding-right: 12px !important;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      color: var(--label-2);
      width: 1%;
    }

    &__links {
      width: 1%;
      padding-left: 8px !important;
      text-align: right;
      white-space: nowrap;
    }

    &__links .history-actions {
      flex-wrap: nowrap;
    }

    @media (max-width: 599px) {
      tr {
        display: flex;
        flex-wrap: wrap;
        column-gap: 12px;
        padding: 6px 0;
      }

      td {
        padding: 0;
        width: auto;
      }

      &__brief {
        flex: 1;
        min-width: 0;
      }

      &__links {
        flex-basis: 100%;
        padding: 2px 0 0 !important;
        text-align: left;
      }
    }
  }

  // Holds the action row's height until it is drawn, so the sheet does not drop.
  .law-actions-placeholder {
    height: 36px;

    @media (max-width: 599px) {
      height: 56px;
    }
  }

  .floating-btn {
    background: var(--surface);
    color: var(--label);
    border: 1px solid var(--separator);
    box-shadow: var(--shadow-sheet) !important;
  }

  .toc-drawer {
    background: var(--bg) !important;
    border-color: var(--separator) !important;
  }

  // The drawer arrives with hydration on a wide screen; keep its width so the sheet does not move sideways.
  @media (min-width: 1024px) {
    .is-prehydration:has(.law-page) .q-page-container {
      padding-right: 264px !important;
    }
  }

  .toc {
    padding: 12px 8px 32px;

    &__title {
      margin: 0 12px 8px;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--label-2);
    }

    &__list {
      position: relative;
      list-style: none;
      margin: 0;
      padding: 0;
    }

    &__indicator {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      border-radius: 8px;
      background: var(--accent-tint);
      transition:
        transform 0.28s var(--ease-out),
        height 0.28s var(--ease-out),
        opacity 0.2s ease;
      pointer-events: none;
    }

    &__item {
      position: relative;
      display: block;
      width: 100%;
      padding: 6px 12px;
      border: 0;
      border-radius: 8px;
      background: none;
      color: var(--label-2);
      font: inherit;
      font-size: 0.875rem;
      line-height: 1.5;
      text-align: left;
      cursor: pointer;
      transition: color 0.2s ease;

      &:hover {
        color: var(--label);
      }

      &--Volume,
      &--Chapter {
        margin-top: 8px;
        color: var(--label);
        font-weight: 700;
        font-size: 0.95rem;
      }

      &--Section,
      &--Subsection {
        color: var(--label);
        font-weight: 600;
      }

      &--active,
      &--active:hover {
        color: var(--accent);
        font-weight: 600;
      }

      @media (pointer: coarse) {
        min-height: 40px;
      }
    }
  }

  .pop-enter-active,
  .pop-leave-active {
    transition:
      opacity 0.2s var(--ease-out),
      transform 0.2s var(--ease-out);
  }

  .pop-enter-from,
  .pop-leave-to {
    opacity: 0;
    transform: scale(0.85);
  }
}

@keyframes target-flash {
  30% {
    box-shadow: 0 0 0 4px var(--accent);
  }
}

@media print {
  .law {
    font-size: 14px;
    line-height: 1.5;
  }

  .law-history tr {
    display: table-row !important;
  }

  .law-preface {
    margin: 0;
  }

  .law-history__date {
    padding-right: 4px;
  }
}
</style>
