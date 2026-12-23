<template>
  <q-page class="page-container">
    <div v-if="!legislation" class="sheet empty-state" role="status">
      <template v-if="legislationPending">
        <q-spinner color="primary" size="32px" />
        <p>載入中</p>
      </template>
      <template v-else>
        <q-icon :name="matSearchOff" size="40px" />
        <h2>查無此法</h2>
        <q-btn class="q-mt-sm" color="primary" label="回到法令列表" to="/manage/legislation" unelevated />
      </template>
    </div>
    <article v-else class="sheet">
      <div class="law-edit__head">
        <span class="tag tag--warn">編輯中</span>
        <h1 class="law-edit__title">{{ legislation.name }}</h1>
        <div class="law-edit__actions">
          <q-btn :icon="matEdit" class="btn-tinted" label="編輯資訊" unelevated @click="edit()" />
          <q-btn :icon="matLink" class="btn-tinted" label="複製連結" unelevated @click="copyLink()" />
          <q-btn :icon="matOpenInNew" :to="`/legislation/${route.params.id}`" color="primary" flat label="檢視公開頁面" />
          <q-space />
          <q-btn :icon="matDelete" color="negative" flat label="刪除法令" @click="remove()" />
        </div>
      </div>
      <p v-if="legislation.preface">{{ legislation.preface }}</p>
      <div class="law-edit__section">
        <h2>立法沿革</h2>
        <q-btn :icon="matAdd" color="primary" flat label="新增立法沿革" @click="addHistory" />
      </div>
      <table class="law-edit__history">
        <tr v-for="history of legislation.history.sort((a, b) => a.amendedAt.valueOf() - b.amendedAt.valueOf())" :key="history.amendedAt.valueOf()">
          <th>{{ formatDate(history.amendedAt) }}</th>
          <th>{{ history.brief }}</th>
          <th class="law-edit__row-tools no-print">
            <q-btn :icon="matEdit" aria-label="編輯此筆沿革" dense flat round size="sm" @click="editHistory(history)" />
            <q-btn :icon="matDelete" aria-label="刪除此筆沿革" color="negative" dense flat round size="sm" @click="removeHistory(history)" />
          </th>
        </tr>
      </table>
      <div class="law-edit__section">
        <h2>條文</h2>
        <q-toggle
          v-model="draggable.content"
          label="拖曳排序"
          @update:model-value="(on) => trackChoice('manage_reorder', on ? 'law_on' : 'law_off')"
        />
        <q-btn :icon="matAdd" color="primary" label="新增內容" unelevated @click="addContent()" />
      </div>
      <VueDraggable
        ref="el"
        v-model="legislation.content"
        :disabled="!draggable.content"
        :style="draggable.content ? 'cursor: move' : ''"
        class="q-gutter-md"
        @update="rearrange"
      >
        <div v-for="(content, position) of legislation.content" :id="content.index.toString()" :key="position" class="row">
          <q-icon v-if="draggable.content" class="col self-center q-mr-sm" :name="matDragIndicator" style="max-width: 10px">
            <q-tooltip>拖曳以重新排序</q-tooltip>
          </q-icon>
          <LegislationContent :content="content" class="col" />
          <div class="law-edit__tools">
            <q-btn :icon="matDownloading" aria-label="向下新增一項內容" dense flat round size="sm" @click="addContent(position)">
              <q-tooltip>向下新增一項內容</q-tooltip>
            </q-btn>
            <q-btn :icon="matEdit" aria-label="編輯這項內容" dense flat round size="sm" @click="editContent(content, position)">
              <q-tooltip>編輯</q-tooltip>
            </q-btn>
            <q-btn :icon="matDelete" aria-label="刪除這項內容" color="negative" dense flat round size="sm" @click="removeContent(position)">
              <q-tooltip>刪除</q-tooltip>
            </q-btn>
          </div>
        </div>
      </VueDraggable>
      <div>
        <div class="law-edit__section">
          <h2>附帶決議</h2>
          <q-btn :icon="matAdd" color="primary" flat label="新增項目" @click="addAddendum" />
        </div>
        <div
          v-for="addendum of legislation.addendum?.sort((a, b) => a.createdAt.valueOf() - b.createdAt.valueOf())"
          :key="addendum.createdAt.valueOf()"
        >
          <LegislationAddendum :addendum="addendum" editable @edit="editAddendum" @remove="removeAddendum" />
        </div>
      </div>
      <div>
        <div class="law-edit__section">
          <h2>附件</h2>
        </div>
        <AttachmentListEditor
          ref="attachmentEditor"
          v-model="legislation.attachments"
          add-label="新增附件"
          default-draggable
          :filename-prefix="legislation?.name + '_附件_'"
          @add="addAttachment"
          @replace="replaceAttachment"
          @remove="removeAttachment"
          @reorder="rearrangeAttachment"
        />
      </div>
    </article>
  </q-page>
  <q-dialog :model-value="contentAction != null" persistent>
    <q-card class="dialog-lg">
      <q-card-section>
        <q-select
          v-model="targetContent.type"
          :option-label="(o) => o.translation + (o.firebase == ContentType.SpecialClause.firebase ? ' (訴訟典)' : '')"
          :options="Object.values(models.ContentType.VALUES)"
          label="類型"
          @update:model-value="generateTitle"
        />
        <q-input v-model="targetContent.title" label="標題" />
        <q-input v-model="targetContent.subtitle" :disable="targetContent.deleted" label="副標題 (無須加入中括號)" />
        <q-input
          v-if="targetContent.type.firebase != ContentType.Chapter.firebase"
          v-model="targetContent.content"
          :disable="targetContent.deleted"
          autofocus
          label="內容"
          type="textarea"
        />
        <q-checkbox v-model="targetContent.deleted" label="刪除" />
        <q-checkbox
          v-if="targetContent.type.firebase == ContentType.Clause.firebase"
          :model-value="!!targetContent.frozenBy"
          label="凍結或失效"
          @update:model-value="(v) => (v ? (targetContent.frozenBy = ' ') : (targetContent.frozenBy = undefined))"
        />
        <q-input
          v-if="targetContent.frozenBy"
          ref="contentFrozenByRef"
          v-model="targetContent.frozenBy"
          :rules="[isUrl]"
          label="凍結或失效之依據公文"
        />
        <q-checkbox v-model="hasResolutionUrls" label="相關決議文" />
        <div v-if="targetContent.resolutionUrls">
          <q-list bordered>
            <q-item v-for="(r, i) in targetContent.resolutionUrls" :key="i">
              <q-item-section>{{ r.title }}</q-item-section>
              <q-item-section side>
                <div>
                  <q-btn flat dense :icon="matEdit" size="10px" @click="editResolution(i)" />
                  <q-btn flat dense :icon="matDelete" size="10px" color="negative" @click="removeResolution(i)" />
                </div>
              </q-item-section>
            </q-item>
          </q-list>
          <q-btn flat dense :icon="matAdd" label="新增決議文" color="positive" @click="addResolution" />
        </div>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="取消" @click="contentAction = null" />
        <q-btn color="primary" label="儲存" unelevated @click="submitContent" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog :model-value="addendumAction != null" persistent>
    <q-card class="dialog-md">
      <q-card-section>
        <q-date v-model="targetAddendum.createdAt" class="q-mb-md" label="日期" mask="YYYY-MM-DD" />
        <br />
        <ListEditor v-model="targetAddendum.content" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="取消" @click="addendumAction = null" />
        <q-btn color="primary" label="儲存" unelevated @click="submitAddendum" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog :model-value="historyAction != null" persistent>
    <q-card class="dialog-md">
      <q-card-section>
        <q-date v-model="targetHistory.rawAmendedAt" class="q-mb-md" label="日期" mask="YYYY-MM-DD" />
        <q-input v-model="targetHistory.brief" label="簡述" />
        <q-input ref="historyLinkRef" v-model="targetHistory.link" :rules="[isUrl]" label="發布公文連結" />
        <div v-if="recordCurrentDisabled" class="text-caption text-warning q-mt-xs">此功能為記錄立法沿革比對用，若發現錯誤請聯絡系統管理員</div>
        <q-checkbox v-model="targetHistory.totalAmendment" label="全文修正" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="取消" @click="historyAction = null" />
        <q-btn color="primary" label="儲存" unelevated @click="submitHistory(false)" @click.ctrl.shift="submitHistory(true)" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <LegislationDialog ref="frozenByRef" v-model="target" :action="action" @canceled="action = null" @submit="submit" />
