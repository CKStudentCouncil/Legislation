<template>
  <q-page class="page-container page-container--wide compare-page" padding>
    <div v-if="legislation === undefined && !loadError" class="compare-page__wait">
      <q-spinner aria-label="載入中" color="primary" size="40px" />
    </div>

    <div v-else-if="!legislation" class="empty-state">
      <p>{{ loadError ? '無法載入法令。請檢查網路連線後重新整理。' : '找不到這部法令。' }}</p>
      <q-btn color="primary" label="回到法令列表" no-caps to="/legislation" unelevated />
    </div>

    <template v-else>
      <header class="compare-page__head no-print">
        <div>
          <router-link :to="`/legislation/${legislationId}`" class="compare-page__back">
            <q-icon :name="matChevronLeft" size="20px" />{{ legislation.name }}
          </router-link>
          <h1 class="page-title">版本比較</h1>
        </div>
        <div v-if="comparable" class="compare-page__actions">
          <q-btn :icon="matLink" class="btn-tinted" label="複製比較連結" no-caps unelevated @click="copyComparison" />
          <q-btn
            :disable="!ready"
            :icon="matPrint"
            class="btn-tinted"
            :label="view === 'table' ? '列印對照表' : '列印'"
            no-caps
            unelevated
            @click="print"
          />
        </div>
      </header>

      <div v-if="!comparable" class="empty-state">
        <p>本法還沒有存下全文的版本，無法比較。</p>
        <q-btn :to="`/legislation/${legislationId}`" color="primary" label="回到法令" no-caps unelevated />
      </div>

      <template v-else>
        <div class="compare-page__bar no-print">
          <q-btn-toggle
            :model-value="view"
            :options="VIEWS"
            aria-label="檢視方式"
            class="segmented"
            no-caps
            unelevated
            @update:model-value="chooseView"
          />
          <div v-if="view !== 'history'" class="compare-page__pickers">
            <q-select
              :model-value="chosen.from ?? null"
              :options="fromOptions"
              class="compare-page__picker"
              dense
              emit-value
              label="從"
              map-options
              options-dense
              outlined
              @update:model-value="(id: string) => pickVersion('from', id)"
            />
            <span aria-hidden="true">→</span>
            <q-select
              :model-value="chosen.to"
              :options="toOptions"
              class="compare-page__picker"
              dense
              emit-value
              label="到"
              map-options
              options-dense
              outlined
              @update:model-value="(id: string) => pickVersion('to', id)"
            />
          </div>
        </div>

        <p v-if="missing.size" class="notice no-print">有 {{ missing.size }} 個版本的全文找不到，已略過。</p>
        <p v-if="view !== 'history' && !chosen.from" class="notice no-print">找不到更早版本的內容快照，以下差異以空白版本為基準。</p>

        <div v-if="failed" class="empty-state">
          <p>無法載入條文版本。請檢查網路連線後再試一次。</p>
          <q-btn color="primary" label="重新載入" no-caps unelevated @click="load" />
        </div>
        <div v-else-if="!ready" class="compare-page__wait">
          <q-spinner aria-label="載入條文版本中" color="primary" size="40px" />
        </div>
        <div v-else ref="printRoot" class="official-font-when-printing">
          <div class="print-only compare-page__print-title">
            <h1>{{ legislation.name }}{{ view === 'table' ? ' 修正條文對照表' : view === 'history' ? ' 條文沿革' : '' }}</h1>
            <p v-if="view !== 'history'">{{ fromLabel }} → {{ toLabel }}</p>
          </div>

          <CompareTable
            v-if="view === 'table'"
            v-model:scope="scope"
            :brief="brief"
            :entries="entries"
            :from-label="fromLabel"
            :printing="printing"
            :to-label="toLabel"
          />
          <CompareRedline
            v-else-if="view === 'redline'"
            v-model:marks="marks"
            :between="between"
            :entries="entries"
            :from-label="fromLabel"
            :law-name="legislation.name"
            :printing="printing"
            :to-label="toLabel"
          />
          <CompareTimeline
            v-else
            :article="query('article')"
            :contents="allContents"
            :from="query('from')"
            :history="legislation.history"
            :printing="printing"
            :to="query('to')"
            :versions="versions"
            @select="(choice) => show(choice)"
            @whole="(choice) => show({ ...choice, view: 'table' })"
          />
        </div>
      </template>
    </template>
  </q-page>
