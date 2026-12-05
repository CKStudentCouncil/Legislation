// The 公文 list's filters, and their two-way link with the page's URL query: choosing a filter rewrites the URL (so a search can be bookmarked
// and shared), and a URL that changes under the page (back/forward, a followed link) sets the filters. Moved out of DocumentsPage unchanged.
import type { Ref } from 'vue';
import { onUnmounted, ref, watch } from 'vue';
import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { useRoute, useRouter } from 'vue-router';
import type { DocumentGeneralIdentity } from './models.ts';
import { DocumentSpecificIdentity, DocumentType } from './models.ts';
import { DEFAULT_MANAGE_SCOPE, filterableGenerics, MANAGE_SCOPES } from './document-query.ts';
import { getCurrentReign } from './shared-utils.ts';

export const FILTER_QUERY_KEYS = new Set([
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

export function firstQueryValue(value: LocationQuery[string] | undefined) {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function listQueryValues(value: LocationQuery[string] | undefined) {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string');
  }
  return typeof value === 'string' ? [value] : [];
}

export function pickSpecificIdentities(values: string[]) {
  const allSpecific = Object.values(DocumentSpecificIdentity.VALUES);
  return allSpecific.filter((i) => values.includes(i.firebase));
}

/** The query keys that would make `query` equal, ignoring order and `undefined` values; what decides whether the URL needs rewriting. */
export function normalizeQueryForCompare(query: LocationQuery | LocationQueryRaw) {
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

/**
 * `options` is read each time it is needed, not copied, so pass the page's reactive `props`: `manage` adds the reader's scope to the URL,
 * and `filters` decides whether an empty URL means the current reign or no reign at all.
 */
export function useDocumentFilters(options: { readonly manage: boolean; readonly filters: boolean }) {
  const route = useRoute();
  const router = useRouter();

  const reign = ref(options.filters ? getCurrentReign() : null);
  const fromGeneric = ref(null) as Ref<DocumentGeneralIdentity | null>;
  const fromSpecific = ref([]) as Ref<DocumentSpecificIdentity[]>;
  const toGeneric = ref(null) as Ref<DocumentGeneralIdentity | null>;
  const toSpecific = ref([]) as Ref<DocumentSpecificIdentity[]>;
  const before = ref(null) as Ref<string | null>;
  const after = ref(null) as Ref<string | null>;
  const type = ref(null) as Ref<DocumentType | null>;
  const published = ref(null) as Ref<boolean | null>;
  const manageScope = ref(DEFAULT_MANAGE_SCOPE);
  const docId = ref(null) as Ref<string | null>;
  const docIdInput = ref(null) as Ref<string | null>;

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
    if (options.manage) query.manageScope = manageScope.value;
    return query;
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

    reign.value = firstQueryValue(query.reign) ?? (options.filters ? getCurrentReign() : null);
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
    manageScope.value = queryManageScope && MANAGE_SCOPES.includes(queryManageScope) ? queryManageScope : DEFAULT_MANAGE_SCOPE;
    syncingFromRoute = false;
  }

  applyQueryToFilters(route.query);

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

  // Whether the page was opened with a search already in its URL; read once, as the page decides at setup how to seed its first page.
  const hasActiveFilters = Object.keys(route.query).some((k) => FILTER_QUERY_KEYS.has(k));

  return {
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
  };
}
