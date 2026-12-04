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
      <div v-for="doc of allDocs" :key="doc!.idPrefix + doc!.idNumber" :class="'q-mb-md q-pr-md ' + ($q.screen.gt.sm && dense ? 'col-6' : '')">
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
import { copyDocLink, getMeta, notifyError } from 'src/ts/utils.ts';
import { explainQueryError } from 'src/ts/firebase-errors.ts';
import { getCurrentReign } from 'src/ts/shared-utils.ts';
import type { Ref } from 'vue';
import { computed, onMounted, onServerPrefetch, onUnmounted, reactive, ref, watch } from 'vue';
import type { Document } from 'src/ts/models.ts';
import { DocumentConfidentiality, DocumentGeneralIdentity, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { useDocumentStore } from 'stores/document.ts';
import { itemListJsonLd, ldJsonScript, SITE } from 'src/ts/structured-data.ts';
import { doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, startAfter, where, or, and } from 'firebase/firestore';
import type { DocumentReference, DocumentSnapshot } from 'firebase/firestore';
import { isReign, optionalDate, parseDateInput } from 'src/ts/checks.ts';
import { useMeta } from 'quasar';
import { loggedInUser, useCurrentClaims } from 'src/ts/auth.ts';
import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { useRoute, useRouter } from 'vue-router';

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
  filterReign: {
    type: String,
    default: null,
  },
  meta: {
    type: Boolean,
    default: true,
  },
});
const reign = ref(props.filters ? getCurrentReign() : null);
const fromGeneric = ref(null) as Ref<DocumentGeneralIdentity | null>;
const fromSpecific = ref([]) as Ref<DocumentSpecificIdentity[]>;
const toGeneric = ref(null) as Ref<DocumentGeneralIdentity | null>;
const toSpecific = ref([]) as Ref<DocumentSpecificIdentity[]>;
const before = ref(null) as Ref<string | null>;
const after = ref(null) as Ref<string | null>;
const type = ref(null) as Ref<DocumentType | null>;
const published = ref(null) as Ref<boolean | null>;
const searching = ref(false);
const manageScopes = ['公開公文', '我起草的公文', '分享給我的密件', '所有我能檢視的公文'];
const manageScope = ref('我起草的公文');
const loggedInUserClaims = useCurrentClaims();
const docId = ref(null) as Ref<string | null>;
const docIdInput = ref(null) as Ref<string | null>;
const route = useRoute();
const router = useRouter();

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

const FILTER_QUERY_KEYS = new Set([
  'docId',
  'reign',
  'before',
  'after',
  'type',
  'fromGeneric',
  'fromSpecific',
  'toGeneric',
  'toSpecific',
  'published',
  'manageScope',
]);

function firstQueryValue(value: LocationQuery[string] | undefined) {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function listQueryValues(value: LocationQuery[string] | undefined) {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string');
  }
  return typeof value === 'string' ? [value] : [];
}

function pickSpecificIdentities(values: string[]) {
  const allSpecific = Object.values(DocumentSpecificIdentity.VALUES);
  return allSpecific.filter((i) => values.includes(i.firebase));
}

function specificIdentitiesOf(generic: DocumentGeneralIdentity | null | undefined) {
  return Object.values(DocumentSpecificIdentity.VALUES).filter((i) => i.generic.firebase === generic?.firebase);
}

// A department filter is expanded into the `in` / `array-contains-any` list of its senders, and
// Firestore rejects an empty list with "A non-empty array is required" — killing the whole page.
// SpecialCommittee is exactly that case: it is still a DocumentGeneralIdentity, but every one of its
// DocumentSpecificIdentity members is commented out of VALUES, so it expands to nothing. Departments
// with no usable senders are therefore never offered, and are ignored when they arrive via the URL.
const filterableGenerics = Object.values(DocumentGeneralIdentity.VALUES).filter((g) => specificIdentitiesOf(g).length > 0);

