<template>
  <component :is="embedded ? 'div' : QPage" :class="embedded ? '' : 'page-container'">
    <header v-if="!embedded" class="page-head">
      <h1 class="page-title">{{ $props.manage ? '編輯公文' : '公文' }}</h1>
      <slot name="actions" />
    </header>

    <div class="doc-search">
      <q-input v-model="docIdInput" aria-label="以公文字號查詢" class="doc-search__id" clearable outlined placeholder="以公文字號查詢">
        <template v-slot:prepend>
          <q-icon :name="matSearch" />
        </template>
      </q-input>
      <q-no-ssr v-if="filters" class="doc-search__tools">
        <q-input
          v-model="reign"
          :label="`屆次 (例：${getCurrentReign()})`"
          :rules="[isReign]"
          class="doc-search__reign"
          clearable
          debounce="500"
          hide-bottom-space
          outlined
          @update:model-value="(value) => trackFilter('reign', value ? 'set' : 'cleared')"
        />
        <q-select
          v-if="manage"
          v-model="manageScope"
          :options="manageScopes"
          class="doc-search__scope"
          label="公文範圍"
          options-dense
          outlined
          @update:model-value="(value) => trackFilter('scope', value)"
        />
        <q-btn
          :aria-expanded="filtersOpen"
          :class="['doc-search__toggle', filtersOpen ? 'btn-open' : 'btn-tinted']"
          :icon="matTune"
          aria-controls="document-filters"
          label="篩選"
          unelevated
          @click="toggleFilters"
        >
          <q-badge v-if="activeFilters.length" class="doc-search__badge" color="primary" floating rounded>{{ activeFilters.length }}</q-badge>
        </q-btn>
      </q-no-ssr>
    </div>

    <q-no-ssr v-if="filters">
      <div id="document-filters" :class="['expander', { 'expander--open': filtersOpen }]">
        <div>
          <div class="surface doc-filters">
            <q-select
              v-model="type"
              :option-label="(i) => i.translation"
              :options="Object.values(DocumentType.VALUES)"
              clearable
              label="公文類型"
              outlined
              @update:model-value="(value) => trackFilter('type', value)"
            />
            <q-select
              v-model="fromGeneric"
              :option-label="(i) => i.translation"
              :options="filterableGenerics"
              clearable
              label="發文部門"
              outlined
              @update:model-value="(value) => trackFilter('fromGeneric', value)"
            />
            <q-select
              v-model="fromSpecific"
              :option-label="(i) => i.translation"
              :options="fromGeneric ? specificIdentitiesOf(fromGeneric) : Object.values(DocumentSpecificIdentity.VALUES)"
              label="發文者"
              multiple
              outlined
              use-chips
              @update:model-value="(value) => trackFilter('from', value)"
            />
            <q-select
              v-model="toGeneric"
              :option-label="(i) => i.translation"
              :options="filterableGenerics"
              clearable
              label="受文部門"
              outlined
              @update:model-value="(value) => trackFilter('toGeneric', value)"
            />
            <q-select
              v-model="toSpecific"
              :option-label="(i) => i.translation"
              :options="toGeneric ? specificIdentitiesOf(toGeneric) : Object.values(DocumentSpecificIdentity.VALUES)"
              label="受文者"
              multiple
              outlined
              use-chips
              @update:model-value="(value) => trackFilter('to', value)"
            />
            <q-input
              v-model="after"
              :disable="published === false"
              :rules="[optionalDate]"
              hide-bottom-space
              label="發文日期晚於"
              mask="date"
              outlined
              @update:model-value="(value) => trackFilter('after', value ? 'set' : 'cleared')"
            >
              <template v-slot:append>
                <q-btn :icon="matEvent" aria-label="選擇日期" dense flat round>
                  <q-popup-proxy cover transition-hide="scale" transition-show="scale">
                    <q-date v-model="after" @update:model-value="(value) => trackFilter('after', value ? 'set' : 'cleared')">
                      <div class="row items-center justify-end">
                        <q-btn v-close-popup color="primary" flat label="完成" />
                      </div>
                    </q-date>
                  </q-popup-proxy>
                </q-btn>
              </template>
            </q-input>
            <q-input
              v-model="before"
              :disable="published === false"
              :rules="[optionalDate]"
              hide-bottom-space
              label="發文日期早於"
              mask="date"
              outlined
              @update:model-value="(value) => trackFilter('before', value ? 'set' : 'cleared')"
            >
              <template v-slot:append>
                <q-btn :icon="matEvent" aria-label="選擇日期" dense flat round>
                  <q-popup-proxy cover transition-hide="scale" transition-show="scale">
                    <q-date v-model="before" @update:model-value="(value) => trackFilter('before', value ? 'set' : 'cleared')">
                      <div class="row items-center justify-end">
                        <q-btn v-close-popup color="primary" flat label="完成" />
                      </div>
                    </q-date>
                  </q-popup-proxy>
                </q-btn>
              </template>
            </q-input>
            <q-select
              v-if="manage"
              v-model="published"
              :options="publishedOptions"
              emit-value
              label="發布狀態"
              map-options
              outlined
              @update:model-value="choosePublished"
            />
          </div>
        </div>
      </div>
      <div v-if="activeFilters.length" class="doc-chips">
        <q-chip
          v-for="chip of activeFilters"
          :key="chip.key"
          :aria-label="`移除篩選：${chip.label}`"
          class="doc-chips__chip"
          clickable
          :icon-right="matClose"
          @click="removeFilter(chip)"
        >
          {{ chip.label }}
        </q-chip>
        <q-btn color="primary" dense flat label="清除篩選" @click="chooseClear(false)" />
      </div>
    </q-no-ssr>

    <p aria-live="polite" class="doc-count">
      {{ listState === 'counting' && !totalDocs ? '查詢中…' : `共 ${totalDocs} 件公文符合查詢條件` }}
    </p>

    <q-infinite-scroll ref="scroll" @load="loadMore">
      <transition-group v-if="hasDocs" class="rows surface" name="list" tag="ol">
        <li v-for="(doc, id) of allDocs" :key="id" class="doc-row hover-row">
          <div class="doc-row__main">
            <router-link :title="doc.subject" :to="`/document/${doc.getFullId()}`" class="doc-row__subject row-link">
              {{ doc.subject }}
            </router-link>
            <div class="doc-row__meta">
              <span v-if="!doc.published" class="tag tag--warn"><q-icon :name="matEditNote" size="16px" />未發布</span>
              <span v-if="doc.type" class="tag">{{ doc.type.translation }}</span>
              <span class="doc-row__id">{{ doc.getFullId() }}</span>
              <span class="doc-row__when">
                <span v-if="doc.publishedAt">{{ formatDate(doc.publishedAt) }}</span>
                <span v-if="doc.fromSpecific">{{ doc.fromSpecific.translation }}</span>
              </span>
            </div>
          </div>
          <div class="doc-row__actions row-actions">
            <q-btn v-if="manage" :to="`/manage/document/${doc.getFullId()}`" class="btn-tinted" label="編輯" unelevated />
            <q-btn :aria-label="`複製連結：${doc.getFullId()}`" :icon="matLink" flat round @click="copyFromList(doc.getFullId())">
              <q-tooltip>複製連結</q-tooltip>
            </q-btn>
          </div>
        </li>
      </transition-group>
      <div v-else-if="listState === 'failed'" class="surface empty-state" role="alert">
        <q-icon :name="matCloudOff" size="40px" />
        <h2>無法載入公文</h2>
        <p>請調整查詢條件，或檢查網路連線後重新整理頁面。</p>
      </div>
      <div v-else-if="listState === 'counted' && totalDocs === 0" class="surface empty-state" role="status">
        <q-icon :name="matSearchOff" size="40px" />
        <h2>沒有符合條件的公文</h2>
        <p>{{ emptyHint }}</p>
        <q-no-ssr v-if="filters && (activeFilters.length || reign || docIdInput)">
          <q-btn class="btn-tinted q-mt-sm" label="清除篩選與屆次" unelevated @click="chooseClear(true)" />
        </q-no-ssr>
      </div>
      <div v-else aria-label="載入中" class="surface doc-skeleton" role="status">
        <div v-for="n of 6" :key="n" class="doc-skeleton__row">
          <q-skeleton type="text" width="70%" />
          <q-skeleton type="text" width="40%" />
        </div>
      </div>
      <template v-slot:loading>
        <div class="row justify-center q-my-md">
          <q-spinner-dots color="primary" size="40px" />
        </div>
      </template>
    </q-infinite-scroll>
  </component>
