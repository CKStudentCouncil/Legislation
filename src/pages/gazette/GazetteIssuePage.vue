<template>
  <q-page class="page-container-narrow gazette-mono">
    <template v-if="!page?.issue">
      <div v-if="page || failed" class="sheet empty-state" role="status">
        <q-icon :name="failed ? matCloudOff : matSearchOff" size="40px" />
        <h2>{{ failed ? '讀不到這一期' : '沒有這一期公報' }}</h2>
        <p>{{ failed ? '請確認網路連線後再試一次。' : '這個月份沒有出刊。' }}</p>
        <q-btn v-if="failed" class="btn-tinted q-mt-sm" label="再試一次" unelevated @click="load" />
        <q-btn class="btn-ink q-mt-sm" label="看各期公報" to="/gazette" unelevated />
      </div>
      <div v-else aria-label="載入中" class="sheet" role="status">
        <q-skeleton class="q-mb-lg" type="text" width="55%" />
        <q-skeleton v-for="n of 8" :key="n" :width="n % 3 === 0 ? '60%' : '100%'" type="text" />
      </div>
    </template>

    <template v-else>
      <div class="sheet-actions no-print">
        <q-btn :icon="matChevronLeft" class="btn-tinted" label="各期公報" to="/gazette" unelevated />
        <q-space />
        <q-no-ssr>
          <q-btn :icon="matPrint" class="btn-tinted" label="列印" unelevated @click="printIssue" />
        </q-no-ssr>
      </div>

      <article ref="content" class="sheet official-font-when-printing">
        <GazetteMasthead :period="page.issue.period" />
        <GazetteIssueView :key="page.issue.period" :issue="page.issue" />
      </article>

      <nav v-if="page.previous || page.next" aria-label="前後期" class="pager no-print">
        <q-btn
          v-if="page.previous"
          :icon="matChevronLeft"
          :label="`上一期：${chineseMonth(page.previous)}號`"
          :to="`/gazette/${page.previous}`"
          class="btn-tinted"
          unelevated
          @click="trackChoice('gazette_action', 'previous')"
        />
        <q-space />
        <q-btn
          v-if="page.next"
          :icon-right="matChevronRight"
          :label="`下一期：${chineseMonth(page.next)}號`"
          :to="`/gazette/${page.next}`"
          class="btn-tinted"
          unelevated
          @click="trackChoice('gazette_action', 'next')"
        />
      </nav>

      <GazetteSubscribeForm class="subscribe-after" />
    </template>
  </q-page>
</template>

<script lang="ts" setup>
import { matChevronLeft, matChevronRight, matCloudOff, matPrint, matSearchOff } from '@quasar/extras/material-icons';
import { computed, onMounted, onServerPrefetch, ref, useSSRContext, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useMeta } from 'quasar';
import GazetteIssueView from 'components/gazette/GazetteIssueView.vue';
import GazetteMasthead from 'components/gazette/GazetteMasthead.vue';
import GazetteSubscribeForm from 'components/gazette/GazetteSubscribeForm.vue';
import { useGazetteStore } from 'stores/gazette.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { GAZETTE_SHORT_NAME, chineseMonth, issueSummary, rocMonth } from 'src/ts/gazette.ts';
import { usePrint } from 'src/ts/print.ts';
import { getMeta } from 'src/ts/text-utils.ts';

const route = useRoute();
const ssrContext = import.meta.env.QUASAR_SERVER ? useSSRContext() : null;
const store = useGazetteStore();
const period = computed(() => (route.params.period as string | undefined) ?? '');
// What the store holds for the month on screen: undefined-like (null) until it has been read.
const page = computed(() => store.getPage(period.value));
const failed = ref(false);
const content = ref();

async function load() {
  failed.value = false;
  const wanted = period.value;
  try {
    await store.loadPage(wanted);
  } catch (e) {
    if (wanted === period.value) failed.value = true;
    console.error(e);
  }
}

// 上一期 and 下一期 keep this page and change only the month.
onMounted(() => {
  void load();
  watch(period, (next) => {
    if (next) void load();
  });
});

const { handlePrint } = usePrint({
  content,
  documentTitle: () => `${GAZETTE_SHORT_NAME} ${period.value}`,
  pageStyle: '@page { margin: 0.5in !important; }',
});

function printIssue() {
  trackChoice('gazette_action', 'print');
  void handlePrint();
}

defineOptions({
  // For the server render only, as on the 公文 page.
  async preFetch({ store, currentRoute }) {
    if (!import.meta.env.QUASAR_SERVER) return;
    try {
      await useGazetteStore(store).loadPage(currentRoute.params.period as string);
    } catch (e) {
      console.error('Gazette issue loading failed', e);
    }
  },
});

onServerPrefetch(async () => {
  try {
    await store.loadPage(period.value);
    // A real 404 for a month with no issue, so that crawlers do not keep the empty page. A failed read is not a 404.
    if (!store.getPage(period.value)?.issue && ssrContext?.res) ssrContext.res.statusCode = 404;
  } catch (e) {
    console.error('Gazette issue loading failed', e);
  }
});

useMeta(() => {
  const issue = page.value?.issue;
  if (!issue) {
    const title = GAZETTE_SHORT_NAME;
    const missing = !!page.value;
    return { title, meta: missing ? { ...getMeta(title), robots: { name: 'robots', content: 'noindex, follow' } } : getMeta(title) };
  }
  const title = `${GAZETTE_SHORT_NAME} ${rocMonth(issue.period)}號`;
  return { title, meta: getMeta(title, issueSummary(issue)) };
});
</script>

<style scoped>
.pager {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 820px;
  margin: 16px auto 0;
}

.subscribe-after {
  max-width: 820px;
  margin: 24px auto 0;
}
</style>
