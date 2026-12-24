<template>
  <q-dialog v-model="dialogModel" :maximized="maximized || $q.screen.lt.sm">
    <q-card :class="['form-dialog', 'history', { 'history--window': !maximized }]">
      <header class="form-dialog__head history__head">
        <h2>歷史版本</h2>
        <q-btn
          v-if="!$q.screen.lt.sm"
          :aria-label="maximized ? '退出全螢幕' : '全螢幕'"
          :icon="maximized ? matFullscreenExit : matFullscreen"
          dense
          flat
          round
          @click="toggleMaximized"
        >
          <q-tooltip>{{ maximized ? '退出全螢幕' : '全螢幕' }}</q-tooltip>
        </q-btn>
        <q-btn v-close-popup :icon="matClose" aria-label="關閉" dense flat round />
      </header>
      <div class="form-dialog__body history__body">
        <nav aria-label="版本清單" class="history__list">
          <div v-if="loading" class="flex flex-center q-pa-lg" role="status"><q-spinner aria-label="載入中" color="primary" size="32px" /></div>
          <p v-else-if="versions.length === 0" class="field-note">尚無歷史紀錄。</p>
          <ul v-else class="surface rows">
            <li v-for="v in versions" :key="v.versionId">
              <button :aria-current="selected?.versionId === v.versionId || undefined" type="button" @click="selected = v">
                <span>
                  <b>{{ formatTime(v.editedAt) }}</b>
                  <small>{{ v.editedBy?.name || v.editedBy?.email || '未知編輯者' }}</small>
                </span>
                <span :class="['tag', { 'tag--accent': v.changeType === 'create', 'tag--warn': v.changeType === 'revert' }]">
                  {{ changeLabel(v.changeType) }}
                </span>
              </button>
            </li>
          </ul>
          <div v-if="!loading && nextBefore !== null" class="text-center q-pt-sm">
            <q-btn :disable="loadingMore" :loading="loadingMore" color="primary" flat label="載入更早的版本" no-caps @click="loadMore" />
          </div>
        </nav>
        <section class="history__view">
          <div class="history__bar">
            <q-btn-toggle
              v-model="view"
              :options="[
                { label: '預覽', value: 'preview' },
                { label: '與目前版本比較', value: 'diff' },
              ]"
              aria-label="檢視方式"
              class="segmented"
              no-caps
              unelevated
              @update:model-value="(value) => trackChoice('manage_history_view', value)"
            />
            <q-space />
            <q-btn
              v-if="canRevert && selected"
              :icon="matRestore"
              class="btn-tinted"
              label="還原至此版本"
              no-caps
              unelevated
              @click="confirmRevert"
            />
          </div>
          <p v-if="!selected" class="field-note">請選擇一個版本。</p>
          <div v-else-if="view === 'preview' && selectedDoc" class="surface history__preview">
            <DocumentRenderer :doc="selectedDoc" />
          </div>
          <q-no-ssr v-else-if="view === 'diff'">
            <CodeDiff
              :context="5"
              :new-string="currentText"
              :old-string="selectedText"
              :output-format="$q.screen.lt.md ? 'line-by-line' : 'side-by-side'"
              :theme="Dark.isActive ? 'dark' : 'light'"
              diff-style="word"
              filename="此版本"
              language="plaintext"
              new-filename="目前版本"
            />
          </q-no-ssr>
        </section>
      </div>
    </q-card>
  </q-dialog>
</template>

<script lang="ts" setup>
import { formatDateTime } from 'src/ts/text-utils.ts';
import { matClose, matFullscreen, matFullscreenExit, matRestore } from '@quasar/extras/material-icons';
import { computed, ref, watch } from 'vue';
import { Dark } from 'quasar';
import { CodeDiff } from 'v-code-diff';
import { useFunctionAsync } from 'src/boot/vuefire.ts';
import { hydrateDocument } from 'src/ts/model-converters.ts';
import type * as models from 'src/ts/models.ts';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { confirmAction } from 'src/ts/confirm.ts';
import { trackChoice } from 'src/ts/analytics.ts';

interface HistoryVersion {
  versionId: string;
  snapshot: Record<string, any>;
  editedAt: Date | null;
  editedBy: models.DocumentEditor | null;
  changeType: 'create' | 'update' | 'revert';
  parentVersionId: string | null;
}