</template>

<script lang="ts" setup>
import { formatDate } from 'src/ts/text-utils.ts';
import { matAdd, matDelete, matDownloading, matDragIndicator, matEdit, matLink, matOpenInNew, matSearchOff } from '@quasar/extras/material-icons';
import { useRoute, useRouter } from 'vue-router';
import type { LegislationCategory, LegislationHistory, ResolutionUrl } from 'src/ts/models.ts';
import * as models from 'src/ts/models.ts';
import { ContentType, convertContentToFirebase, convertHistoryToFirebase } from 'src/ts/models.ts';
import { historyContentDocument, legislationDocument, useLegislation } from 'src/ts/model-converters.ts';
import LegislationContent from 'components/legislation/LegislationContent.vue';
import { copyLink, notifySuccess } from 'src/ts/utils.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { generateHistoryContentId } from 'src/ts/shared-utils.ts';
import {
  generateContentTitle,
  insertingContent,
  normalizeClauseSubtitle,
  normalizeClauseText,
  removingContent,
  renumberContent,
  replacingContent,
} from 'src/ts/legislation-editing.ts';
import { promptResolution, replacingResolution, withoutResolution, withResolution } from 'src/ts/resolution-prompts.ts';
import { date, Dialog } from 'quasar';
import { arrayRemove, arrayUnion, deleteDoc, setDoc, updateDoc } from 'firebase/firestore';
import { VueDraggable } from 'vue-draggable-plus';
import type { Ref } from 'vue';
import { reactive, ref, computed } from 'vue';
import ListEditor from 'components/ListEditor.vue';
import LegislationAddendum from 'components/legislation/LegislationAddendum.vue';
import LegislationDialog from 'components/legislation/LegislationDialog.vue';
import AttachmentListEditor from 'components/AttachmentListEditor.vue';
import { isUrl } from 'src/ts/checks.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { deleteField } from 'firebase/firestore';

