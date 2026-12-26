<template>
  <q-page class="page-container page-container--wide draft-page" padding>
    <div v-if="legislation === undefined && !loadError" class="draft-page__wait">
      <q-spinner aria-label="載入中" color="primary" size="40px" />
    </div>
    <div v-else-if="!legislation" class="empty-state">
      <p>{{ loadError ? '無法載入法令。請檢查網路連線後重新整理。' : '找不到這部法令。' }}</p>
      <q-btn color="primary" label="回到法令列表" no-caps to="/legislation" unelevated />
    </div>

    <template v-else>
      <header class="draft-page__head no-print">
        <div>
          <router-link :to="`/legislation/${legislationId}`" class="draft-page__back">
            <q-icon :name="matChevronLeft" size="20px" />{{ legislation.name }}
          </router-link>
          <h1 class="page-title">起草修正</h1>
        </div>
        <div class="draft-page__actions">
          <q-btn :icon="matUpload" class="btn-tinted" label="匯入草案檔" no-caps unelevated @click="triggerImport" />
          <q-btn :icon="matLink" aria-label="複製本頁連結" class="btn-tinted" round unelevated @click="copyPageLink">
            <q-tooltip>複製本頁連結</q-tooltip>
          </q-btn>
        </div>
      </header>
      <input ref="fileInput" accept=".ckla" class="hidden" type="file" @change="onImportFile" />

      <!-- the drafts kept on this device -->
      <template v-if="screen === 'list'">
        <div v-if="!store.drafts.length" class="empty-state">
          <q-icon :name="matDescription" size="48px" />
          <p>目前沒有已儲存的草案。草案只存在這台裝置的瀏覽器裡。</p>
          <q-btn :icon="matAdd" color="primary" label="新增草案" no-caps unelevated @click="startNew" />
        </div>
        <template v-else>
          <div class="draft-page__list-head">
            <h2>這台裝置上的草案</h2>
            <q-btn :icon="matAdd" color="primary" label="新增草案" no-caps unelevated @click="startNew" />
          </div>
          <ul class="surface draft-list">
            <li v-for="draft of store.drafts" :key="draft.id">
              <div class="draft-list__what">
                <b>{{ draft.name }}</b>
                <small>
                  <span class="tag">{{ draft.amendmentType === 'partial' ? '部分修正' : '全文修正' }}</span>
                  最後修改 {{ formatDateTime(draft.updatedAt) }}
                </small>
              </div>
              <div class="draft-list__actions">
                <q-btn
                  :aria-label="`重新命名「${draft.name}」`"
                  :icon="matBorderColor"
                  color="primary"
                  dense
                  flat
                  round
                  @click="promptRename(draft.id, draft.name)"
                >
                  <q-tooltip>重新命名</q-tooltip>
                </q-btn>
                <q-btn
                  :aria-label="`刪除草案「${draft.name}」`"
                  :icon="matDelete"
                  color="negative"
                  dense
                  flat
                  round
                  @click="confirmDelete(draft.id, draft.name)"
                >
                  <q-tooltip>刪除草案</q-tooltip>
                </q-btn>
                <q-btn color="primary" label="繼續編輯" no-caps outline @click="openDraft(draft.id)" />
              </div>
            </li>
          </ul>
        </template>
      </template>

      <!-- one draft -->
      <template v-else>
        <div class="draft-page__bar no-print">
          <q-btn :icon="matArrowBack" color="primary" flat label="草案列表" no-caps @click="backToList" />
          <div class="draft-page__name">
            <b>{{ store.getActiveDraftName() }}</b>
            <q-btn
              :icon="matBorderColor"
              aria-label="重新命名草案"
              dense
              flat
              round
              size="sm"
              @click="promptRename(store.activeDraftId!, store.getActiveDraftName())"
            />
            <span class="tag">{{ store.amendmentType === 'partial' ? '部分修正' : '全文修正' }}</span>
          </div>
          <q-btn-toggle
            v-if="store.amendmentType === 'partial' && screen === 'edit'"
            :model-value="editor"
            :options="EDITORS"
            aria-label="編輯方式"
            class="segmented"
            no-caps
            unelevated
            @update:model-value="chooseEditor"
          />
        </div>

        <template v-if="screen === 'review'">
          <DraftSteps v-if="guided" :current="2" :reachable="2" @pick="stepFromReview" />
          <q-btn v-else :icon="matArrowBack" class="q-mb-sm no-print" color="primary" flat label="回去修改" no-caps @click="backToEditing()" />
          <DraftReview
            :legislation="legislation"
            @back="backToEditing()"
            @export="exportDraft"
            @fix="(id: string) => backToEditing(id)"
            @print="printDraft"
            @submit="goToSubmitPage"
          />
        </template>
        <DraftFullEditor v-else-if="store.amendmentType === 'full'" @export="exportDraft" @review="openReview" />
        <DraftGuidedEditor v-else-if="guided" :key="store.activeDraftId!" :focus="focus" @review="openReview" />
        <DraftPartialEditor v-else :key="`inplace-${store.activeDraftId}`" :focus="focus" @export="exportDraft" @review="openReview" />
      </template>
    </template>

    <!-- what 列印對照表 prints -->
    <div v-show="printing" class="draft-page__print">
      <div ref="printContent" class="official-font-when-printing bg-white text-black">
        <DraftAmendmentDiffPrint
          v-if="legislation && store.amendmentType"
          :amendment-type="store.amendmentType"
          :full-content="store.fullContent"
          :legislation="legislation"
          :partial-content="store.partialContent"
        />
      </div>
    </div>

    <NewDraftDialog v-model="newDialog" @create="createDraft" />
  </q-page>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Dialog, exportFile, useMeta } from 'quasar';
