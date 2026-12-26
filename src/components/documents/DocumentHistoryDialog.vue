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
          <p v-else-if="rows.length === 0" class="field-note">尚無歷史紀錄。</p>
          <ul v-else class="surface rows">
            <li v-for="row in rows" :key="row.version.versionId">
              <button :aria-current="selected?.versionId === row.version.versionId || undefined" type="button" @click="selected = row.version">
                <span class="history__when">
                  <b>{{ formatTime(row.version.editedAt) }}</b>
                  <small>{{ editorName(row.version) }}</small>
                </span>
                <span :class="['tag', row.kind.class]">{{ row.kind.label }}</span>
                <span v-if="row.summary" class="history__what">{{ row.summary }}</span>
              </button>
            </li>
          </ul>
          <div v-if="!loading && nextBefore !== null" class="text-center q-pt-sm">
            <q-btn :disable="loadingMore" :loading="loadingMore" color="primary" flat label="載入更早的版本" no-caps @click="loadMore" />
          </div>
        </nav>
        <section class="history__view">
          <p v-if="!selected" class="field-note">請選擇一個版本。</p>
          <template v-else>
            <div class="history__bar">
              <q-btn-toggle
                v-model="view"
                :options="[
                  { label: '本次變更', value: 'changes' },
                  { label: '與目前版本比較', value: 'diff' },
                  { label: '預覽', value: 'preview' },
                ]"
                aria-label="檢視方式"
                class="segmented"
                no-caps
                unelevated
                @update:model-value="(value) => trackChoice('manage_history_view', value)"
              />
              <q-space />
              <q-btn
                v-if="canRevert"
                :disable="revertChanges?.length === 0"
                :icon="matRestore"
                class="btn-tinted"
                label="還原至此版本"
                no-caps
                unelevated
                @click="confirmRevert"
              />
            </div>
            <p v-if="canRevert && revertChanges?.length === 0" class="field-note">內容和目前版本相同，沒有可以還原的地方。</p>

            <template v-if="view === 'changes'">
              <template v-if="!follows(selected)">
                <p v-if="selected.snapshot.renamedFrom" class="notice">
                  公文字號由 {{ selected.snapshot.renamedFrom }} 改為 {{ numberOf(selected.snapshot) }}。找不到更改字號之前的版本紀錄。
                </p>
                <p v-else class="field-note">公文在這一版建立。</p>
                <DocumentVersionPreview :snapshot="selected.snapshot" />
              </template>
              <template v-else-if="selectedChanges">
                <DocumentChanges v-if="selectedChanges.length" :changes="selectedChanges" />
                <p v-else class="field-note">這一版沒有可以顯示的差異。</p>
              </template>
              <div v-else-if="nextBefore !== null" class="flex flex-center column q-gutter-sm q-pa-lg" role="status">
                <q-spinner v-if="loadingMore" aria-label="載入前一版中" color="primary" size="32px" />
                <q-btn v-else class="btn-tinted" label="載入前一版來比較" no-caps unelevated @click="loadMore" />
              </div>
              <template v-else>
                <p class="field-note">這是最早留下的紀錄，沒有更早的版本可以比較。</p>
                <DocumentVersionPreview :snapshot="selected.snapshot" />
              </template>
            </template>

            <template v-else-if="view === 'diff'">
              <p v-if="currentFailed" class="field-note" role="alert">讀不到目前版本，請關閉後再開一次。</p>
              <div v-else-if="!sinceChanges" class="flex flex-center q-pa-lg" role="status">
                <q-spinner aria-label="載入中" color="primary" size="32px" />
              </div>
              <p v-else-if="sinceChanges.length === 0" class="field-note">和目前版本相同。</p>
              <template v-else>
                <p class="field-note">從這一版到目前版本改了什麼。</p>
                <DocumentChanges :changes="sinceChanges" after-name="目前版本" before-name="此版本" />
              </template>
            </template>

            <DocumentVersionPreview v-else :snapshot="selected.snapshot" />
          </template>
        </section>
      </div>
    </q-card>
  </q-dialog>