// Every document whose `field` begins with `start`: from `start` up to, not including, `start` with its last character moved on by
// one. Firestore has no substring or LIKE operator, so the beginning of a 字號 is as much of it as a query can match.
function startsWith(field: string, start: string) {
  const end = start.slice(0, -1) + String.fromCharCode(start.charCodeAt(start.length - 1) + 1);
  return [where(field, '>=', start), where(field, '<', end)];
}

function buildFilterQuery(): LocationQueryRaw {
  const query: LocationQueryRaw = {};
  if (docId.value?.trim()) query.docId = docId.value.trim();
  if (reign.value?.trim()) query.reign = reign.value.trim();
  if (before.value) query.before = before.value;
  if (after.value) query.after = after.value;
  if (type.value) query.type = type.value.firebase;
  if (fromGeneric.value) query.fromGeneric = fromGeneric.value.firebase;
  if (fromSpecific.value.length > 0) query.fromSpecific = fromSpecific.value.map((i) => i.firebase);
  if (toGeneric.value) query.toGeneric = toGeneric.value.firebase;
  if (toSpecific.value.length > 0) query.toSpecific = toSpecific.value.map((i) => i.firebase);
  if (published.value !== null) query.published = String(published.value);
  if (props.manage) query.manageScope = manageScope.value;
  return query;
}

function normalizeQueryForCompare(query: LocationQuery | LocationQueryRaw) {
  return Object.entries(query)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => {
      if (Array.isArray(value)) {
        return [key, [...value].map(String).sort()];
      }
      return [key, value === null ? null : String(value)];
    });
}

let syncingFromRoute = false;

function applyQueryToFilters(query: LocationQuery) {
  syncingFromRoute = true;
  const allType = Object.values(DocumentType.VALUES);
  const allGeneric = filterableGenerics;

  // Only when the URL names another 字號 than the one already searched for: the reader went back, or followed a link. Every search
  // echoes back through here from the router.replace below, and rewriting the box then would throw away whatever has been typed since
  // — or cut an IME composition short.
  const queryDocId = firstQueryValue(query.docId) ?? null;
  if (queryDocId !== docId.value) {
    docId.value = queryDocId;
    docIdInput.value = queryDocId;
  }

  reign.value = firstQueryValue(query.reign) ?? (props.filters ? getCurrentReign() : null);
  before.value = firstQueryValue(query.before) ?? null;
  after.value = firstQueryValue(query.after) ?? null;

  const typeFirebase = firstQueryValue(query.type);
  type.value = allType.find((i) => i.firebase === typeFirebase) ?? null;

  const fromGenericFirebase = firstQueryValue(query.fromGeneric);
  fromGeneric.value = allGeneric.find((i) => i.firebase === fromGenericFirebase) ?? null;
  fromSpecific.value = pickSpecificIdentities(listQueryValues(query.fromSpecific));

  const toGenericFirebase = firstQueryValue(query.toGeneric);
  toGeneric.value = allGeneric.find((i) => i.firebase === toGenericFirebase) ?? null;
  toSpecific.value = pickSpecificIdentities(listQueryValues(query.toSpecific));

  const publishedValue = firstQueryValue(query.published);
  if (publishedValue === 'true') {
    published.value = true;
  } else if (publishedValue === 'false') {
    published.value = false;
  } else {
    published.value = null;
  }

  const queryManageScope = firstQueryValue(query.manageScope);
  manageScope.value = queryManageScope && manageScopes.includes(queryManageScope) ? queryManageScope : '我起草的公文';
  syncingFromRoute = false;
}