interface EditingLegislationContent extends models.LegislationContent {
  // Where the content is, or will go, in legislation.content: its place in the array, not its stored `index`, which may have gaps.
  position: number;
}

interface EditingLegislationHistory extends LegislationHistory {
  rawAmendedAt: string;
  recordCurrent: boolean;
  index: number;
}

const route = useRoute();
const router = useRouter();

const { data: legislation, pending: legislationPending } = useLegislation(route.params.id! as string);
const targetContent = reactive({} as EditingLegislationContent);
const targetAddendum = reactive({} as { content: string[]; createdAt: string; index: number });
const targetHistory = reactive({} as EditingLegislationHistory);
const target = reactive(
  {} as {
    name: string;
    category: LegislationCategory;
    createdAt: string;
    preface?: string;
    frozenBy?: string;
    resolutionUrls?: ResolutionUrl[];
  },
);
const contentAction = ref<'edit' | 'add' | null>(null);
const addendumAction = ref<'edit' | 'add' | null>(null);
const historyAction = ref<'edit' | 'add' | null>(null);
const attachmentEditor = ref<InstanceType<typeof AttachmentListEditor> | null>(null);
const action = ref<'edit' | null>(null);
const draggable = reactive({ content: true });
const historyLinkRef = ref();
const contentFrozenByRef = ref();
const frozenByRef = ref();
const hasResolutionUrls = computed({
  get() {
    return !!targetContent.resolutionUrls;
  },
  set(v: boolean) {
    targetContent.resolutionUrls = v ? [] : undefined;
  },
});
const latestHistoryIndex = computed(() => {
  const histories = legislation.value?.history ?? [];
  if (histories.length === 0) return -1;
  let latestIndex = 0;
  for (let index = 1; index < histories.length; index++) {
    if (histories[index]!.amendedAt.valueOf() > histories[latestIndex]!.amendedAt.valueOf()) {
      latestIndex = index;
    }
  }
  return latestIndex;
});
const recordCurrentDisabled = computed(() => historyAction.value === 'edit' && targetHistory.index !== latestHistoryIndex.value);

