<template>
  <q-page class="page-container-narrow">
    <header class="page-head">
      <h1 class="page-title">公報管理</h1>
      <q-btn class="btn-tinted" label="公開頁面" to="/gazette" unelevated />
    </header>

    <SignInPrompt v-if="currentReader === null" />
    <div v-else-if="refusal" class="sheet empty-state" role="alert">
      <q-icon :name="matLock" size="40px" />
      <h2>無法管理公報</h2>
      <p>{{ refusal }}</p>
      <q-btn class="btn-tinted q-mt-sm" label="再試一次" unelevated @click="load" />
    </div>
    <div v-else-if="!status" class="empty-state" role="status"><q-spinner aria-label="載入中" color="primary" size="32px" /></div>

    <template v-else>
      <section aria-labelledby="gazette-sending" class="surface block">
        <h2 id="gazette-sending" class="block__title">寄送</h2>
        <dl class="facts">
          <div>
            <dt>訂閱人數</dt>
            <dd>{{ status.subscribers.confirmed }}</dd>
          </div>
          <div>
            <dt>待確認</dt>
            <dd>{{ status.subscribers.pending }}</dd>
          </div>
          <div>
            <dt>今天已寄</dt>
            <dd>
              {{ status.sentToday }} <span class="facts__of">/ {{ status.dailyLimit }}</span>
            </dd>
          </div>
        </dl>
        <p v-if="status.paused" class="notice q-mb-md">
          <q-icon :name="matPauseCircle" size="20px" />
          寄送已暫停。到期的公報照常彙整並刊登，恢復後才會寄出。
        </p>
        <p class="field-note block__note">
          每天中午自動執行一次：每月一號彙整上個月並開始寄送。一天最多寄 {{ status.dailyLimit }} 封，名單較長時分幾天寄完。
        </p>
        <div class="block__actions">
          <q-btn
            :icon="status.paused ? matPlayArrow : matPause"
            :label="status.paused ? '恢復寄送' : '暫停寄送'"
            class="btn-tinted"
            unelevated
            @click="setPaused(!status.paused)"
          />
          <q-btn :icon="matSync" class="btn-tinted" label="立即執行" unelevated @click="run" />
        </div>
      </section>

      <section aria-labelledby="gazette-issues" class="surface block">
        <h2 id="gazette-issues" class="block__title">各期</h2>
        <ul class="rows issues">
          <li class="issue">
            <div class="issue__text">
              <span class="issue__name">{{ rocMonth(status.currentPeriod) }}號</span>
              <span class="issue__facts">本月尚未結束，下個月一號彙整</span>
            </div>
            <div class="issue__actions">
              <q-btn class="btn-tinted" label="預覽" unelevated @click="openPreview(status.currentPeriod)" />
              <q-btn class="btn-tinted" label="寄測試信給我" unelevated @click="sendTest(status.currentPeriod)" />
            </div>
          </li>
          <li v-for="issue of status.issues" :key="issue.period" class="issue">
            <div class="issue__text">
              <span class="issue__name">{{ rocMonth(issue.period) }}號</span>
              <span class="issue__facts">法規 {{ issue.laws }} 件、公文 {{ issue.documents }} 件</span>
              <span class="issue__facts">{{ deliveryText(issue) }}</span>
            </div>
            <div class="issue__actions">
              <q-btn :to="`/gazette/${issue.period}`" class="btn-tinted" label="檢視" unelevated />
              <q-btn class="btn-tinted" label="寄測試信給我" unelevated @click="sendTest(issue.period)" />
              <q-btn class="btn-tinted" label="重新彙整" unelevated @click="rebuild(issue.period)" />
            </div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="gazette-backfill" class="surface block">
        <h2 id="gazette-backfill" class="block__title">補建往期</h2>
        <p class="field-note block__note">依目前公開的資料彙整過去某個月份。補建的期別只刊登在網站上，不會寄給訂閱者。</p>
        <div class="backfill">
          <q-select v-model="backfill" :options="missingMonths" class="backfill__month" emit-value label="月份" map-options outlined />
          <q-btn class="btn-tinted" :disable="!backfill" label="預覽" unelevated @click="openPreview(backfill!)" />
          <q-btn :disable="!backfill" color="primary" label="建立" unelevated @click="build(backfill!)" />
        </div>
      </section>
    </template>

    <q-dialog v-model="previewOpen" :maximized="$q.screen.lt.sm">
      <div class="preview">
        <div class="preview__bar">
          <span class="text-weight-bold">預覽（尚未儲存）</span>
          <q-btn v-close-popup :icon="matClose" aria-label="關閉" flat round />
        </div>
        <div v-if="preview" class="preview__body gazette-mono">
          <GazetteMasthead :period="preview.period" />
          <GazetteIssueView v-if="preview.laws.length + preview.documents.length > 0" :issue="preview" prefix="preview" />
          <p v-else class="empty-state">這個月目前沒有可收錄的法規異動或公開公文。</p>
        </div>
      </div>
    </q-dialog>
  </q-page>