const props = defineProps<{
  modelValue: boolean;
  docId: string;
  currentDoc: models.Document;
  canRevert: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const dialogModel = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const versions = ref<HistoryVersion[]>([]);
// Where the next page of older versions starts, or null when the list is complete.
const nextBefore = ref<string | null>(null);
const selected = ref<HistoryVersion | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
const view = ref<'preview' | 'diff'>('preview');
const maximized = ref(false);

// Counts the loads of the list from its first page, so that older versions requested for a list that has been
// reloaded since (the dialog reopened, or a revert) are not appended to the new one.
let generation = 0;

// One page of the list, newest first, starting after the version that `before` names (the newest when it is null).
// Through the function, not a direct Firestore read: it returns only the entries of the document as it exists
// now and leaves out history left behind by an earlier document with the same ID. A page arrives as one JSON
// string (the callable codec cannot be trusted with the entries' contents), with timestamps as epoch
// milliseconds, and holds only as many entries as fit its size limit: nextBefore is the cursor for the older
// ones, or null when there are none.
async function fetchPage(before: string | null): Promise<{ versions: HistoryVersion[]; nextBefore: string | null }> {
  const fn = await useFunctionAsync('listDocumentHistory');
  const res = await fn(before === null ? { docId: props.docId } : { docId: props.docId, before });
  const data = res.data as { versions: string; nextBefore: string | null };
  const entries = JSON.parse(data.versions) as (Omit<HistoryVersion, 'editedAt'> & { editedAt: number | null })[];
  return {
    versions: entries.map((v) => ({ ...v, editedAt: typeof v.editedAt === 'number' ? new Date(v.editedAt) : null })),
    nextBefore: typeof data.nextBefore === 'string' ? data.nextBefore : null,
  };
}

async function load() {
  generation++;
  loading.value = true;
  loadingMore.value = false;
  try {
    const page = await fetchPage(null);
    versions.value = page.versions;
    nextBefore.value = page.nextBefore;
    selected.value = versions.value[0] ?? null;
  } catch (e) {
    notifyError('載入歷史紀錄失敗', e);
  } finally {
    loading.value = false;
  }
}

async function loadMore() {
  const before = nextBefore.value;
  if (before === null || loading.value || loadingMore.value) return;
  const mine = generation;
  loadingMore.value = true;
  try {
    const page = await fetchPage(before);
    if (mine !== generation) return;
    const merged = [...versions.value];
    const known = new Set(merged.map((v) => v.versionId));
    for (const v of page.versions) {
      if (!known.has(v.versionId)) {
        known.add(v.versionId);
        merged.push(v);
      }
    }
    versions.value = merged;
    nextBefore.value = page.nextBefore;
  } catch (e) {
    if (mine === generation) notifyError('載入歷史紀錄失敗', e);
  } finally {
    if (mine === generation) loadingMore.value = false;
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) void load();
  },
  { immediate: true },
);

// A snapshot has been through JSON on its way here, so a date is a Timestamp-like object, an ISO string or a number: any of them is read.
const readSnapshotDate = (t: any): Date | null => (t && typeof t.toMillis === 'function' ? new Date(t.toMillis()) : t ? new Date(t) : null);

// Rehydrate a stored firebase-format snapshot into a renderable Document: the same conversion the model converter makes of a document it reads.
function rehydrate(snap: Record<string, any>): models.Document {
  const d = hydrateDocument({ ...snap }, readSnapshotDate);
  d.attachments = snap.attachments ?? [];
  return d;
}

const selectedDoc = computed(() => (selected.value ? rehydrate(selected.value.snapshot) : null));

function htmlToText(html: string | undefined): string {
  return (html ?? '')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function docText(subject: string | undefined, content: string | undefined): string {
  return `主旨：${subject ?? ''}\n\n${htmlToText(content)}`;
}

const selectedText = computed(() => (selected.value ? docText(selected.value.snapshot.subject, selected.value.snapshot.content) : ''));
const currentText = computed(() => docText(props.currentDoc.subject, props.currentDoc.content));

function formatTime(d: Date | null): string {
  return d ? formatDateTime(d) : '未知時間';
}
function changeLabel(t: HistoryVersion['changeType']): string {
  return t === 'create' ? '建立' : t === 'revert' ? '還原' : '編輯';
}
function toggleMaximized() {
  maximized.value = !maximized.value;
  trackChoice('manage_history_view', maximized.value ? 'maximize' : 'restore');
}

function confirmRevert() {
  const version = selected.value;
  if (!version) return;
  confirmAction(
    {
      title: '還原版本',
      message: `把公文還原成 ${formatTime(version.editedAt)} 的內容？目前的權限設定會保留，也不會刪掉任何歷史紀錄。`,
      ok: '還原至此版本',
    },
    () => void revert(version.versionId),
  );
}

async function revert(versionId: string) {
  const reverted = await withLoading(
    async () => {
      const fn = await useFunctionAsync('revertDocument');
      await fn({ docId: props.docId, versionId });
    },
    '還原失敗',
    { message: '還原中…', explain: explainFunctionError },
  );
  if (!reverted) return;
  notifySuccess('已還原至所選版本');
  await load();
}
</script>

<style lang="scss">
.history--window {
  width: min(1300px, 96vw);
  max-width: 96vw !important;
  height: min(860px, calc(100dvh - 48px));
}

.history__head {
  display: flex;
  align-items: center;
  gap: 4px;

  h2 {
    flex: 1;
  }
}

// The list and the version beside it, each scrolling on its own; one above the other on a narrow screen.
.history__body {
  display: grid;
  grid-template-columns: minmax(230px, 300px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 16px;

  @media screen and (max-width: 1023px) {
    display: flex;
    flex-direction: column;
  }
}

.history__list {
  overflow-y: auto;

  @media screen and (max-width: 1023px) {
    flex: none;
    max-height: 30dvh;
  }

  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 10px 14px;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;

    b,
    small {
      display: block;
    }

    small {
      color: var(--label-2);
      overflow-wrap: anywhere;
    }

    &[aria-current] {
      background: var(--accent-tint);
    }
  }
}

.history__view {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow-y: auto;

  @media screen and (max-width: 1023px) {
    overflow: visible;
  }
}

.history__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.history__preview {
  padding: 20px clamp(14px, 3vw, 32px);
}
</style>