/** Add content after the item at `after`, or at the end. */
function addContent(after?: number) {
  targetContent.type = models.ContentType.Clause;
  targetContent.deleted = false;
  targetContent.frozenBy = '';
  targetContent.resolutionUrls = undefined;
  targetContent.position = after !== undefined ? after + 1 : legislation.value!.content.length;
  targetContent.index = targetContent.position;
  targetContent.subtitle = '';
  targetContent.content = '';
  generateTitle();
  contentAction.value = 'add';
}

function addAddendum() {
  targetAddendum.content = [];
  targetAddendum.createdAt = date.formatDate(new Date(), 'YYYY-MM-DD');
  addendumAction.value = 'add';
}

function addHistory() {
  Dialog.create({
    title: '新增立法沿革',
    message: '請確認是否已完成目前法條內容的修訂與編輯？要先完成修訂與編輯比對功能才會正常運作。',
    cancel: true,
    persistent: true,
  }).onOk(() => {
    targetHistory.rawAmendedAt = date.formatDate(new Date(), 'YYYY-MM-DD');
    targetHistory.brief = '';
    targetHistory.link = '';
    targetHistory.recordCurrent = true;
    targetHistory.contentId = undefined;
    targetHistory.totalAmendment = false;
    historyAction.value = 'add';
  });
}

function editContent(legislationContent: models.LegislationContent, position: number) {
  Object.assign(targetContent, legislationContent);
  targetContent.resolutionUrls = legislationContent.resolutionUrls ? legislationContent.resolutionUrls.slice() : undefined; // Clone
  targetContent.position = position;
  contentAction.value = 'edit';
}

function editAddendum(addendum: models.Addendum) {
  targetAddendum.content = addendum.content.slice(); // Clone
  targetAddendum.createdAt = date.formatDate(addendum.createdAt, 'YYYY-MM-DD');
  targetAddendum.index = legislation.value!.addendum!.indexOf(addendum);
  addendumAction.value = 'edit';
}

function editHistory(history: models.LegislationHistory) {
  Object.assign(targetHistory, history);
  targetHistory.rawAmendedAt = date.formatDate(history.amendedAt, 'YYYY-MM-DD');
  targetHistory.link = history.link ?? '';
  targetHistory.recordCurrent = false;
  targetHistory.index = legislation.value!.history.indexOf(history);
  historyAction.value = 'edit';
}

function edit() {
  target.name = legislation.value!.name;
  target.category = legislation.value!.category;
  target.createdAt = date.formatDate(legislation.value!.createdAt, 'YYYY-MM-DD');
  target.preface = legislation.value!.preface ?? '';
  target.frozenBy = legislation.value!.frozenBy;
  target.resolutionUrls = legislation.value!.resolutionUrls ? [...legislation.value!.resolutionUrls] : undefined;
  action.value = 'edit';
}

function generateTitle() {
  targetContent.title = generateContentTitle(legislation.value!.content, targetContent.type);
}

function addResolution() {
  promptResolution('新增決議文', { title: '', url: '' }, (resolution) => {
    targetContent.resolutionUrls = withResolution(targetContent.resolutionUrls, resolution);
  });
}

function editResolution(index: number) {
  promptResolution('編輯決議文', targetContent.resolutionUrls![index]!, (resolution) => {
    targetContent.resolutionUrls = replacingResolution(targetContent.resolutionUrls!, index, resolution);
  });
}

function removeResolution(index: number) {
  targetContent.resolutionUrls = withoutResolution(targetContent.resolutionUrls!, index);
}

async function submitProperty(determinant: Ref<'edit' | 'add' | null>, addCallback: () => Promise<void>, editCallback: () => Promise<void>) {
  const done = await withLoading(async () => {
    if (determinant.value == 'add') {
      await addCallback();
    } else if (determinant.value == 'edit') {
      await editCallback();
    }
  }, '操作失敗');
  if (!done) return;
  notifySuccess('操作成功');
  determinant.value = null;
}