</template>

<script lang="ts" setup>
import { matClose, matLock, matPause, matPauseCircle, matPlayArrow, matSync } from '@quasar/extras/material-icons';
import { computed, ref, watch } from 'vue';
import GazetteIssueView from 'components/gazette/GazetteIssueView.vue';
import GazetteMasthead from 'components/gazette/GazetteMasthead.vue';
import SignInPrompt from 'components/SignInPrompt.vue';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { captureError } from 'boot/sentry.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { currentReader } from 'src/ts/auth.ts';
import { confirmAction } from 'src/ts/confirm.ts';
import { explainGazetteError } from 'src/ts/gazette-errors.ts';
import { rocMonth, shiftPeriod } from 'src/ts/gazette.ts';
import type { GazetteIssue } from 'src/ts/gazette.ts';
import { notifySuccess } from 'src/ts/utils.ts';
import { withLoading } from 'src/ts/with-loading.ts';

interface IssueStatus {
  period: string;
  laws: number;
  documents: number;
  delivery: { status: 'pending' | 'done' | 'empty'; sent: number; failed: number } | null;
}

interface Status {
  paused: boolean;
  subscribers: { confirmed: number; pending: number };
  sentToday: number;
  dailyLimit: number;
  currentPeriod: string;
  emailStart: string;
  issues: IssueStatus[];
}

/** How far back 補建往期 reaches. */
const BACKFILL_MONTHS = 60;

const status = ref<Status | null>(null);
const refusal = ref('');
const backfill = ref<string | null>(null);
const preview = ref<GazetteIssue | null>(null);
const previewOpen = ref(false);

async function manage<T>(action: string, period?: string): Promise<T> {
  const call = await useFunctionAsync('manageGazette');
  return (await call({ action, period })).data as T;
}

async function refresh() {
  status.value = await manage<Status>('status');
}

async function load() {
  refusal.value = '';
  try {
    await refresh();
  } catch (e) {
    const { message, report } = explainGazetteError(e, '讀取公報狀態失敗。');
    refusal.value = message;
    console.error(e);
    if (report) captureError(e, message);
  }
}

// Asked once it is known who is asking, and again when that changes.
watch(
  currentReader,
  (reader) => {
    status.value = null;
    if (reader) void load();
  },
  { immediate: true },
);

const missingMonths = computed(() => {
  if (!status.value) return [];
  const built = new Set(status.value.issues.map((i) => i.period));
  return Array.from({ length: BACKFILL_MONTHS }, (_, i) => shiftPeriod(status.value!.currentPeriod, -(i + 1)))
    .filter((period) => !built.has(period))
    .map((period) => ({ label: rocMonth(period), value: period }));
});

function deliveryText({ period, delivery }: IssueStatus) {
  if (!delivery) return period < status.value!.emailStart ? '僅刊登在網站，不寄送' : '沒有排入寄送';
  const failed = delivery.failed > 0 ? `，${delivery.failed} 封失敗` : '';
  return delivery.status === 'pending' ? `寄送中，已寄 ${delivery.sent} 封${failed}` : `已寄出 ${delivery.sent} 封${failed}`;
}