import { useDocument, useFirestore } from 'vuefire';
import { matAdd, matArrowBack, matBorderColor, matChevronLeft, matDelete, matDescription, matLink, matUpload } from '@quasar/extras/material-icons';
import { copyLink } from 'src/ts/utils.ts';
import { formatDateTime } from 'src/ts/text-utils.ts';
import { legislationDocument } from 'src/ts/model-converters.ts';
import { usePrint } from 'src/ts/print.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { refreshStatus, tidyContent } from 'src/ts/draft-changes.ts';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import type { AmendmentType, DraftImportPayload } from 'stores/draft-amendment.ts';
import DraftAmendmentDiffPrint from 'components/legislation/DraftAmendmentDiffPrint.vue';
import DraftFullEditor from 'components/legislation/draft/DraftFullEditor.vue';
import DraftGuidedEditor from 'components/legislation/draft/DraftGuidedEditor.vue';
import DraftPartialEditor from 'components/legislation/draft/DraftPartialEditor.vue';
import DraftReview from 'components/legislation/draft/DraftReview.vue';
import DraftSteps from 'components/legislation/draft/DraftSteps.vue';
import NewDraftDialog from 'components/legislation/draft/NewDraftDialog.vue';
import { editorOf, rememberEditor } from 'components/legislation/draft/editor-choice.ts';
import type { DraftEditor } from 'components/legislation/draft/editor-choice.ts';

const EDITORS = [
  { label: '就地修正', value: 'inplace' },
  { label: '分步引導', value: 'guided' },
];

const route = useRoute();
const router = useRouter();
const db = useFirestore();
const legislationId = computed(() => route.params.id as string);
const legislation = useDocument(computed(() => legislationDocument(legislationId.value, db)));
const { error: loadError } = legislation;
const store = useDraftAmendmentStore();

useMeta(() => ({ title: legislation.value ? `${legislation.value.name} 起草修正` : '起草修正' }));

const reviewing = ref(false);
const screen = computed<'list' | 'edit' | 'review'>(() => (!store.activeDraftId ? 'list' : reviewing.value ? 'review' : 'edit'));
watch(screen, (next) => trackChoice('draft_screen', next));

const editor = ref<DraftEditor>('inplace');
const guided = computed(() => store.amendmentType === 'partial' && editor.value === 'guided');
/** An item the editor should open on, when the review sends the drafter back to it. */
const focus = ref<string | undefined>(undefined);

