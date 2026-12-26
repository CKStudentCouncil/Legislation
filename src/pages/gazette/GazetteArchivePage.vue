<template>
  <q-page class="page-container-narrow gazette-mono">
    <div class="sheet">
      <GazetteMasthead />
      <p class="lead">每月一號出刊，收錄上個月的法規異動與公開公文。</p>

      <GazetteSubscribeForm />

      <section aria-labelledby="gazette-archive" class="archive">
        <h2 id="gazette-archive" class="sr-only">各期公報</h2>

        <div v-if="failed" class="empty-state" role="status">
          <q-icon :name="matCloudOff" size="36px" />
          <p>讀不到公報列表，請確認網路連線。</p>
          <q-btn class="btn-tinted q-mt-sm" label="再試一次" unelevated @click="load" />
        </div>
        <div v-else-if="!archive" aria-label="載入中" role="status">
          <q-skeleton v-for="n of 4" :key="n" class="q-mb-md" height="44px" type="rect" />
        </div>
        <p v-else-if="archive.length === 0" class="empty-state">第一期還沒出刊。訂閱後，出刊當天就會寄給您。</p>
        <template v-else>
          <div v-for="year of years" :key="year.reign" class="year">
            <h3 class="year__title">第 {{ year.reign }} 屆</h3>
            <ul class="rows year__rows">
              <li v-for="issue of year.issues" :key="issue.period" class="row hover-row">
                <span aria-hidden="true" class="row__month">{{ chineseMonth(issue.period) }}</span>
                <span class="row__text">
                  <router-link :to="`/gazette/${issue.period}`" class="row-link row__name" @click="trackChoice('gazette_action', 'open')">
                    {{ rocMonth(issue.period) }}號
                  </router-link>
                  <span class="row__summary">{{ issueLabel(issue.period) }}</span>
                  <span class="row__summary">{{ issue.summary }}</span>
                </span>
                <q-icon :name="matChevronRight" aria-hidden="true" class="text-label-2" size="22px" />
              </li>
            </ul>
          </div>
        </template>
      </section>
    </div>
  </q-page>
</template>

<script lang="ts" setup>
import { matChevronRight, matCloudOff } from '@quasar/extras/material-icons';
import { computed, onMounted, onServerPrefetch, ref } from 'vue';
import { useMeta } from 'quasar';
import GazetteMasthead from 'components/gazette/GazetteMasthead.vue';
import GazetteSubscribeForm from 'components/gazette/GazetteSubscribeForm.vue';
import { useGazetteStore } from 'stores/gazette.ts';
import type { IssueListing } from 'stores/gazette.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { GAZETTE_NAME, GAZETTE_SHORT_NAME, chineseMonth, issueLabel, issueReign, rocMonth } from 'src/ts/gazette.ts';
import { getMeta } from 'src/ts/text-utils.ts';

const store = useGazetteStore();
const archive = computed(() => store.archive);
const failed = ref(false);

/** The issues by 屆, newest first. */
const years = computed(() => {
  const grouped: { reign: number; issues: IssueListing[] }[] = [];
  for (const issue of archive.value ?? []) {
    const reign = issueReign(issue.period);
    if (grouped.at(-1)?.reign !== reign) grouped.push({ reign, issues: [] });
    grouped.at(-1)!.issues.push(issue);
  }
  return grouped;
});

async function load() {
  failed.value = false;
  try {
    await store.loadArchive();
  } catch (e) {
    failed.value = true;
    console.error(e);
  }
}

onMounted(load);

defineOptions({
  // For the server render only: in the browser the page goes up at once and reads for itself.
  async preFetch({ store }) {
    if (!import.meta.env.QUASAR_SERVER) return;
    try {
      await useGazetteStore(store).loadArchive();
    } catch (e) {
      console.error('Gazette archive loading failed', e);
    }
  },
});

onServerPrefetch(async () => {
  try {
    await store.loadArchive();
  } catch (e) {
    console.error('Gazette archive loading failed', e);
  }
});

useMeta({
  title: GAZETTE_SHORT_NAME,
  meta: getMeta(GAZETTE_SHORT_NAME, `《${GAZETTE_NAME}》每月一號出刊，收錄法規異動、公告、命令與評議委員會文書，可免費訂閱電子郵件。`),
});
</script>

<style scoped>
.lead {
  margin: 16px 0 20px;
  line-height: 1.8;
}

.archive {
  margin-top: 32px;
}

.year + .year {
  margin-top: 24px;
}

.year__title {
  margin: 0;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--label);
  font-size: 1.2rem;
  font-weight: 700;
  line-height: 1.5;
  letter-spacing: 0.15em;
}

.row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 14px 8px;
}

.row__month {
  flex: 0 0 3.4em;
  color: var(--label);
  font-size: 1.5rem;
  font-weight: 700;
  line-height: 1.3;
}

.row__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.row__name {
  font-weight: 700;
}

.row__summary {
  color: var(--label-2);
  font-size: 0.875rem;
}
</style>