applyQueryToFilters(route.query);
const q = computed(() => {
  // "所有我能檢視的公文" — each OR disjunct must be provably readable under firestore.rules' list-query
  // static analysis, or Firestore rejects the whole query (permission-denied / 403). authorEmail=='legacy'
  // was REMOVED: closing the confidential-legacy read leak (hasNoAuthor now also requires isPublic) made a
  // bare legacy branch able to match an unreadable confidential legacy doc. Legacy public docs still show
  // via the public-published branch. Built up-front so we never hand a single-element list to or() (needs ≥2).
  const viewableBranches =
    props.manage && manageScope.value === '所有我能檢視的公文'
      ? [
          ...(loggedInUser.value?.email ? [where('authorEmail', '==', loggedInUser.value.email)] : []),
          and(where('published', '==', true), where('confidentiality', '==', DocumentConfidentiality.Public.firebase)),
          ...(loggedInUserClaims?.roles?.length > 0
            ? [
                and(
                  where('published', '==', true),
                  where('confidentiality', '==', DocumentConfidentiality.Confidential.firebase),
                  where('viewers', 'array-contains-any', loggedInUserClaims.roles),
                ),
              ]
            : []),
        ]
      : [];
  const beforeDate = parseDateInput(before.value);
  const afterDate = parseDateInput(after.value, true);
  // Picking senders explicitly overrides the department, which otherwise stands for all of its
  // senders. Both lists are left out of the query when empty — see filterableGenerics.
  const fromSenders = fromSpecific.value.length > 0 ? fromSpecific.value : specificIdentitiesOf(fromGeneric.value);
  const toRecipients = toSpecific.value.length > 0 ? toSpecific.value : specificIdentitiesOf(toGeneric.value);
  const filters = [
    props.filterReign || reign.value ? where('reign', '==', props.filterReign ?? reign.value) : null,
    fromSenders.length > 0
      ? where(
          'fromSpecific',
          'in',
          fromSenders.map((i) => i.firebase),
        )
      : null,
    toRecipients.length > 0
      ? where(
          'toSpecific',
          'array-contains-any',
          toRecipients.map((i) => i.firebase),
        )
      : null,
    // Both values are free text — typed through `mask="date"` a keystroke at a time, and rehydrated
    // straight from the URL query — so they are only a date once parseDateInput says so. An Invalid
    // Date here throws RangeError out of this computed and takes the whole page down.
    beforeDate ? where('publishedAt', '<=', beforeDate) : null,
    afterDate ? where('publishedAt', '>=', afterDate) : null,
    type.value || props.filterType ? where('type', '==', type.value?.firebase ?? props.filterType) : null,
    published.value === null ? null : where('published', '==', published.value),

    ...(props.manage && manageScope.value === '公開公文'
      ? [where('published', '==', true), where('confidentiality', '==', DocumentConfidentiality.Public.firebase)]
      : []),

    ...(props.manage && manageScope.value === '我起草的公文'
      ? loggedInUser.value?.email
        ? [where('authorEmail', '==', loggedInUser.value.email)]
        : [
            where('authorEmail', '==', '___NONE___'),
            where('published', '==', true),
            where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
          ]
      : []),

    ...(props.manage && manageScope.value === '分享給我的密件'
      ? loggedInUserClaims?.roles?.length > 0
        ? [
            where('published', '==', true),
            where('confidentiality', '==', DocumentConfidentiality.Confidential.firebase),
            where('viewers', 'array-contains-any', loggedInUserClaims.roles),
          ]
        : [
            where('authorEmail', '==', '___NONE___'),
            where('published', '==', true),
            where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
          ]
      : []),

    ...(viewableBranches.length > 0 ? [viewableBranches.length > 1 ? or(...viewableBranches) : viewableBranches[0]] : []),

    !props.manage ? where('published', '==', true) : null,
    !props.manage ? where('confidentiality', '==', DocumentConfidentiality.Public.firebase) : null,
  ].filter((i) => !!i) as any[];

  // Drafts first (published=false), then by when each was published, newest first. A draft has no publish time (it is stored as null, see
  // documentConverter.toFirestore), so among drafts every publishedAt ties and createdAt orders them. The before/after range filters above
  // are on publishedAt too, so one composite index serves the list with and without a date range.
  let orderBys = [orderBy('published', 'asc'), orderBy('publishedAt', 'desc'), orderBy('createdAt', 'desc')];

  if (docId.value?.trim()) {
    const start = docId.value.trim();
    if (start.includes('第')) {
      // A whole 公文字號. Deliberately NOT where('__name__', '==', start): the document ID *is*
      // the full ID, so Firestore runs that as a single-document get and firestore.rules
      // evaluates canReadDocument() against a `resource` that is null whenever the ID does not
      // exist — which denies. A mistyped 字號 therefore came back as "Missing or insufficient
      // permissions" rather than as no results, red-toasted the reader and filed an issue
      // (LEGISLATION-7). idPrefix and idNumber hold the same two halves as ordinary fields, so
      // matching on those keeps this a list query, where a miss is simply an empty result.
      const at = start.indexOf('第');
      const prefix = start.slice(0, at);
      const idNumber = start.slice(at + 1).replace(/號+$/, '');
      if (prefix) filters.push(where('idPrefix', '==', prefix));
      if (idNumber) filters.push(where('idNumber', '==', idNumber));
      // Both halves pin a single document, and equality-only queries need no composite index.
      orderBys = idNumber ? [] : [orderBy('idNumber', 'asc')];
    } else if (/^\d+$/.test(start)) {
      // Only a number, or the start of one (08112000011, 0811): that number under every prefix.
      filters.push(...startsWith('idNumber', start));
      orderBys = [orderBy('idNumber', 'asc')];
    } else {
      // The start of a prefix, whole or not (建班立議錄字, 建班主, 政): every prefix that begins with it. This used to need the whole
      // prefix up to its 字, and anything shorter fell through to the number search above and matched nothing. Ordering on idPrefix
      // first is what Firestore requires of a range on it, and the indexes the old equality match used (…, idPrefix, idNumber) serve it.
      filters.push(...startsWith('idPrefix', start));
      orderBys = [orderBy('idPrefix', 'asc'), orderBy('idNumber', 'asc')];
    }
  }

  if (filters.length > 0) {
    return query(documentsCollection(), and(...filters), ...orderBys);
  } else {
    return query(documentsCollection(), ...orderBys);
  }
});
const lastVisibleDoc = ref(undefined) as Ref<DocumentSnapshot<Document | null> | undefined>;
// Set only on the default public index, whose first page the server rendered: the last document of that page. The page's data came with the
// HTML, so only its cursor is missing, and one read of that document (loadMore) gives it, where reading the page again costs ten.
let seedCursorRef: DocumentReference<Document | null> | undefined;
const totalDocs = ref(0);
const scroll = ref();
const paginatedQ = computed(() => {
  return lastVisibleDoc.value ? query(q.value, startAfter(lastVisibleDoc.value), limit(10)) : query(q.value, limit(10));
});
const allDocs = reactive<{ [id: string]: Document }>({});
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
watch(q, updateTotal, { deep: true });