async function submitContent() {
  targetContent.frozenBy = targetContent.frozenBy?.trim();
  if (!targetContent.resolutionUrls || targetContent.resolutionUrls.length === 0) {
    targetContent.resolutionUrls = undefined;
  }
  if (!targetContent.frozenBy) {
    targetContent.frozenBy = undefined;
  } else if (contentFrozenByRef.value?.validate() !== true) {
    return;
  }
  targetContent.content = normalizeClauseText(targetContent.content);
  targetContent.subtitle = normalizeClauseSubtitle(targetContent.subtitle);
  await submitProperty(
    contentAction,
    // By position, never by the stored `index`, and with the whole list renumbered: see legislation-editing.ts. A copy of targetContent goes
    // into the list, as targetContent is reused by the next edit.
    () => saveContent(insertingContent(legislation.value!.content, targetContent.position, contentToSave())),
    () => saveContent(replacingContent(legislation.value!.content, targetContent.position, contentToSave())),
  );
}

async function submitAddendum() {
  const mappedAddendum = {
    content: targetAddendum.content,
    createdAt: date.extractDate(targetAddendum.createdAt, 'YYYY-MM-DD'), // already utc
  };
  await submitProperty(
    addendumAction,
    async () => {
      await updateDoc(legislationDocument(route.params.id! as string), {
        addendum: arrayUnion(mappedAddendum),
      });
    },
    async () => {
      if (!legislation.value!.addendum) {
        legislation.value!.addendum = [];
      }
      legislation.value!.addendum[targetAddendum.index] = mappedAddendum;
      await updateDoc(legislationDocument(route.params.id! as string), {
        addendum: legislation.value!.addendum,
      });
    },
  );
}

async function submitHistory(skipCheck: boolean = false) {
  if (!skipCheck && historyLinkRef.value?.validate() !== true) return;
  const id = route.params.id! as string;
  const mappedHistory = {
    amendedAt: date.extractDate(targetHistory.rawAmendedAt, 'YYYY-MM-DD'),
    brief: targetHistory.brief,
  } as models.LegislationHistory;
  if (targetHistory.link) {
    mappedHistory.link = targetHistory.link;
  }
  if (targetHistory.totalAmendment) {
    mappedHistory.totalAmendment = targetHistory.totalAmendment;
  }
  if (targetHistory.recordCurrent && legislation.value!.content.length > 0) {
    const existingIds = legislation.value!.history.map((h) => h.contentId).filter((cid): cid is string => !!cid);
    const contentId = generateHistoryContentId(new Date(), existingIds);
    await setDoc(historyContentDocument(id, contentId), {
      content: legislation.value!.content.map(convertContentToFirebase),
    });
    mappedHistory.contentId = contentId;
  } else if (targetHistory.contentId) {
    mappedHistory.contentId = targetHistory.contentId;
  }
  await submitProperty(
    historyAction,
    async () => {
      await updateDoc(legislationDocument(id), {
        history: arrayUnion(mappedHistory),
      });
    },
    async () => {
      legislation.value!.history[targetHistory.index] = mappedHistory;
      const newHistory = legislation.value!.history.map(convertHistoryToFirebase);
      await updateDoc(legislationDocument(id), { history: newHistory });
    },
  );
}

async function addAttachment(attachment: models.Attachment) {
  const saved = await withLoading(
    () =>
      updateDoc(legislationDocument(route.params.id! as string), {
        attachments: arrayUnion(attachment),
      }),
    '操作失敗',
  );
  if (!saved) return;
  notifySuccess('操作成功');
  attachmentEditor.value?.close();
}

async function replaceAttachment(index: number, attachment: models.Attachment) {
  const saved = await withLoading(async () => {
    if (!legislation.value!.attachments) {
      legislation.value!.attachments = [];
    }
    legislation.value!.attachments[index] = attachment;
    await updateDoc(legislationDocument(route.params.id! as string), {
      attachments: legislation.value!.attachments,
    });
  }, '操作失敗');
  if (!saved) return;
  notifySuccess('操作成功');
  attachmentEditor.value?.close();
}

async function submit() {
  target.frozenBy = target.frozenBy?.trim();
  if (!target.frozenBy) {
    target.frozenBy = undefined;
  } else if (frozenByRef.value?.validate() !== true) {
    return;
  }
  await submitProperty(
    action,
    async () => {},
    async () => {
      const data = {
        name: target.name,
        category: target.category.firebase,
        createdAt: date.extractDate(target.createdAt, 'YYYY-MM-DD'),
      } as any;
      if (target.preface) {
        data.preface = target.preface;
      }
      if (target.frozenBy) {
        data.frozenBy = target.frozenBy;
      }
      if (target.resolutionUrls?.length) {
        data.resolutionUrls = target.resolutionUrls;
      } else {
        data.resolutionUrls = deleteField();
      }
      await updateDoc(legislationDocument(route.params.id! as string), data);
    },
  );
}