function enter() {
  reviewing.value = false;
  focus.value = undefined;
  editor.value = store.activeDraftId ? editorOf(store.activeDraftId) : 'inplace';
}

// Holds pending import data when redirecting to a different legislation
const pendingImportData = ref<DraftImportPayload | null>(null);

// Setup drafts on load or route parameter change
watch(
  legislationId,
  (id) => {
    if (!id) return;
    // coming back from the submit page, the reader is still on the draft they left
    const previous = store.activeDraftId;
    store.loadDrafts(id);
    if (previous) store.selectDraft(previous);
    enter();

    const pendingImport = window.sessionStorage.getItem('pendingImport');
    if (pendingImport) {
      window.sessionStorage.removeItem('pendingImport');
      try {
        const data = JSON.parse(pendingImport);
        if (data.legislationId === id) {
          // Store for when legislation data is ready
          pendingImportData.value = data;
        } else {
          Dialog.create({ title: '匯入失敗', message: '嘗試自動匯入草案時發生法規 ID 不一致的問題。' });
        }
      } catch (e) {
        console.error('Failed to parse pending import', e);
      }
    }
  },
  { immediate: true },
);

// Once legislation data arrives, process the pending import
watch(legislation, (newLegislation) => {
  if (pendingImportData.value && newLegislation && legislationId.value === pendingImportData.value.legislationId) {
    const data = pendingImportData.value;
    pendingImportData.value = null;
    processImportData(data);
  }
});

// Sync originalContent from live Firestore data to avoid stale clause text
watch(
  [legislation, () => store.activeDraftId],
  ([newLegislation, newDraftId]) => {
    if (!newDraftId || !newLegislation || store.amendmentType !== 'partial') return;
    store.syncPartialContentWithLive(newLegislation.content);
  },
  { immediate: true },
);

// Watcher to auto-save to local storage whenever there are modifications
watch(
  () => [store.amendmentType, store.partialContent, store.fullContent],
  () => {
    if (store.activeDraftId) store.saveActiveDraft(legislationId.value);
  },
  { deep: true },
);

const newDialog = ref(false);
function startNew() {
  trackChoice('draft_action', 'new');
  newDialog.value = true;
}

function createDraft(draft: { name: string; type: AmendmentType; editor: DraftEditor }) {
  trackChoice('draft_type', draft.type);
  if (draft.type === 'partial') trackChoice('draft_editor', draft.editor);
  store.createDraftFromLegislation(legislationId.value, draft.name, draft.type, legislation.value?.content ?? []);
  rememberEditor(store.activeDraftId!, draft.editor);
  enter();
}

function openDraft(id: string) {
  trackChoice('draft_action', 'open');
  store.selectDraft(id);
  enter();
}

function backToList() {
  store.quitDraft();
  enter();
}

function chooseEditor(next: DraftEditor) {
  trackChoice('draft_editor', next);
  editor.value = next;
  focus.value = undefined;
  rememberEditor(store.activeDraftId!, next);
}

// Everything is put in order before it is read as a whole: what was typed is tidied and each item's status settled.
function settle() {
  if (store.amendmentType !== 'partial') return;
  for (const item of store.partialContent) {
    tidyContent(item.current, item.originalContent);
    refreshStatus(item);
  }
}

function openReview() {
  settle();
  reviewing.value = true;
  window.scrollTo({ top: 0 });
}

function backToEditing(id?: string) {
  focus.value = id;
  reviewing.value = false;
}

function stepFromReview(step: number) {
  if (step === 2) return;
  // step 1 starts on the first change; step 0 is the choosing, where the guided editor starts anyway
  backToEditing(step === 1 ? store.partialContent.find((item) => item.status !== 'unchanged')?.id : undefined);
}

function goToSubmitPage() {
  trackChoice('draft_action', 'submit');
  settle();
  void router.push(`/legislation/${legislationId.value}/amendment/submit`);
}

function copyPageLink() {
  trackChoice('draft_action', 'copy_link');
  copyLink();
}