watch(
  [docId, reign, before, after, type, fromGeneric, fromSpecific, toGeneric, toSpecific, published, manageScope],
  async () => {
    if (syncingFromRoute) {
      return;
    }

    const nextFilterQuery = buildFilterQuery();
    const preservedEntries = Object.entries(route.query).filter(([key]) => !FILTER_QUERY_KEYS.has(key));
    const nextQuery = Object.fromEntries(preservedEntries) as LocationQueryRaw;
    Object.assign(nextQuery, nextFilterQuery);

    const currentNormalized = normalizeQueryForCompare(route.query);
    const nextNormalized = normalizeQueryForCompare(nextQuery);
    if (JSON.stringify(currentNormalized) === JSON.stringify(nextNormalized)) {
      return;
    }

    await router.replace({ query: nextQuery });
  },
  { deep: true },
);

watch(
  () => route.query,
  (query) => {
    applyQueryToFilters(query);
  },
  { deep: true },
);

// Debounced here rather than with QInput's `debounce`, which breaks IME input: see src/boot/ime-composition.ts. Without it QInput emits
// only committed text and never rewrites the box. The ✕ emits null, and clearing searches at once.
let docIdTimer: ReturnType<typeof setTimeout> | undefined;
watch(docIdInput, (value) => {
  clearTimeout(docIdTimer);
  const apply = () => {
    const trimmed = value?.trim() ?? '';
    docId.value = trimmed.length > 0 ? trimmed : null;
  };
  if (value === null) apply();
  else docIdTimer = setTimeout(apply, 500);
});
onUnmounted(() => clearTimeout(docIdTimer));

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
const hasActiveFilters = Object.keys(route.query).some((k) => FILTER_QUERY_KEYS.has(k));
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
