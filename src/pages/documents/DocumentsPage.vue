<template>
  <q-page padding>
    <q-input v-model="docIdInput" class="col q-pr-sm" clearable label="以公文字號查詢" />
    <q-no-ssr v-if="filters" :class="$q.screen.gt.xs ? 'row' : ''">
      <q-input v-model="reign" :label="`屆次 (例：${getCurrentReign()})`" :rules="[isReign]" class="col q-pr-sm" clearable debounce="500" />
      <q-input
        v-model="after"
        :disabled="published === false"
        :rules="[optionalDate]"
        class="col q-pr-sm"
        label="發文日期晚於"
        mask="date"
        shadow-text="可按右旁按鈕選擇"
      >
        <template v-slot:append>
          <q-icon class="cursor-pointer" :name="matEvent">
            <q-popup-proxy cover transition-hide="scale" transition-show="scale">
              <q-date v-model="after">
                <div class="row items-center justify-end">
                  <q-btn v-close-popup color="primary" flat label="Close" />
                </div>
              </q-date>
            </q-popup-proxy>
          </q-icon>
        </template>
      </q-input>
      <q-input
        v-model="before"
        :disabled="published === false"
        :rules="[optionalDate]"
        class="col q-pr-sm"
        label="發文日期早於"
        mask="date"
        shadow-text="可按右旁按鈕選擇"
      >
        <template v-slot:append>
          <q-icon class="cursor-pointer" :name="matEvent">
            <q-popup-proxy cover transition-hide="scale" transition-show="scale">
              <q-date v-model="before">
                <div class="row items-center justify-end">
                  <q-btn v-close-popup color="primary" flat label="Close" />
                </div>
              </q-date>
            </q-popup-proxy>
          </q-icon>
        </template>
      </q-input>
      <q-select
        v-model="type"
        :option-label="(i) => i.translation"
        :options="Object.values(DocumentType.VALUES)"
        class="col q-pr-sm"
        clearable
        label="公文類型"
      />
      <q-select
        v-model="fromGeneric"
        :option-label="(i) => i.translation"
        :options="filterableGenerics"
        class="col q-pr-sm"
        clearable
        label="發文部門"
      />
      <q-select
        v-model="fromSpecific"
        :option-label="(i) => i.translation"
        :options="fromGeneric ? specificIdentitiesOf(fromGeneric) : Object.values(DocumentSpecificIdentity.VALUES)"
        class="col q-pr-sm"
        label="發文者"
        multiple
        use-chips
      />
      <q-select
        v-model="toGeneric"
        :option-label="(i) => i.translation"
        :options="filterableGenerics"
        class="col q-pr-sm"
        clearable
        label="受文部門"
      />
      <q-select
        v-model="toSpecific"
        :option-label="(i) => i.translation"
        :options="toGeneric ? specificIdentitiesOf(toGeneric) : Object.values(DocumentSpecificIdentity.VALUES)"
        class="col q-pr-sm"
        label="受文者"
        multiple
        use-chips
      />
      <q-select v-if="manage" v-model="manageScope" :options="manageScopes" class="col q-pr-sm" label="公文範圍" />
      <q-checkbox v-if="manage" v-model="published" class="col q-pr-sm" label="已發布" @update:model-value="choosePublished" />
    </q-no-ssr>
    <div class="text-grey-6">共 {{ totalDocs }} 件公文符合查詢條件</div>
    <q-infinite-scroll ref="scroll" :class="$q.screen.gt.sm ? 'row' : ''" @load="loadMore">
      <div v-for="(doc, id) of allDocs" :key="id" :class="'q-mb-md q-pr-md ' + ($q.screen.gt.sm && dense ? 'col-6' : '')">
        <q-card :class="doc.published ? '' : 'bg-highlight'">
          <div v-if="!!doc">
            <q-card-section>
              <div>{{ doc.getFullId() }}</div>
              <div v-if="!doc.published" class="text-amber-9">
                <q-icon class="q-pr-sm" :name="matWarning" />
                未發布
              </div>
              <div>{{ doc.publishedAt?.toLocaleDateString() }}</div>
              <div class="text-h6">{{ doc.subject }}</div>
            </q-card-section>
            <q-separator />
            <q-card-actions>
              <q-btn v-if="manage" :to="`/manage/document/${doc.getFullId()}`" color="secondary" flat label="編輯" />
              <q-btn :title="doc.subject" :to="`/document/${doc.getFullId()}`" color="primary" flat :icon="matVisibility" label="檢視" role="link" />
              <q-btn color="primary" flat :icon="matLink" label="複製連結" @click="copyDocLink(doc.getFullId())" />
            </q-card-actions>
          </div>
        </q-card>
      </div>
      <template v-slot:loading>
        <div class="row justify-center q-my-md">
          <q-spinner-dots color="primary" size="40px" />
        </div>
      </template>
    </q-infinite-scroll>
  </q-page>
