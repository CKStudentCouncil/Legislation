<template>
  <q-page class="page-container-narrow">
    <JudicialNav />

    <template v-if="sortedDocs.length === 0">
      <div v-if="readState === 'read'" class="surface empty-state" role="status">
        <q-icon :name="matSearchOff" size="40px" />
        <h2>查無此案件</h2>
        <p>沒有找到「{{ id }}」的公開文書。請確認案件號；若您有檢視權限，請先登入。</p>
        <q-btn class="q-mt-sm" color="primary" label="重新查詢" to="/document/judicial/lawsuit" unelevated />
      </div>
      <div v-else-if="readState === 'failed'" class="surface empty-state" role="alert">
        <q-icon :name="matSearchOff" size="40px" />
        <h2>無法讀取此案件</h2>
        <p>請檢查網路連線後重新整理頁面。</p>
      </div>
      <div v-else aria-label="載入中" class="surface q-pa-lg" role="status">
        <q-skeleton type="text" width="45%" />
        <q-skeleton type="text" width="75%" />
        <q-skeleton type="text" />
      </div>
    </template>

    <q-stepper v-else ref="stepper" v-model="step" animated class="case-stepper" header-nav vertical>
      <q-step
        v-for="(doc, index) in sortedDocs"
        :key="doc.documentId"
        :caption="doc.publishedAt ? `${formatDate(doc.publishedAt)}\u3000${doc.subject}` : doc.subject"
        :icon="icon(doc.type.icon)"
        :name="index"
        :title="doc.getFullId()"
      >
        <DocumentRenderer :doc="doc" />
        <q-stepper-navigation class="case-actions">
          <q-btn v-if="step !== sortedDocs.length - 1" color="primary" label="下一份" unelevated @click="next" />
          <q-btn v-if="step !== 0" class="btn-tinted" label="上一份" unelevated @click="previous" />
          <q-space />
          <q-btn :icon="matLink" color="primary" flat label="複製連結" @click="copyLink(doc.documentId, 'd')" />
          <q-btn
            :alt="`${doc.getFullId()}：${doc.subject}`"
            :icon="matOpenInNew"
            :to="`/document/${encodeURIComponent(doc.documentId)}`"
            color="primary"
            flat
            label="檢視原文"
            rel="link"
          />
        </q-stepper-navigation>
      </q-step>
    </q-stepper>
  </q-page>
</template>

<script lang="ts" setup>
import { matLink, matOpenInNew, matSearchOff } from '@quasar/extras/material-icons';
import JudicialNav from 'components/documents/JudicialNav.vue';
import { formatDate } from 'src/ts/text-utils.ts';
import { icon } from 'src/ts/icons.ts';
import { useRoute, useRouter } from 'vue-router';
import { computed, onBeforeUnmount, onMounted, onServerPrefetch, ref, watch } from 'vue';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import { copyLink } from 'src/ts/utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { currentReader } from 'src/ts/auth.ts';
import { useDocumentStore, type LawsuitDocument } from 'stores/document.ts';
import { event } from 'vue-gtag';

const route = useRoute();
const router = useRouter();
const store = useDocumentStore();
const id = route.params.id as string;
// Seed from serialized store state so the server-rendered thread hydrates without mismatch.
const sortedDocs = ref<LawsuitDocument[]>(store.getLawsuit(id) ?? []);

// Where in `docs` the document the URL names (`?d=<Firestore key>`) is, or -1. A key holds through the thread being reordered or growing.
function linkedDocument(docs: LawsuitDocument[]): number {
  const wanted = route.query.d;
  return typeof wanted === 'string' ? docs.findIndex((d) => d.documentId === wanted) : -1;
}

// The step `docs` would show for the current URL. Links from before `?d=` carry only a position, `?c=`.
function stepIn(docs: LawsuitDocument[]): number {
  const linked = linkedDocument(docs);
  if (linked >= 0) return linked;
  const position = parseInt(route.query.c as string);
  return position >= 0 && position < docs.length ? position : 0;
}

// The URL is the step's only home, so Back and Forward move the stepper too.
const step = computed({
  get: () => stepIn(sortedDocs.value),
  // Only the reader's own steps come through here (the buttons and the headers): Back and Forward change the URL, which the getter reads.
  set: (index: number) => {
    const moved = index - step.value;
    trackChoice('judicial_step', moved === 1 ? 'next' : moved === -1 ? 'previous' : 'jump');
    const d = sortedDocs.value[index]?.documentId;
    if (d) void router.push({ query: { d } });
  },
});
const stepper = ref();
let mounted = false;
// Whether this browser's own read has come back. Until it has, an empty thread means "not known yet", not "no such case": the server reads
// as nobody, and a signed-in reader may be allowed to see what it could not.
const readState = ref<'reading' | 'read' | 'failed'>('reading');

onServerPrefetch(async () => {
  sortedDocs.value = await store.loadLawsuit(id);
});

// Read the thread again as `reader`, keeping whoever is reading on the document they are on.
async function refresh(reader: string | null) {
  let docs: LawsuitDocument[];
  try {
    docs = await store.loadLawsuit(id, reader);
  } catch (e) {
    console.error(e);
    if (mounted) readState.value = 'failed';
    return;
  }
  // Left the page, or signed in or out, while this was out: there is nothing here to update, or a newer read will.
  if (!mounted || currentReader.value !== reader) return;
  // When the URL gives only a position, the new thread may hold another document there (it can grow ahead of the one being read, with
  // documents this reader may see and the server render could not). Name the document being read first, so the reader stays on it. A
  // link naming a document of the new thread is left alone: that document only now became readable, and is what the link asked for.
  const reading = sortedDocs.value[step.value]?.documentId;
  if (reading && linkedDocument(docs) < 0 && docs[stepIn(docs)]?.documentId !== reading && docs.some((d) => d.documentId === reading)) {
    await router.replace({ query: { d: reading } });
  }
  sortedDocs.value = docs;
  readState.value = 'read';
}

onMounted(() => {
  mounted = true;
  event('view_lawsuit', { id });
  // The server render reads as nobody and may be a CDN copy up to a day old, so once the reader is known the thread is read again under
  // their rules, which may show them more, and again whenever they sign in or out. The store hands back a thread this browser already
  // read for the same reader (on the search page, say) without reading it again.
  watch(
    currentReader,
    (reader) => {
      if (reader !== undefined) void refresh(reader);
    },
    { immediate: true },
  );
});

onBeforeUnmount(() => {
  mounted = false;
});

function next() {
  stepper.value.next();
}

function previous() {
  stepper.value.previous();
}
</script>

<style scoped>
.case-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.case-stepper {
  border: 1px solid var(--separator);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: none;
}

/* The stepper indents each document under its number, which a phone cannot spare. The line joining the numbers lives in that indent,
   so it goes with it. */
@media (max-width: 599px) {
  .case-stepper :deep(.q-stepper__step-inner) {
    padding: 0 16px 24px;
  }

  .case-stepper :deep(.q-stepper__dot::before),
  .case-stepper :deep(.q-stepper__dot::after) {
    display: none;
  }
}
</style>
