<template>
  <q-page class="page-container-narrow">
    <JudicialNav />

    <div class="res-search" role="search">
      <q-input v-model="keyword" aria-label="以關鍵字查詢決議文" class="col" clearable outlined placeholder="搜尋主旨與內文">
        <template v-slot:prepend>
          <q-icon :name="matSearch" />
        </template>
      </q-input>
      <q-btn
        :aria-expanded="moreOpen"
        :icon="matTune"
        aria-controls="resolution-filters"
        :class="moreOpen ? 'btn-open' : 'btn-tinted'"
        label="篩選"
        unelevated
        @click="toggleMore"
      >
        <q-badge v-if="moreCount" color="primary" floating>{{ moreCount }}</q-badge>
      </q-btn>
    </div>

    <div id="resolution-filters" :class="['expander', { 'expander--open': moreOpen }]">
      <div>
        <div class="surface res-filters">
          <q-input v-model="idNumber" clearable label="編號（例：1150308）" outlined />
          <q-input v-model="subject" clearable label="主旨" outlined />
          <q-input v-model="reign" clearable label="屆次（例：80-2）" outlined />
        </div>
      </div>
    </div>

    <div class="res-status">
      <span aria-live="polite" class="text-label-2">{{ loading ? '讀取中' : `共 ${filteredDocs.length} 筆決議文` }}</span>
      <q-btn v-if="anyFilter" class="btn-tinted" dense label="清除條件" unelevated @click="clearResolutionFilters" />
    </div>

    <div v-if="loading" class="surface q-pa-lg">
      <q-skeleton type="text" width="40%" />
      <q-skeleton type="text" width="70%" />
      <q-skeleton type="text" />
    </div>

    <div v-else-if="filteredDocs.length === 0" class="surface empty-state">
      <q-icon :name="matSearchOff" size="40px" />
      <h2>查無符合條件的決議文</h2>
      <p>試著換一個關鍵字，或清除部分條件。</p>
    </div>

    <ol v-else class="res-list">
      <li v-for="doc of filteredDocs" :key="doc.getFullId()" class="surface res-item">
        <div class="res-item__body">
          <h2 class="res-item__subject">{{ doc.subject }}</h2>
          <div class="res-item__meta">
            <span>{{ doc.getFullId() }}</span>
            <span class="tag">{{ doc.reign || '—' }}</span>
          </div>
          <p class="res-item__excerpt">{{ stripHtml(doc.content).slice(0, 120) }}{{ stripHtml(doc.content).length > 120 ? '…' : '' }}</p>
          <div class="res-item__actions">
            <q-btn
              :alt="`${doc.getFullId()}：${doc.subject}`"
              :icon="matOpenInNew"
              :to="`/document/${doc.getFullId()}`"
              color="primary"
              flat
              label="檢視原文"
              rel="link"
            />
            <q-btn :icon="matLink" color="primary" flat label="複製連結" @click="copyDocLink(doc.getFullId())" />
          </div>
        </div>
        <q-expansion-item :icon="matPreview" class="res-item__preview" label="預覽內容">
          <div class="q-pa-md">
            <DocumentRenderer :doc="doc" />
          </div>
        </q-expansion-item>
      </li>
    </ol>
  </q-page>
</template>

<script lang="ts" setup>
import { matLink, matOpenInNew, matPreview, matSearch, matSearchOff, matTune } from '@quasar/extras/material-icons';
import JudicialNav from 'components/documents/JudicialNav.vue';
import { computed, ref } from 'vue';
import { query, where } from 'firebase/firestore';
import { useCollection } from 'vuefire';
import { sortBy } from 'src/ts/sort-by.ts';
import { useMeta } from 'quasar';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import { copyDocLink } from 'src/ts/utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { getMeta, stripHtml } from 'src/ts/text-utils.ts';
import { DocumentConfidentiality, DocumentType } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';

const idNumber = ref('');
const subject = ref('');
const keyword = ref('');
const reign = ref('');
const moreOpen = ref(false);

// A cleared q-input holds null, so each filter is read through this.
const term = (value: string | null) => (value ?? '').trim().toLowerCase();
const moreCount = computed(() => [idNumber.value, subject.value, reign.value].filter(term).length);
const anyFilter = computed(() => moreCount.value > 0 || !!term(keyword.value));

useMeta({ title: '決議文檢索', meta: getMeta('決議文檢索') });

const q = query(
  documentsCollection(),
  where('type', '==', DocumentType.JudicialCommitteeDecision.firebase),
  where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
  where('published', '==', true),
);

// Read once, not listened to. The browser used to hold a live listener on every published 決議文 for as long as the tab was open, and a
// listener re-reads the whole collection each time its stream is dropped and resumed after a while (a backgrounded phone tab, say). The server
// render already reads once the same way (vuefire forces it there). The browser still needs the documents itself to filter them and to hydrate
// the list the server rendered; sending them in the page state too would add roughly what the page's HTML already weighs.
// `pending` and not `docs === undefined`: the browser starts with an empty list, which would read as "nothing matches" while it is fetched.
const { data: docs, pending: loading } = useCollection(q, { once: true });

const sortedDocs = computed<any[]>(() => sortBy(docs.value, (doc) => doc?.idNumber, 'desc'));

// Stripping the markup once per document, not once per keystroke.
const searchable = computed(
  () =>
    new Map(sortedDocs.value.map((doc: any) => [doc, `${String(doc.subject || '')} ${stripHtml(String(doc.content || ''))}`.toLowerCase()] as const)),
);

// The list narrows as the reader types; the documents are already here, so there is nothing to wait for and no button to press.
const filteredDocs = computed<any[]>(() => {
  const byId = term(idNumber.value);
  const bySubject = term(subject.value);
  const byKeyword = term(keyword.value);
  const byReign = term(reign.value);
  return sortedDocs.value.filter((doc: any) => {
    if (
      byId &&
      !String(doc.getFullId?.() || '')
        .toLowerCase()
        .includes(byId) &&
      !String(doc.idNumber || '')
        .toLowerCase()
        .includes(byId)
    )
      return false;
    if (
      bySubject &&
      !String(doc.subject || '')
        .toLowerCase()
        .includes(bySubject)
    )
      return false;
    if (byKeyword && !searchable.value.get(doc)?.includes(byKeyword)) return false;
    return (
      !byReign ||
      String(doc.reign || '')
        .toLowerCase()
        .includes(byReign)
    );
  });
});

function toggleMore() {
  moreOpen.value = !moreOpen.value;
  trackChoice('resolution_filters', moreOpen.value ? 'open' : 'closed');
}

function clearResolutionFilters() {
  trackChoice('resolution_filters', 'clear');
  resetFilters();
}

function resetFilters() {
  idNumber.value = '';
  subject.value = '';
  keyword.value = '';
  reign.value = '';
}
</script>

<style scoped>
.res-search {
  display: flex;
  align-items: stretch;
  gap: 10px;
}

.res-filters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 10px;
  padding: 14px;
}

.res-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 32px;
  margin: 10px 4px 8px;
}

.res-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.res-item {
  overflow: hidden;
}

.res-item__body {
  padding: 16px 18px 8px;
}

.res-item__subject {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 650;
  line-height: 1.5;
  letter-spacing: 0;
}

.res-item__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-top: 2px;
  color: var(--label-2);
  font-size: 0.9rem;
}

.res-item__excerpt {
  margin: 8px 0;
}

.res-item__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-left: -12px;
}

.res-item__preview {
  border-top: 1px solid var(--separator);
}

@media (max-width: 599px) {
  .res-filters {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