</template>

<script setup lang="ts">
import { computed, ref, shallowReactive, watch } from 'vue';
import { useMeta, useQuasar } from 'quasar';
import { useRoute, useRouter } from 'vue-router';
import { useDocument, useFirestore } from 'vuefire';
import { doc, getDoc } from 'firebase/firestore';
import { matChevronLeft, matLink, matPrint } from '@quasar/extras/material-icons';
import { legislationDocument } from 'src/ts/model-converters.ts';
import { convertContentFromFirebase } from 'src/ts/models.ts';
import type { LegislationContent } from 'src/ts/models.ts';
import { chooseVersions, compareContent, CURRENT, versionsOf } from 'src/ts/legislation-compare.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { copyText, notifyError } from 'src/ts/utils.ts';
import { formatDate } from 'src/ts/text-utils.ts';
import { usePrint } from 'src/ts/print.ts';
import CompareRedline from 'components/legislation/compare/CompareRedline.vue';
import CompareTable from 'components/legislation/compare/CompareTable.vue';
import CompareTimeline from 'components/legislation/compare/CompareTimeline.vue';

type View = 'table' | 'redline' | 'history';
const VIEWS = [
  { label: '對照表', value: 'table' },
  { label: '紅線本', value: 'redline' },
  { label: '條文年表', value: 'history' },
];

const $q = useQuasar();
const route = useRoute();
const router = useRouter();
const db = useFirestore();
const legislationId = computed(() => route.params.id as string);
const legislation = useDocument(computed(() => legislationDocument(legislationId.value, db)));
const { error: loadError } = legislation;

useMeta(() => ({ title: legislation.value ? `${legislation.value.name} 版本比較` : '版本比較' }));

// The address says what is shown, so that a comparison can be linked to and the back button works.
const query = (name: string) => {
  const value = route.query[name];
  return typeof value === 'string' ? value : undefined;
};
function show(changes: { view?: View; from?: string | undefined; to?: string | undefined; article?: string | undefined }) {
  const next: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...route.query, ...changes })) if (typeof value === 'string') next[name] = value;
  // choosing another article starts from its own latest change
  if ('article' in changes && !('from' in changes)) delete next.from;
  if ('article' in changes && !('to' in changes)) delete next.to;
  void router.replace({ query: next });
}

const view = computed<View>(() => {
  const asked = query('view');
  if (VIEWS.some((v) => v.value === asked)) return asked as View;
  return $q.screen.lt.md ? 'redline' : 'table';
});

// null: the snapshot an amendment points at does not exist
const snapshots = shallowReactive(new Map<string, LegislationContent[] | null>());
watch(legislationId, () => snapshots.clear());
const missing = computed(() => new Set([...snapshots].filter(([, content]) => content === null).map(([id]) => id)));
const versions = computed(() => versionsOf(legislation.value?.history ?? []).filter((v) => !missing.value.has(v.id)));
const comparable = computed(() => versionsOf(legislation.value?.history ?? []).length > 1);

const positionOf = (id: string | undefined) => versions.value.findIndex((v) => v.id === id);
const chosen = computed(() => {
  const { from, to } = chooseVersions(versions.value, query('from'), query('to'));
  // always read from the older to the newer
  return from !== undefined && positionOf(from) > positionOf(to) ? { from: to, to: from } : { from, to };
});

const needed = computed(() => {
  if (!comparable.value) return [];
  const ids = view.value === 'history' ? versions.value.map((v) => v.id) : [chosen.value.from, chosen.value.to];
  return ids.filter((id): id is string => id !== undefined && id !== CURRENT);
});
const ready = computed(() => needed.value.every((id) => snapshots.has(id)));

const failed = ref(false);
async function load() {
  failed.value = false;
  try {
    await Promise.all(
      needed.value
        .filter((id) => !snapshots.has(id))
        .map(async (id) => {
          const snapshot = await getDoc(doc(db, 'legislation', legislationId.value, 'historyContent', id));
          const content = snapshot.exists() ? (snapshot.data().content as unknown[]).map(convertContentFromFirebase) : null;
          snapshots.set(id, content && content.sort((a, b) => a.index - b.index));
        }),
    );
  } catch (e) {
    failed.value = true;
    notifyError('無法載入條文版本', e);
  }
}
watch(() => needed.value.join(' '), load, { immediate: true });

