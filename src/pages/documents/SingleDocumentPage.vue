<template>
  <q-page class="page-container">
    <template v-if="!doc">
      <div v-if="loadState === 'missing'" class="sheet empty-state" role="status">
        <q-icon :name="matSearchOff" size="40px" />
        <h2>查無此公文</h2>
        <p>這份公文不存在，或尚未公開。若您有檢視權限，請登入後重新整理頁面。</p>
        <q-btn class="q-mt-sm" color="primary" label="查詢公文" to="/document" unelevated />
      </div>
      <div v-else aria-label="載入中" class="sheet" role="status">
        <q-skeleton class="q-mx-auto" type="text" width="60%" />
        <q-skeleton class="q-mx-auto q-mb-lg" type="text" width="35%" />
        <q-skeleton v-for="n of 8" :key="n" :width="n % 3 === 0 ? '60%' : '100%'" type="text" />
      </div>
    </template>
    <template v-else>
      <q-no-ssr>
        <div class="sheet-actions no-print">
          <!-- On a phone 列印 and 分享 are their icons alone, so that the row holds with 歷審裁判 in it. -->
          <q-btn
            :icon="matPrint"
            :label="$q.screen.gt.xs ? '列印' : undefined"
            aria-label="列印"
            class="btn-tinted"
            unelevated
            @click="printDocument"
          />
          <q-btn :icon="matShare" :label="$q.screen.gt.xs ? '分享' : undefined" aria-label="分享" class="btn-tinted" unelevated @click="share" />
          <q-btn
            v-if="lawsuitLink"
            :icon="$q.screen.gt.xs ? matGavel : undefined"
            :to="lawsuitLink"
            class="btn-tinted"
            label="歷審裁判"
            unelevated
            @click="trackChoice('doc_action', 'lawsuit')"
          />
          <q-space />
          <div aria-label="文字縮放" class="zoom" role="group">
            <q-btn :disable="size <= MIN_SIZE" :icon="matZoomOut" aria-label="縮小" dense flat round @click="zoom(-10)" />
            <q-btn :aria-label="`目前 ${size}%，回到原始大小`" :label="`${size}%`" class="zoom__value" dense flat @click="resetZoom">
              <q-tooltip>回到原始大小</q-tooltip>
            </q-btn>
            <q-btn :disable="size >= MAX_SIZE" :icon="matZoomIn" aria-label="放大" dense flat round @click="zoom(10)" />
          </div>
        </div>
        <template v-slot:placeholder><div aria-hidden="true" class="sheet-actions sheet-actions--placeholder"></div></template>
      </q-no-ssr>
      <article ref="content" class="sheet official-font-when-printing">
        <h1 class="sr-only">{{ doc.subject }}</h1>
        <DocumentRenderer :doc="doc" :style="`zoom: ${size}%`" />
        <DocumentSeparator v-if="doc.attachments.length > 0" />
        <AttachmentDisplay
          v-for="(attachment, index) of doc.attachments"
          :key="attachment.description + attachment.urls.toString()"
          :attachment="attachment"
          :no-embed="!embed"
          :order="Number(index) + 1"
        />
        <!--        hide attachments by default when >= 3, to prevent crashing-->
      </article>
    </template>
  </q-page>
</template>

<script lang="ts" setup>
import { matGavel, matPrint, matSearchOff, matShare, matZoomIn, matZoomOut } from '@quasar/extras/material-icons';
import { useRoute } from 'vue-router';
import { usePrint } from 'src/ts/print.ts';
import { computed, onMounted, onServerPrefetch, ref, useSSRContext } from 'vue';
import AttachmentDisplay from 'components/AttachmentDisplay.vue';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';
import { useDocumentStore } from 'stores/document.ts';
import { useMeta } from 'quasar';
import { DocumentType } from 'src/ts/models.ts';
import { event } from 'vue-gtag';
import { trackChoice } from 'src/ts/analytics.ts';
import { copyDocLink } from 'src/ts/utils.ts';
import { getMeta, stripHtml } from 'src/ts/text-utils.ts';
import { errorCode } from 'src/ts/firebase-errors.ts';
import { documentJsonLd, ldJsonScript } from 'src/ts/structured-data.ts';
import { convertToChineseDay, isLawsuitKey } from 'src/ts/shared-utils.ts';

const route = useRoute();
const ssrContext = import.meta.env.QUASAR_SERVER ? useSSRContext() : null;
// From the store as the page is set up, so that the first client render is the server's (which had the document) and hydration keeps it.
const doc = ref(useDocumentStore().getDocument(route.params.id as string));
// The server leaves this at 'loading' even when it found nothing (it answers 404 itself), so that the two first renders match.
const loadState = ref<'loading' | 'missing'>('loading');
const content = ref();
const MIN_SIZE = 70;
const MAX_SIZE = 200;
const size = ref(100); // %
function zoom(step: number) {
  size.value = Math.min(MAX_SIZE, Math.max(MIN_SIZE, size.value + step));
  trackChoice('doc_zoom', size.value);
}
const embed = ref(true);

// The case this document belongs to, opened on this document. `d` is its Firestore key (the route's id), which is what the lawsuit page
// matches on, and not getFullId(), which can disagree with the key after an ID edit.
const lawsuitLink = computed(() => {
  const root = doc.value?.lawsuitRoot;
  if (!isLawsuitKey(root)) return null;
  return `/document/judicial/lawsuit/${encodeURIComponent(root)}?d=${encodeURIComponent(route.params.id as string)}`;
});