function contentToSave(): models.LegislationContent {
  const { position: _position, ...content } = targetContent;
  return { ...content, resolutionUrls: content.resolutionUrls?.slice() };
}

async function saveContent(content: models.LegislationContent[]) {
  await updateDoc(legislationDocument(route.params.id! as string), { content: content.map(convertContentToFirebase) });
}

function removeProperty(property: string, object: object, translation: string, afterDelete?: () => Promise<void>) {
  Dialog.create({
    title: `刪除${translation}`,
    message: `確定要刪除此${translation}嗎？`,
    cancel: true,
    persistent: true,
  }).onOk(async () => {
    const removed = await withLoading(async () => {
      await updateDoc(legislationDocument(route.params.id! as string), { [property]: arrayRemove(object) });
      if (afterDelete) await afterDelete();
    }, '刪除失敗');
    if (removed) notifySuccess(`成功刪除${translation}`);
  });
}

function removeContent(position: number) {
  Dialog.create({
    title: '刪除內容',
    message: '確定要刪除此內容嗎？',
    cancel: true,
    persistent: true,
  }).onOk(async () => {
    // Rewrites the list rather than arrayRemove-ing the item, which left a gap in the numbering.
    const removed = await withLoading(() => saveContent(removingContent(legislation.value!.content, position)), '刪除失敗');
    if (removed) notifySuccess('成功刪除內容');
  });
}

function removeAddendum(addendum: models.Addendum) {
  removeProperty('addendum', addendum, '附帶決議');
}

function removeHistory(history: models.LegislationHistory) {
  removeProperty('history', convertHistoryToFirebase(history), '立法沿革', async () => {
    if (history.contentId) {
      await deleteDoc(historyContentDocument(route.params.id! as string, history.contentId));
    }
  });
}

function removeAttachment(attachment: models.Attachment) {
  removeProperty('attachments', attachment, '附件');
}

function remove() {
  Dialog.create({
    title: '刪除法令',
    message: '確定要刪除此法令嗎？',
    cancel: true,
    persistent: true,
  }).onOk(async () => {
    const removed = await withLoading(async () => {
      await deleteDoc(legislationDocument(route.params.id! as string));
      await router.push('/manage/legislation');
    }, '刪除失敗');
    if (removed) notifySuccess('成功刪除法令');
  });
}

async function rearrange() {
  const rearranged = await withLoading(async () => {
    await saveContent(renumberContent(legislation.value!.content));
  }, '重新排序失敗');
  if (rearranged) notifySuccess('內容已重新排序');
}

async function rearrangeAttachment() {
  const rearranged = await withLoading(
    () =>
      updateDoc(legislationDocument(route.params.id! as string), {
        attachments: legislation.value!.attachments,
      }),
    '重新排序失敗',
  );
  if (rearranged) notifySuccess('成功重新排序附件');
}
</script>

<style scoped>
th {
  font-weight: normal;
  text-align: left;
  vertical-align: top;
}

.law-edit__title {
  margin: 8px 0 12px;
  font-size: clamp(1.5rem, 1.2rem + 1.4vw, 2rem);
  font-weight: 700;
  line-height: 1.45;
  letter-spacing: 0.03em;
}

.law-edit__actions,
.law-edit__section {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.law-edit__section {
  margin: 28px 0 8px;
  padding-top: 16px;
  border-top: 1px solid var(--separator);
}

.law-edit__section h2 {
  flex: 1;
  margin: 0;
  font-size: 1.15rem;
  font-weight: 650;
  line-height: 1.4;
  letter-spacing: 0;
}

.law-edit__history th {
  padding: 2px 12px 2px 0;
}

.law-edit__history .law-edit__row-tools {
  padding-right: 0;
  white-space: nowrap;
}

.law-edit__tools {
  display: flex;
  align-items: flex-start;
}
</style>