</template>

<script lang="ts" setup>
import { matEvent, matLink, matVisibility, matWarning } from '@quasar/extras/material-icons';
import { copyDocLink, notifyError } from 'src/ts/utils.ts';
import { getMeta } from 'src/ts/text-utils.ts';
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
import { useMeta } from 'quasar';
import { loggedInUser, useCurrentClaims } from 'src/ts/auth.ts';
import { buildDocumentQuery, filterableGenerics, MANAGE_SCOPES, specificIdentitiesOf } from 'src/ts/document-query.ts';
import { useDocumentFilters } from 'src/ts/use-document-filters.ts';

const props = defineProps({
  manage: {
    type: Boolean,
    default: false,
  },
  dense: {
    type: Boolean,
    default: true,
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
const {
  reign,
  fromGeneric,
  fromSpecific,
  toGeneric,
  toSpecific,
  before,
  after,
  type,
  published,
  manageScope,
  docId,
  docIdInput,
  hasActiveFilters,
} = useDocumentFilters(props);
const searching = ref(false);
const manageScopes = MANAGE_SCOPES;
const loggedInUserClaims = useCurrentClaims();

// Only the public /document index (meta + non-manage) gets the SSR first page + ItemList.
const documentStore = useDocumentStore();
const showCrawlIndex = !props.manage && props.meta;
const publicIndex = computed(() => (showCrawlIndex ? documentStore.getPublicList : []));

// SSR-prefetch the first page so both the visible list and the ItemList JSON-LD (which
// useMeta evaluates synchronously at setup, before onServerPrefetch would run) are populated
// before render. preFetch only fires for the /document route component — the manage/judicial
// pages embed this as a child, so it is skipped there.
defineOptions({
  async preFetch({ store }) {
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
  try {
    lastVisibleDoc.value = undefined;
    seedCursorRef = undefined; // the seeded page is not this query's
    Object.keys(allDocs).forEach((k) => delete allDocs[k]);
    const total = (await getCountFromServer(q.value)).data().count;
    if (unmounted || request !== latestTotalRequest) return;
    totalDocs.value = total;
    if (!import.meta.env.QUASAR_SERVER) {
      scroll.value?.updateScrollTarget();
      scroll.value?.resume();
    }
  } catch (e) {
    if (unmounted || request !== latestTotalRequest) return;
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
  if (published.value === false) {
    before.value = null;
    after.value = null;
  }
}

// On the default public index the first page was SSR-prefetched into the store; seed the
// visible list + total from it so it renders server-side and hydrates without a flash. The
// client infinite scroll then continues after that page's last document (see seedCursorRef).
// Any active filter falls back to the live count query + client-side load (as before).
const seededFromSSR = showCrawlIndex && !hasActiveFilters && documentStore.getPublicList.length > 0;
if (seededFromSSR) {
  documentStore.getPublicList.forEach((d) => (allDocs[d.getFullId()] = d));
  totalDocs.value = documentStore.publicListTotal;
  if (documentStore.publicListLastId) seedCursorRef = doc(documentsCollection(), documentStore.publicListLastId);
} else if (!import.meta.env.QUASAR_SERVER) {
  void updateTotal();
}

// For a filtered public view (not seeded) await the count during SSR so "共 N 件" is correct in
// the server HTML. Manage/judicial views render client-side (q-no-ssr), so they load there.
onServerPrefetch(async () => {
  if (showCrawlIndex && !seededFromSSR) await updateTotal();
});

onMounted(() => {
  // The non-seeded path resumes the infinite scroll inside updateTotal; do the same here so
  // seeded views can still paginate past the first page.
  if (seededFromSSR && scroll.value) {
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
.col {
  min-width: 150px;
}

.bg-highlight {
  background-color: #f2c03730;
}
</style>