const { handlePrint } = usePrint({
  content: content,
  documentTitle: (route.params.id as string) ?? '',
  pageStyle: '@page { margin: 0.5in 0.5in 0.5in 0.5in !important; }',
  onBeforePrint: () => (embed.value = false),
  onAfterPrint: () => (embed.value = true),
});

function printDocument() {
  trackChoice('doc_action', 'print');
  void handlePrint();
}

function resetZoom() {
  size.value = 100;
  trackChoice('doc_zoom', size.value);
}

onMounted(async () => {
  // Held here: by the time a read answers, the reader may have gone elsewhere and the route with them.
  const id = route.params.id as string;
  try {
    // Reads nothing when the store already holds the document, as after a server render.
    doc.value = await useDocumentStore().loadDocument(id);
    if (!doc.value) loadState.value = 'missing';
  } catch (e) {
    // Refused reads land here too: an unpublished or confidential document reads the same as one that is not there.
    loadState.value = 'missing';
    console.error(e);
  }
  event('view_document', {
    id,
    subject: doc.value?.subject,
    type: doc.value?.type.translation,
  });
});

defineOptions({
  // For the server render only, as in SingleLegislationPage: in the browser the router shows nothing of the next page until preFetch
  // resolves. There the page goes up at once, with its skeleton, and onMounted reads the document.
  async preFetch({ store, currentRoute }) {
    if (!import.meta.env.QUASAR_SERVER) return;
    try {
      await useDocumentStore(store).loadDocument(currentRoute.params.id as string);
    } catch {
      console.error(`Document loading failed (not found?): ${currentRoute.params.id as string}`);
    }
  },
});

onServerPrefetch(async () => {
  try {
    doc.value = await useDocumentStore().loadDocument(route.params.id as string);
  } catch {
    console.error(`Document loading failed (not found?): ${route.params.id as string}`);
  }
  // Return a real 404 (instead of a 200 soft-404) when the document does not exist,
  // so crawlers and answer engines don't index the empty "查無此公文" shell.
  if (!doc.value && ssrContext?.res) {
    ssrContext.res.statusCode = 404;
  }
});

useMeta(() => {
  const store = useDocumentStore();
  const d = store.getDocument(route.params.id as string);
  if (!d) {
    // Still being read in the browser. On the server the read is over by now, so no document means there is none.
    if (!import.meta.env.QUASAR_SERVER && loadState.value !== 'missing') return { title: '檢視公文', meta: getMeta('檢視公文') };
    return {
      title: '查無此公文',
      meta: { ...getMeta('查無此公文'), robots: { name: 'robots', content: 'noindex, follow' } },
    };
  }
  let description = '';
  switch (d.type.firebase) {
    case DocumentType.MeetingNotice.firebase: {
      let t = d.meetingTime;
      if (t) {
        t = new Date(t);
        t.setHours(t.getHours() + t.getTimezoneOffset() / 60); // Reset to UTC
        t.setHours(t.getHours() + 8); // Set to GMT+8
        description = `會議時間：${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()} (${convertToChineseDay(t.getDay())}) ${t.getHours()}:${t.getMinutes()}
會議地點：${d.location}
公文字號：${d.getFullId()}號
${d.fromName ? `會議主席：${d.fromSpecific.translation} ${d.fromName}` : ''}`;
      }
      break;
    }
    default: {
      description = stripHtml(d.content).slice(0, 200);
      break;
    }
  }
  const timestamp = (d.publishedAt ?? d.createdAt)?.toISOString();
  return {
    title: d.subject,
    meta: {
      ...getMeta(d.subject, description),
      ogType: { property: 'og:type', content: 'article' },
      articlePublished: { property: 'article:published_time', content: timestamp },
      articleModified: { property: 'article:modified_time', content: timestamp },
    },
    script: { ldDocument: ldJsonScript(documentJsonLd(d, route.params.id as string)) },
  };
});

/**
 * Web Share is not something every browser here has. This site is read a lot from inside the
 * LINE in-app browser, which on Android exposes no navigator.share at all — so the button did
 * not merely do nothing, it threw (LEGISLATION-8). Copying the link is the same job by other
 * means, and is what the rest of the site already offers, so fall back to it.
 */
async function share() {
  trackChoice('doc_action', 'share');
  const id = route.params.id as string;
  const title = id + '：' + (doc.value?.subject ?? '');
  const data = { title, text: title, url: window.location.href };

  // canShare() is the half of the API that says whether *this payload* can go; browsers that
  // have share() but not canShare() take the payload as given.
  if (typeof navigator.share !== 'function' || (typeof navigator.canShare === 'function' && !navigator.canShare(data))) {
    copyDocLink(id);
    return;
  }

  try {
    await navigator.share(data);
  } catch (e) {
    // Dismissing the share sheet rejects with AbortError. That is the visitor saying no, not
    // a failure, and it used to surface as an unhandled rejection.
    if (errorCode(e) === 'AbortError') return;
    copyDocLink(id);
  }
}
</script>

<style scoped>
.zoom {
  display: inline-flex;
  align-items: center;
  border-radius: 10px;
  background: var(--fill);
}

/* Holds the toolbar's height until it is there. */
.sheet-actions--placeholder {
  height: 36px;
}

.zoom__value {
  min-width: 56px;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 599px) {
  .sheet-actions--placeholder {
    height: 44px;
  }

  .sheet-actions .q-btn {
    min-width: 44px;
    min-height: 44px;
  }

  .sheet-actions .zoom__value {
    padding-left: 4px;
    padding-right: 4px;
  }
}

/* At 320px only − and + fit; the percentage comes back on anything wider. */
@media (max-width: 359px) {
  .zoom .zoom__value {
    display: none;
  }
}
</style>