</template>

<script lang="ts" setup>
import { formatDateTime } from 'src/ts/text-utils.ts';
import { matClose, matFullscreen, matFullscreenExit, matRestore } from '@quasar/extras/material-icons';
import { computed, ref, shallowRef, watch } from 'vue';
import { doc, getDoc } from 'firebase/firestore';
import { useFirestore } from 'vuefire';
import { useFunctionAsync } from 'src/boot/vuefire.ts';
import type * as models from 'src/ts/models.ts';
import DocumentChanges from 'components/documents/history/DocumentChanges.vue';
import DocumentVersionPreview from 'components/documents/history/DocumentVersionPreview.vue';
import { diffDocuments, revertedForm, summarizeChanges } from 'src/ts/document-history.ts';
import { formatDocumentId } from 'src/ts/shared-utils.ts';
import type { StoredDocument } from 'src/ts/document-history.ts';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { confirmAction } from 'src/ts/confirm.ts';
import { trackChoice } from 'src/ts/analytics.ts';

interface HistoryVersion {
  versionId: string;
  snapshot: StoredDocument;
  editedAt: Date | null;
  editedBy: models.DocumentEditor | null;
  changeType: 'create' | 'update' | 'revert';
  parentVersionId: string | null;
  // On the creation that a change of 公文字號 made: the number before it, when the server found the versions under that number to follow.
  renamedFrom?: string | null;
}

