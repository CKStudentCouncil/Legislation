<template>
  <q-page class="row items-center justify-evenly" padding>
    <div v-if="!doc">載入中...(或查無此公文)</div>
    <div v-else ref="content" class="official-font-when-printing" style="max-width: min(1170px, 97vw)">
      <h1 class="sr-only">{{ doc.subject }}</h1>
      <div>
        <q-no-ssr>
          <q-btn class="no-print" dense flat :icon="matPrint" size="20px" @click="handlePrint">
            <q-tooltip>列印</q-tooltip>
          </q-btn>
          <q-btn class="no-print" dense flat :icon="matShare" size="20px" @click="share">
            <q-tooltip>分享</q-tooltip>
          </q-btn>
          <q-btn class="no-print" dense flat :icon="matZoomIn" size="20px" @click="size += 10">
            <q-tooltip>放大</q-tooltip>
          </q-btn>
          <q-btn class="no-print" dense flat :icon="matZoomOut" size="20px" @click="size -= 10">
            <q-tooltip>縮小</q-tooltip>
          </q-btn>
          <q-btn v-if="lawsuitLink" class="no-print" dense flat :icon="matGavel" size="20px" :to="lawsuitLink" aria-label="歷審裁判">
            <q-tooltip>歷審裁判</q-tooltip>
          </q-btn>
        </q-no-ssr>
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
      </div>
    </div>
  </q-page>
</template>

<script lang="ts" setup>
import { matGavel, matPrint, matShare, matZoomIn, matZoomOut } from '@quasar/extras/material-icons';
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
import { copyDocLink } from 'src/ts/utils.ts';
import { getMeta, stripHtml } from 'src/ts/text-utils.ts';
import { errorCode } from 'src/ts/firebase-errors.ts';
import { documentJsonLd, ldJsonScript } from 'src/ts/structured-data.ts';
import { convertToChineseDay, isLawsuitKey } from 'src/ts/shared-utils.ts';

const route = useRoute();
const ssrContext = import.meta.env.QUASAR_SERVER ? useSSRContext() : null;
const doc = ref();
const content = ref();
const size = ref(100); // %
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

onMounted(() => {
  // In window switches do not trigger SSR
  useDocumentStore()
    .loadDocument(route.params.id as string)
    .then((d) => (doc.value = d))
    .catch((e) => console.error(e));
  event('view_document', {
    id: route.params.id!,
    subject: doc.value?.subject,
    type: doc.value?.type.translation,
  });
});

defineOptions({
  async preFetch({ store, currentRoute }) {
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