const printing = ref(false);
const printContent = ref<HTMLElement | null>(null);
const { handlePrint } = usePrint({
  content: printContent,
  documentTitle: () => `${legislation.value?.name || '草案'}_${store.getActiveDraftName()}`,
  pageStyle: '@page { margin: 2cm !important; }',
  onBeforePrint: () => (printing.value = true),
  onAfterPrint: () => (printing.value = false),
});
function printDraft() {
  trackChoice('draft_action', 'print');
  void handlePrint();
}

const fileInput = ref<HTMLInputElement | null>(null);
function triggerImport() {
  trackChoice('draft_action', 'import');
  fileInput.value?.click();
}

function processImportData(data: DraftImportPayload) {
  try {
    const importResult = store.importDraftPayload(legislationId.value, data, legislation.value?.content || []);

    if (importResult.status === 'redirect') {
      Dialog.create({
        title: '匯入轉向',
        message: '此草案檔屬於另一部法規（ID: ' + importResult.legislationId + '）。即將為您重新導向至該法規的草案編輯頁面並自動匯入...',
      }).onOk(() => {
        window.sessionStorage.setItem('pendingImport', JSON.stringify(data));
        void router.push(`/legislation/${importResult.legislationId}/amendment`);
      });
      return;
    }

    enter();
    Dialog.create({ title: '匯入成功', message: `已成功匯入草案「${importResult.name}」！` });

    if (fileInput.value) fileInput.value.value = '';
  } catch (err: any) {
    console.error(err);

    let message = '無法解析草案檔案內容，格式可能不正確或已毀損。';
    if (err instanceof Error && err.message === 'Unsupported draft version') {
      message = '不支援此草案版本，請確認檔案來源或聯絡系統管理員。';
    }

    Dialog.create({ title: '匯入失敗', message });
    if (fileInput.value) fileInput.value.value = '';
  }
}

function onImportFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target?.result as string);
      processImportData(data);
    } catch (err: any) {
      console.error(err);
      Dialog.create({ title: '匯入失敗', message: '無法解析草案檔案內容，格式可能不正確或已毀損。' });
      if (fileInput.value) fileInput.value.value = '';
    }
  };
  reader.readAsText(file);
}

function promptRename(id: string, currentName: string) {
  Dialog.create({
    title: '重新命名',
    message: '草案名稱：',
    prompt: { model: currentName, type: 'text' },
    cancel: true,
    persistent: true,
  }).onOk((newName: string) => {
    if (newName && newName.trim() !== '') {
      trackChoice('draft_action', 'rename');
      store.renameDraft(legislationId.value, id, newName.trim());
    }
  });
}

function confirmDelete(id: string, name: string) {
  Dialog.create({
    title: '刪除草案',
    message: `確定要刪除「${name}」嗎？刪除後無法復原。`,
    cancel: true,
  }).onOk(() => {
    trackChoice('draft_action', 'delete');
    store.deleteDraft(legislationId.value, id);
  });
}

function exportDraft() {
  trackChoice('draft_action', 'export');
  settle();
  const data = JSON.stringify(store.buildActiveDraftExportPayload(legislationId.value), null, 2);
  const ok = exportFile(`${legislation.value?.name || '草案'}_${store.getActiveDraftName()}.ckla`, data);
  if (ok !== true) Dialog.create({ message: '草案匯出失敗。' });
}
</script>

<style lang="scss">
.draft-page {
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
    gap: 8px;
  }

  &__list-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;

    h2 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 700;
      line-height: 1.5;
    }
  }

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-bottom: 14px;

    > .segmented {
      margin-left: auto;
    }
  }

  &__name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  // off the screen until it is printed
  &__print {
    position: absolute;
    top: -9999px;
    left: -9999px;
    width: 100%;
  }
}

.draft-list {
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    padding: 14px 20px;

    & + li {
      border-top: 1px solid var(--separator);
    }
  }

  &__what {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;

    b {
      font-size: 1.05rem;
      overflow-wrap: anywhere;
    }

    small {
      color: var(--label-2);
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
  }
}
</style>