/** One action under the spinner; true when it went through. */
function perform(task: () => Promise<void>, failure: string) {
  return withLoading(task, failure, { explain: explainGazetteError });
}

async function setPaused(paused: boolean) {
  trackChoice('gazette_manage', paused ? 'pause' : 'resume');
  const ok = await perform(async () => {
    await manage(paused ? 'pause' : 'resume');
    await refresh();
  }, '變更失敗。');
  if (ok) notifySuccess(paused ? '已暫停寄送' : '已恢復寄送');
}

function run() {
  confirmAction(
    { title: '立即執行', message: '彙整到期但還沒建立的公報，並寄出排隊中的信。', ok: '執行' },
    () =>
      void (async () => {
        trackChoice('gazette_manage', 'run');
        let summary = '';
        const ok = await perform(async () => {
          const result = await manage<{ sent: number; failed: number; remaining: number; paused: boolean }>('run');
          summary = result.paused
            ? '寄送已暫停，沒有寄出任何信'
            : `寄出 ${result.sent} 封，失敗 ${result.failed} 封，還有 ${result.remaining} 人待寄`;
          await refresh();
        }, '執行失敗。');
        if (ok) notifySuccess(summary);
      })(),
  );
}

async function openPreview(period: string) {
  trackChoice('gazette_manage', 'preview');
  await perform(async () => {
    preview.value = await manage<GazetteIssue>('preview', period);
    previewOpen.value = true;
  }, '預覽失敗。');
}

async function sendTest(period: string) {
  trackChoice('gazette_manage', 'test');
  let to = '';
  const ok = await perform(async () => {
    to = (await manage<{ email: string }>('test', period)).email;
  }, '測試信寄送失敗。');
  if (ok) notifySuccess(`測試信已寄到 ${to}`);
}

async function build(period: string) {
  trackChoice('gazette_manage', 'build');
  const ok = await perform(async () => {
    await manage('build', period);
    backfill.value = null;
    await refresh();
  }, '建立失敗。');
  if (ok) notifySuccess(`${rocMonth(period)}號已刊登`);
}

function rebuild(period: string) {
  confirmAction(
    {
      title: '重新彙整',
      message: `以目前公開的資料覆蓋${rocMonth(period)}號的內容。已經寄出的信不受影響。`,
      ok: '重新彙整',
    },
    () => void build(period),
  );
}
</script>

<style scoped>
.block {
  padding: 18px 20px;
}

.block + .block {
  margin-top: 16px;
}

.block__title {
  margin: 0 0 12px;
  font-size: 1.15rem;
  font-weight: 700;
  line-height: 1.5;
  letter-spacing: 0;
}

/* Beats .field-note, which has no margin of its own and comes after the utility classes. */
.block__note {
  margin-bottom: 14px;
}

.block__actions,
.issue__actions,
.backfill {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 40px;
  margin: 0 0 14px;
}

.facts dt {
  color: var(--label-2);
  font-size: 0.875rem;
}

.facts dd {
  margin: 0;
  font-size: 1.6rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.facts__of {
  color: var(--label-2);
  font-size: 1rem;
  font-weight: 400;
}

.issues {
  margin: 0 -20px -18px;
}

.issue {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 12px 20px;
}

.issue__text {
  display: flex;
  flex-direction: column;
}

.issue__name {
  font-weight: 700;
}

.issue__facts {
  color: var(--label-2);
  font-size: 0.875rem;
}

.backfill__month {
  flex: 1 1 220px;
  max-width: 320px;
}

.preview {
  display: flex;
  flex-direction: column;
  width: min(820px, 94vw);
  max-width: 94vw !important;
  max-height: calc(100dvh - 48px);
  border-radius: 16px;
  background: var(--surface);
}

.preview__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px 8px 20px;
  border-bottom: 1px solid var(--separator);
}

.preview__body {
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 24px clamp(18px, 4vw, 40px) 32px;
}

.q-dialog__inner--maximized .preview {
  width: 100%;
  max-width: 100% !important;
  max-height: 100%;
  border-radius: 0;
}
</style>