</template>

<script lang="ts" setup>
import { matClose, matCloudOff, matEditNote, matEvent, matLink, matSearch, matSearchOff, matTune } from '@quasar/extras/material-icons';
import { copyDocLink, notifyError } from 'src/ts/utils.ts';
import { formatDate, getMeta } from 'src/ts/text-utils.ts';
import { explainQueryError } from 'src/ts/firebase-errors.ts';
import { getCurrentReign } from 'src/ts/shared-utils.ts';
import type { Ref } from 'vue';
import { computed, onMounted, onServerPrefetch, onUnmounted, ref, shallowReactive, watch } from 'vue';
import type { Document } from 'src/ts/models.ts';
import { DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { useDocumentStore } from 'stores/document.ts';
import { itemListJsonLd, ldJsonScript, SITE } from 'src/ts/structured-data.ts';
import { doc, getCountFromServer, getDoc, getDocs, limit, query, startAfter } from 'firebase/firestore';
import type { DocumentReference, DocumentSnapshot } from 'firebase/firestore';
import { isReign, optionalDate } from 'src/ts/checks.ts';
import { QPage, useMeta } from 'quasar';
import { loggedInUser, useCurrentClaims } from 'src/ts/auth.ts';
import { buildDocumentQuery, filterableGenerics, MANAGE_SCOPES, specificIdentitiesOf } from 'src/ts/document-query.ts';
import { useDocumentFilters } from 'src/ts/use-document-filters.ts';
import { trackChoice } from 'src/ts/analytics.ts';

const props = defineProps({
  manage: {
    type: Boolean,
    default: false,
  },
  // Set where the list sits inside another page, which then owns the page element and its heading.
  embedded: {
    type: Boolean,
    default: false,
  },
  filters: {
    type: Boolean,
    default: true,
  },
  filterType: {
    type: String,
    default: null,
  },
  meta: {
    type: Boolean,
    default: true,
  },
});
// The filters and their link with the URL query live in useDocumentFilters; the query they describe is built by buildDocumentQuery.
const { reign, fromGeneric, fromSpecific, toGeneric, toSpecific, before, after, type, published, manageScope, docId, docIdInput, hasActiveFilters } =
  useDocumentFilters(props);
const searching = ref(false);
const manageScopes = MANAGE_SCOPES;
const loggedInUserClaims = useCurrentClaims();

const publishedOptions = [
  { label: '不限', value: null },
  { label: '已發布', value: true },
  { label: '未發布', value: false },
];

// The filters in force, each with its own way off, so that what narrows the list is visible while the panel is closed.
const activeFilters = computed(() => {
  const chips: { key: string; label: string; clear: () => void }[] = [];
  const add = (key: string, label: string, clear: () => void) => chips.push({ key, label, clear });
  if (type.value) add('type', `類型：${type.value.translation}`, () => (type.value = null));
  if (fromGeneric.value) add('fromGeneric', `發文部門：${fromGeneric.value.translation}`, () => (fromGeneric.value = null));
  for (const sender of fromSpecific.value ?? []) {
    add(`from-${sender.firebase}`, `發文者：${sender.translation}`, () => {
      fromSpecific.value = fromSpecific.value.filter((i) => i.firebase !== sender.firebase);
    });
  }
  if (toGeneric.value) add('toGeneric', `受文部門：${toGeneric.value.translation}`, () => (toGeneric.value = null));
  for (const recipient of toSpecific.value ?? []) {
    add(`to-${recipient.firebase}`, `受文者：${recipient.translation}`, () => {
      toSpecific.value = toSpecific.value.filter((i) => i.firebase !== recipient.firebase);
    });
  }
  if (after.value) add('after', `晚於 ${after.value}`, () => (after.value = null));
  if (before.value) add('before', `早於 ${before.value}`, () => (before.value = null));
  if (props.manage && published.value !== null) add('published', published.value ? '已發布' : '未發布', () => (published.value = null));
  return chips;
});
const filtersOpen = ref(false);

// Which filter the reader set, and to which of the fixed choices; a date or a term is only noted as set, never what was typed. Counted from
// the controls, not from the values, so that a filter arriving in the URL is not taken for a choice.
function trackFilter(filter: string, value: unknown) {
  const keyOf = (v: unknown) => (typeof v === 'object' && v !== null && 'firebase' in v ? String(v.firebase) : String(v));
  const chosen = Array.isArray(value) ? value.map(keyOf).join(',') : value === null ? 'cleared' : keyOf(value);
  trackChoice('doc_filter', `${filter}:${chosen || 'cleared'}`);
}

function toggleFilters() {
  filtersOpen.value = !filtersOpen.value;
  trackChoice('doc_filter_panel', filtersOpen.value ? 'open' : 'closed');
}

function removeFilter(chip: { key: string; clear: () => void }) {
  trackFilter('remove', chip.key);
  chip.clear();
}

function chooseClear(everything: boolean) {
  trackFilter('clear', everything ? 'all_and_term' : 'all');
  if (everything) clearAll();
  else clearFilters();
}
const emptyHint = computed(() => {
  if (docIdInput.value) return props.filters ? '請確認公文字號；屆次和篩選條件也會一起限制結果。' : '請確認公文字號。';
  return props.filters ? '試著換一個屆次，或移除部分篩選條件。' : '試著換一種文書類型。';
});

function clearFilters() {
  for (const chip of activeFilters.value) chip.clear();
  fromSpecific.value = [];
  toSpecific.value = [];
}

function copyFromList(id: string) {
  trackChoice('doc_action', 'copy_link');
  copyDocLink(id);
}

function clearAll() {
  clearFilters();
  reign.value = null;
  docIdInput.value = null;
}

// Only the public /document index (meta + non-manage) gets the stored first page (SSR-rendered) + ItemList.
const documentStore = useDocumentStore();
const showCrawlIndex = !props.manage && props.meta;
const publicIndex = computed(() => (showCrawlIndex ? documentStore.getPublicList : []));

// SSR-prefetch the first page so both the visible list and the ItemList JSON-LD (which
// useMeta evaluates synchronously at setup, before onServerPrefetch would run) are populated
// before render. preFetch only fires for the /document route component — the manage/judicial
// pages embed this as a child, so it is skipped there.
// The server render only: in the browser preFetch holds the navigation with nothing on screen, so there the page goes up with its
// skeleton and reads the list itself (loadFirstPage).
defineOptions({
  async preFetch({ store }) {
    if (!import.meta.env.QUASAR_SERVER) return;
    await useDocumentStore(store).loadPublicList();
  },
});

const q = computed(() =>
  buildDocumentQuery(
    {
      docId: docId.value,
      reign: reign.value,
      before: before.value,
      after: after.value,
      type: type.value,
      fromGeneric: fromGeneric.value,
      fromSpecific: fromSpecific.value,
      toGeneric: toGeneric.value,
      toSpecific: toSpecific.value,
      published: published.value,
    },
    {
      manage: props.manage,
      manageScope: manageScope.value,
      filterType: props.filterType,
      email: loggedInUser.value?.email,
      roles: loggedInUserClaims?.roles ?? [],
    },
  ),
);
const lastVisibleDoc = ref(undefined) as Ref<DocumentSnapshot<Document | null> | undefined>;
// Set only on the default public index, whose first page the server rendered: the last document of that page. The page's data came with the
// HTML, so only its cursor is missing, and one read of that document (loadMore) gives it, where reading the page again costs ten.
let seedCursorRef: DocumentReference<Document | null> | undefined;
const totalDocs = ref(0);
const scroll = ref();
const paginatedQ = computed(() => {
  return lastVisibleDoc.value ? query(q.value, startAfter(lastVisibleDoc.value), limit(10)) : query(q.value, limit(10));
});
// Shallow: the list only ever adds, replaces or drops a whole document under its ID and never edits one in place, so there is nothing below the
// keys to track, and a deep proxy would wrap every document (and the enum instances and lists inside it) the first time the template reads it.
const allDocs = shallowReactive<{ [id: string]: Document }>({});
const hasDocs = computed(() => Object.keys(allDocs).length > 0);
// Whether the count of the current query has answered: tells "nothing matches" from "not known yet".
const listState = ref<'counting' | 'counted' | 'failed'>('counting');
// Every keystroke in a filter starts a count query, and nothing cancels the one before it. Without
// a sequence number a reply that arrives out of order overwrites the newer total — and, worse, a
// failure from a filter combination the reader has already moved on from still red-toasts them and
// files an issue against whatever the URL happens to say by then.
let latestTotalRequest = 0;
// A reader who leaves mid-query takes the component with them, and the count still resolves —
// into an instance Vue has already torn down, whose template ref is null by then. That made
// scroll.value.updateScrollTarget() throw a TypeError *inside* this try (LEGISLATION-A), and the
// catch then dressed a bug of ours up as a failed search: a red toast over whatever page the
// reader had moved on to, filed against a query that had in fact succeeded.
let unmounted = false;
onUnmounted(() => {
  unmounted = true;
});
const updateTotal = async () => {
  const request = ++latestTotalRequest;
  listState.value = 'counting';
  try {
    lastVisibleDoc.value = undefined;
    seedCursorRef = undefined; // the seeded page is not this query's
    Object.keys(allDocs).forEach((k) => delete allDocs[k]);
    const total = (await getCountFromServer(q.value)).data().count;
    if (unmounted || request !== latestTotalRequest) return;
    totalDocs.value = total;
    listState.value = 'counted';
    if (!import.meta.env.QUASAR_SERVER) {
      scroll.value?.updateScrollTarget();
      scroll.value?.resume();
    }
  } catch (e) {
    if (unmounted || request !== latestTotalRequest) return;
    listState.value = 'failed';
    const { message, report } = explainQueryError(e, '無法以此條件搜尋公文');
    notifyError(message, e, { report });
  }
};
// Not deep: `q` is a new Query object whenever a filter changes, which is what this reacts to. A deep watch walks the whole Query (and the Firestore
// instance it holds) on every change, to find mutations inside it that never happen.
watch(q, updateTotal);

async function loadMore(i: number, done: (stop?: boolean) => void) {
  if (searching.value) {
    return;
  }
  if (Object.values(allDocs).length >= totalDocs.value) {
    done(true);
  } else {
    searching.value = true;
    try {
      if (seedCursorRef) {
        // The page the server rendered is already shown, so continue after its last document instead of reading that page again. The cursor
        // is a snapshot, so it orders exactly as the query does. A read that fails, or finds the document gone, just falls back to the first
        // page again (allDocs is keyed by id, so that is harmless), and a filter changed meanwhile has already dropped the cursor.
        const cursorRef = seedCursorRef;
        seedCursorRef = undefined;
        const request = latestTotalRequest;
        const cursor = await getDoc(cursorRef).catch(() => undefined);
        if (cursor?.exists() && request === latestTotalRequest) lastVisibleDoc.value = cursor;
      }
      const docs = await getDocs(paginatedQ.value);
      docs.forEach((doc) => {
        allDocs[doc.id] = doc.data() as Document;
      });
      lastVisibleDoc.value = docs.docs.at(-1);
      done();
    } catch (e) {
      // As in updateTotal: a page that failed after the reader left belongs to a view that no
      // longer exists, and its toast would land on top of whatever they are reading now.
      if (unmounted) return;
      // Left unhandled this rejected out of QInfiniteScroll's handler: searching stayed true and
      // done() was never called, so the spinner span forever and no later page could load.
      const { message, report } = explainQueryError(e, '無法載入更多公文');
      notifyError(message, e, { report });
      done(true);
    } finally {
      searching.value = false;
    }
  }
}

function choosePublished() {
  trackFilter('published', published.value);
  if (published.value === false) {
    before.value = null;
    after.value = null;
  }
}

// The default public index keeps its first page in the store: put there by the server render, or by loadFirstPage on an earlier visit.
// It seeds the visible list + total, so a server-rendered list hydrates without a flash and a return to it is immediate. The client
// infinite scroll then continues after that page's last document (see seedCursorRef). Any active filter uses the live count query +
// client-side load instead.
function seed() {
  documentStore.getPublicList.forEach((d) => (allDocs[d.getFullId()] = d));
  totalDocs.value = documentStore.publicListTotal;
  listState.value = 'counted';
  if (documentStore.publicListLastId) seedCursorRef = doc(documentsCollection(), documentStore.publicListLastId);
}

// The default public index when the store does not hold it yet: read as the server reads it (the count and the first page at once) and
// kept there for the next visit.
async function loadFirstPage() {
  const request = ++latestTotalRequest;
  try {
    await documentStore.loadPublicList();
  } catch {
    // Read again the ordinary way, which says what is wrong.
    if (!unmounted && request === latestTotalRequest) await updateTotal();
    return;
  }
  // A filter chosen meanwhile has its own read under way.
  if (unmounted || request !== latestTotalRequest) return;
  seed();
  scroll.value?.updateScrollTarget();
  scroll.value?.resume();
}

const isDefaultIndex = showCrawlIndex && !hasActiveFilters;
const seeded = isDefaultIndex && documentStore.getPublicList.length > 0;
if (seeded) {
  seed();
} else if (!import.meta.env.QUASAR_SERVER) {
  void (isDefaultIndex ? loadFirstPage() : updateTotal());
}

// For a filtered public view (not seeded) await the count during SSR so "共 N 件" is correct in
// the server HTML. Manage/judicial views render client-side (q-no-ssr), so they load there.
onServerPrefetch(async () => {
  if (showCrawlIndex && !seeded) await updateTotal();
});

onMounted(() => {
  // The non-seeded paths resume the infinite scroll when their read answers; do the same here so
  // seeded views can still paginate past the first page.
  if (seeded && scroll.value) {
    scroll.value.updateScrollTarget();
    scroll.value.resume();
  }
});

if (props.meta)
  useMeta(() => {
    const base = { title: '檢視公文', meta: getMeta('檢視公文') };
    if (!showCrawlIndex) return base;
    const items = publicIndex.value.map((d) => ({
      name: `${d.getFullId()}：${d.subject}`,
      url: `${SITE}/document/${d.getFullId()}`,
    }));
    if (!items.length) return base;
    return { ...base, script: { ldItemList: ldJsonScript(itemListJsonLd(items, { name: '公文', url: `${SITE}/document` })) } };
  });
</script>
<style lang="scss" scoped>
.doc-search {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 8px;

  &__id {
    flex: 1 1 260px;
  }

  &__tools {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 8px;

    @media (max-width: 599px) {
      flex-basis: 100%;
    }
  }

  &__reign {
    width: 190px;

    @media (max-width: 599px) {
      flex: 1;
      width: auto;
    }
  }

  &__scope {
    width: 230px;

    @media (max-width: 599px) {
      order: 3;
      width: 100%;
    }
  }

  &__toggle {
    height: 56px;
    padding: 0 18px;
    border-radius: 12px;

    &--open {
      background: var(--accent-tint);
      color: var(--accent);
    }
  }
}

.doc-filters {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  align-items: start;
  gap: 12px;
  padding: 14px;
  margin-bottom: 8px;
}

.doc-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;

  &__chip {
    background: var(--accent-tint);
    color: var(--accent);
  }
}

.doc-count {
  margin: 8px 4px;
  color: var(--label-2);
  font-size: 0.9rem;
}

.doc-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 10px 12px 16px;

  &__main {
    flex: 1;
    min-width: 0;
  }

  &__subject {
    display: block;
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 10px;
    margin-top: 4px;
    color: var(--label-2);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }

  &__id {
    overflow-wrap: anywhere;

    // On a phone the 字號 has a line of its own, under the rest: left in the run, it pushed the date or the sender down, row by row
    // differently.
    @media (max-width: 599px) {
      order: 1;
      flex-basis: 100%;
    }
  }

  // The date and who sent it stay on one line together.
  &__when {
    display: flex;
    gap: 10px;
    white-space: nowrap;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
}

.doc-skeleton {
  padding: 4px 16px;

  &__row {
    padding: 12px 0;
  }
}
</style>