const contentOf = (id: string | undefined): LegislationContent[] =>
  id === CURRENT ? (legislation.value?.content ?? []) : (id && snapshots.get(id)) || [];
const entries = computed(() => compareContent(contentOf(chosen.value.from), contentOf(chosen.value.to)));
const allContents = computed(() => versions.value.map((v) => contentOf(v.id)));

function labelOf(id: string | undefined) {
  if (id === CURRENT) return '現行條文';
  const version = versions.value.find((v) => v.id === id);
  return version ? `${formatDate(version.date)} 版` : '（無更早版本）';
}
const fromLabel = computed(() => labelOf(chosen.value.from));
const toLabel = computed(() => labelOf(chosen.value.to));

const optionOf = (v: (typeof versions.value)[number]) => ({
  value: v.id,
  label: v.id === CURRENT ? '現行條文' : `${formatDate(v.date)} 版\u3000${v.brief}`,
});
// newest first, and only what keeps the pair in order
const fromOptions = computed(() => versions.value.slice(0, positionOf(chosen.value.to)).map(optionOf).reverse());
const toOptions = computed(() =>
  versions.value
    .slice(positionOf(chosen.value.from) + 1)
    .map(optionOf)
    .reverse(),
);

/** The amendments made after the older version, up to the newer one. */
const between = computed(() => {
  const dateOf = (id: string | undefined) => versions.value.find((v) => v.id === id)?.date?.valueOf();
  const after = dateOf(chosen.value.from) ?? -Infinity;
  const until = dateOf(chosen.value.to) ?? Infinity;
  return (legislation.value?.history ?? [])
    .filter((h) => h.amendedAt.valueOf() > after && h.amendedAt.valueOf() <= until)
    .sort((a, b) => a.amendedAt.valueOf() - b.amendedAt.valueOf())
    .map((h) => ({ date: h.amendedAt, brief: h.brief }));
});
const brief = computed(() => (between.value.length > 1 ? `其間修正 ${between.value.length} 次` : (between.value[0]?.brief ?? '')));

const scope = ref<'changed' | 'all'>('changed');
const marks = ref<'marks' | 'new' | 'old'>('marks');

function chooseView(next: View) {
  trackChoice('compare_view', next);
  // the timeline reads from and to as two points of one article, which are not what the whole law was being compared at
  show(next === 'history' ? { view: next, from: undefined, to: undefined } : { view: next });
}

function pickVersion(side: 'from' | 'to', id: string) {
  trackChoice(side === 'from' ? 'compare_from' : 'compare_to', id);
  show({ ...chosen.value, [side]: id });
}

function copyComparison() {
  trackChoice('compare_action', 'copy_link');
  // spell out what is shown, so the link keeps showing it after the law is amended again
  const shown = view.value === 'history' ? {} : chosen.value;
  const path = router.resolve({ query: { ...route.query, view: view.value, ...shown } }).href;
  void copyText(window.location.origin + path);
}

const printRoot = ref<HTMLElement | null>(null);
const printing = ref(false);
const { handlePrint } = usePrint({
  content: printRoot,
  documentTitle: () => `${legislation.value?.name ?? ''} 版本比較`,
  pageStyle: '@page { margin: 1.6cm !important; }',
  onBeforePrint: () => (printing.value = true),
  onAfterPrint: () => (printing.value = false),
});
function print() {
  trackChoice('compare_action', 'print');
  void handlePrint();
}
</script>

<style lang="scss">
.compare-page {
  &__wait {
    display: flex;
    justify-content: center;
    padding: 64px 0;
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;

    .page-title {
      margin: 0;
    }
  }

  &__back {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 32px;
    color: var(--accent);
    font-size: 0.9rem;
    text-decoration: none;

    @media (pointer: coarse) {
      min-height: 44px;
    }
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
  }

  &__pickers {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  &__picker {
    width: 230px;

    // the brief after the date gives way first
    .q-field__native > span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  @media screen and (max-width: 599px) {
    &__bar > .segmented {
      display: flex;
      width: 100%;

      > .q-btn {
        flex: 1;
      }
    }

    &__pickers,
    &__picker {
      width: 100%;
      min-width: 0;
    }
  }

  &__print-title {
    text-align: center;

    h1 {
      margin: 0;
      font-size: 16pt;
      font-weight: 700;
      line-height: 1.5;
    }

    p {
      margin: 0 0 8pt;
      font-size: 11pt;
    }
  }
}
</style>