const props = defineProps<{
  modelValue: boolean;
  docId: string;
  canRevert: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const dialogModel = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const db = useFirestore();
const versions = shallowRef<HistoryVersion[]>([]);
// Where the next page of older versions starts, or null when the list is complete.
const nextBefore = ref<string | null>(null);
const selected = shallowRef<HistoryVersion | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
// The document as it is stored now, to compare a version with: read without the converter, so that it is in the same form as a snapshot.
const current = shallowRef<StoredDocument | null>(null);
const currentFailed = ref(false);
const view = ref<'changes' | 'diff' | 'preview'>('changes');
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

async function loadCurrent(mine: number) {
  current.value = null;
  currentFailed.value = false;
  try {
    const snapshot = await getDoc(doc(db, 'documents', props.docId));
    if (mine !== generation) return;
    current.value = snapshot.data() ?? null;
    currentFailed.value = current.value === null;
  } catch (e) {
    if (mine !== generation) return;
    currentFailed.value = true;
    notifyError('載入目前版本失敗', e);
  }
}

function show(page: Awaited<ReturnType<typeof fetchPage>>) {
  versions.value = page.versions;
  nextBefore.value = page.nextBefore;
  selected.value = versions.value[0] ?? null;
}

async function load() {
  const mine = ++generation;
  loading.value = true;
  loadingMore.value = false;
  void loadCurrent(mine);
  try {
    const page = await fetchPage(null);
    if (mine !== generation) return;
    show(page);
  } catch (e) {
    if (mine === generation) notifyError('載入歷史紀錄失敗', e);
  } finally {
    if (mine === generation) loading.value = false;
  }
}

// A restore's own entry is written by a trigger a moment after the call returns, so the list just read may not have it yet. It is read again,
// quietly, until it does.
async function awaitNewEntry(newestBefore: string | undefined) {
  const mine = generation;
  for (const wait of [1000, 2000, 4000]) {
    if (versions.value[0]?.versionId !== newestBefore) return;
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (mine !== generation || !props.modelValue) return;
    try {
      const page = await fetchPage(null);
      if (mine !== generation) return;
      if (page.versions[0]?.versionId !== newestBefore) show(page);
    } catch {
      // The restore itself has succeeded; opening the dialog again reads the list again.
      return;
    }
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

// Whether there is a version before this one: every one but a creation, and the creation a change of 公文字號 made when the trail goes on.
const follows = (v: HistoryVersion) => v.changeType !== 'create' || !!v.renamedFrom;
const numberOf = (snapshot: StoredDocument) =>
  formatDocumentId((snapshot.idPrefix as string | undefined) ?? '', (snapshot.idNumber as string | undefined) ?? '');

function kindOf(v: HistoryVersion): { label: string; class: string } {
  if (v.changeType === 'revert') return { label: '還原', class: 'tag--warn' };
  if (v.changeType !== 'create') return { label: '編輯', class: '' };
  // A change of 公文字號 is the creation of a document under the new one (see submitId on the manage page).
  return { label: v.renamedFrom || v.snapshot.renamedFrom ? '更改字號' : '建立', class: 'tag--accent' };
}

// Every version with what it changed: the difference from the one before it in the list. `changes` is undefined for a creation that follows
// nothing, and for the oldest version loaded, which has nothing here to be compared with.
const rows = computed(() =>
  versions.value.map((version, i) => {
    const older = versions.value[i + 1];
    const changes = follows(version) && older ? diffDocuments(older.snapshot, version.snapshot) : undefined;
    return { version, changes, kind: kindOf(version), summary: changes ? summarizeChanges(changes).join('、') : '' };
  }),
);
const selectedChanges = computed(() => rows.value.find((row) => row.version.versionId === selected.value?.versionId)?.changes);
const sinceChanges = computed(() => (selected.value && current.value ? diffDocuments(selected.value.snapshot, current.value) : undefined));
// What restoring the selected version would change, the owner and grants being left as they are. Undefined until the current version is here.
const revertChanges = computed(() =>
  selected.value && current.value ? diffDocuments(current.value, revertedForm(current.value, selected.value.snapshot)) : undefined,
);

// The oldest version on the list is compared with the first of the next page.
watch(
  () => [selected.value, view.value] as const,
  () => {
    const version = selected.value;
    if (view.value !== 'changes' || !version || !follows(version)) return;
    if (versions.value[versions.value.length - 1]?.versionId === version.versionId) void loadMore();
  },
);

function formatTime(d: Date | null): string {
  return d ? formatDateTime(d) : '未知時間';
}
function editorName(v: HistoryVersion): string {
  return v.editedBy?.name || v.editedBy?.email || '未知編輯者';
}
function toggleMaximized() {
  maximized.value = !maximized.value;
  trackChoice('manage_history_view', maximized.value ? 'maximize' : 'restore');
}

function confirmRevert() {
  const version = selected.value;
  if (!version) return;
  const changes = revertChanges.value ?? [];
  const published = changes.find((c) => c.key === 'published');
  const fields = summarizeChanges(changes)
    .filter((tag) => tag !== '發布' && tag !== '撤回')
    .join('、');
  let message = `把公文還原成 ${formatTime(version.editedAt)} 的版本？`;
  if (fields) message += `這些會改回當時的樣子：${fields}。`;
  if (published?.kind === 'value') {
    message += published.after === '草稿' ? '公文會變回草稿，公開頁面將無法檢視。' : '公文會回到已發布狀態，但不會寄出通知信。';
  }
  const oldNumber = numberOf(version.snapshot) !== props.docId;
  message += `目前的${oldNumber ? '公文字號和' : ''}權限設定會保留，歷史紀錄也不會刪除。`;
  confirmAction({ title: '還原版本', message, ok: '還原至此版本' }, () => void revert(version.versionId));
}

async function revert(versionId: string) {
  const newestBefore = versions.value[0]?.versionId;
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
  await awaitNewEntry(newestBefore);
}
</script>

<style lang="scss">
.history--window {
  width: min(1200px, 96vw);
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
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 2px 8px;
    width: 100%;
    padding: 10px 14px;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;

    &[aria-current] {
      background: var(--accent-tint);
    }
  }
}

.history__when {
  b,
  small {
    display: block;
  }

  b {
    font-variant-numeric: tabular-nums;
  }

  small {
    color: var(--label-2);
    overflow-wrap: anywhere;
  }
}

.history__what {
  grid-column: 1 / -1;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

.history__view {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;

  // The view scrolls, so its blocks keep their own heights.
  > * {
    flex: none;
  }

  > .notice {
    margin: 0;
  }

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
</style>
