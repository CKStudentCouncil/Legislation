<template>
  <q-page class="row items-center justify-evenly" padding>
    <div v-if="!docu">載入中...(或查無此公文)</div>
    <div v-else style="max-width: min(1170px, 97vw)">
      <div class="q-gutter-md q-mb-md">
        <q-btn v-if="canEdit" color="positive" :icon="matEdit" label="編輯資訊" @click="edit" />
        <q-btn v-if="canEdit" color="primary" :icon="matEdit" label="編輯內文" @click="editContent" />
        <q-btn v-if="canEdit" color="accent" :icon="matAttachment" label="上傳附件" @click="uploadAttachment()" />
        <q-btn-dropdown v-if="canEdit && (docu.published || canRename)" color="warning" :icon="matSettings" label="進階功能">
          <div class="q-gutter-sm col">
            <!-- A draft has no publish time, and the list's sort relies on that: publish() sets it, and until then it must stay null. -->
            <q-btn v-if="docu.published" class="bg-amber-8 row" :icon="matSchedule" label="發布時間" @click="editPublishedAt()" />
            <q-btn v-if="canRename" class="bg-green-8 row" :icon="mat123" label="公文字號" @click="editId()" />
          </div>
        </q-btn-dropdown>
        <q-btn v-if="canManageCollaborators" color="teal" :icon="matGroup" label="管理協作者" @click="managingCollaborators = true" />
        <q-btn v-if="canEdit" color="brown" :icon="matHistory" label="歷史版本" @click="showHistory = true" />
        <q-btn v-if="canEdit && !docu.published" color="secondary" :icon="matSend" label="發布公文">
          <q-popup-proxy>
            <div class="q-ma-lg row">
              <div class="col-9">
                確認發布公文？<br />
                發布公文即視同您同意本系統之<a href="/about" target="_blank">《使用者條款》</a><br />
                完成發布後將自動導向至檢視頁面
              </div>
              <div class="col-3 content-center">
                <q-btn class="q-ml-md" color="primary" label="確認" @click="publish" />
              </div>
            </div>
          </q-popup-proxy>
        </q-btn>
        <q-btn v-if="canEdit && docu.published" color="negative" :icon="matClose" label="撤回公文">
          <q-popup-proxy>
            <div class="q-ma-lg">
              確認撤回公文？
              <q-btn class="q-ml-md" color="negative" label="確認" @click="retract" />
            </div>
          </q-popup-proxy>
        </q-btn>
        <q-btn v-if="canDelete" color="negative" :icon="matDelete" label="刪除公文">
          <q-popup-proxy>
            <div class="q-ma-lg">
              確認刪除公文？
              <q-btn class="q-ml-md" color="negative" label="確認" @click="remove" />
            </div>
          </q-popup-proxy>
        </q-btn>
      </div>
      <DocumentRenderer :doc="docu" />
      <div v-if="docu.attachments.length > 0">
        <DocumentSeparator />
        <q-toggle v-model="attachmentDraggable" label="拖曳排序" />
        <VueDraggable
          v-if="docu.attachments"
          ref="el"
          v-model="docu.attachments!"
          :disabled="!attachmentDraggable"
          :style="attachmentDraggable ? 'cursor: move' : ''"
          class="q-gutter-md"
          @update="rearrangeAttachment"
        >
          <div v-for="(attachment, index) of docu.attachments" :key="attachment.description + attachment.urls.toString()" class="row">
            <q-icon v-if="attachmentDraggable" class="col self-center q-mr-sm" :name="matDragIndicator" style="max-width: 10px">
              <q-tooltip>拖曳以重新排序</q-tooltip>
            </q-icon>
            <AttachmentDisplay :attachment="attachment" :order="index + 1" style="width: calc(100% - 110px)" />
            <q-btn flat :icon="matEdit" size="10px" @click="uploadAttachment(attachment)" />
            <q-btn color="negative" flat :icon="matDelete" size="10px" @click="removeAttachment(attachment)" />
          </div>
        </VueDraggable>
      </div>
    </div>
  </q-page>
  <q-dialog v-model="editingContent" persistent>
    <q-card style="min-width: 50vw">
      <q-card-section>
        <div class="text-h5 q-ma-none">編輯內文</div>
      </q-card-section>
      <q-card-section style="max-height: 80vh; overflow-y: auto">
        <ProEditor v-model="content" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn color="negative" flat label="取消" @click="editingContent = false" />
        <q-btn color="positive" flat label="確定" @click="submitContent()" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog v-model="attachmentUploading" persistent>
    <q-card>
      <q-card-section>
        <div class="text-h5 q-ma-none">上傳附件</div>
      </q-card-section>
      <q-card-section>
        <q-input v-model="attachment.description" label="說明" />
        <ListEditor v-model="attachment.urls" />
        <AttachmentUploader ref="attachmentUploader" :filenamePrefix="`${route.params.id}_附件_`" @uploaded="(u) => attachment.urls.push(...u)" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn color="negative" flat label="取消" @click="attachmentAction = null" />
        <q-btn color="positive" flat label="確定" @click="submitAttachment()" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog v-model="editingPublishedAt" persistent>
    <q-card>
      <q-card-section>
        <div class="text-h5 q-ma-none">編輯發布時間 (屆數將自動連動)</div>
        <div class="row q-gutter-md q-ml-none">
          <q-date v-model="publishedDate" class="col" mask="YYYY-MM-DD" />
          <q-time v-model="publishedTime" class="col" format24h mask="HH:mm" />
        </div>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn color="negative" flat label="取消" @click="editingPublishedAt = false" />
        <q-btn color="positive" flat label="確定" @click="submitPublishedAt()" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog v-model="editingId">
    <q-card>
      <q-card-section>
        <div class="text-h5 q-ma-none">編輯公文字號</div>
      </q-card-section>
      <q-card-section>
        <q-input v-model="editingIdPrefix" label="新公文字首 (例：建班主令字)" />
        <q-input v-model="editingIdNumber" label="新公文字號 (例：07910000001)" />
        <div>新公文字號預覽：</div>
        <div class="text-h6">{{ editingIdPrefix }}第{{ editingIdNumber }}號</div>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn color="negative" flat label="取消" @click="editingId = false" />
        <q-btn color="positive" flat label="確定" @click="submitId()" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <DocumentDialog v-model="editing" :action="action" :shareable="canManageCollaborators" @canceled="action = null" @submit="update" />
  <DocumentCollaboratorsDialog
    v-if="docu"
    v-model="managingCollaborators"
    :doc="docu"
    :docId="(docu as any).id"
    :isOwner="canOwnDoc"
  />
  <DocumentHistoryDialog v-if="docu" v-model="showHistory" :docId="(docu as any).id" :currentDoc="docu" :canRevert="canEdit" />
</template>

<script lang="ts" setup>
import { mat123, matAttachment, matClose, matDelete, matDragIndicator, matEdit, matGroup, matHistory, matSchedule, matSend, matSettings } from '@quasar/extras/material-icons';
import { useRoute, useRouter } from 'vue-router';
import type { Attachment } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { arrayRemove, arrayUnion, deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { date, Dialog, Loading, useQuasar } from 'quasar';
import JSConfetti from 'js-confetti';
import ProEditor from 'components/ProEditor.vue';
import { computed, reactive, ref, watch } from 'vue';
import DocumentDialog from 'components/DocumentDialog.vue';
import type * as models from 'src/ts/models';
import { JUDICIAL_COMMITTEE_SHARE_ROLE } from 'src/ts/models';
import AttachmentUploader from 'components/AttachmentUploader.vue';
import ListEditor from 'components/ListEditor.vue';
import { VueDraggable } from 'vue-draggable-plus';
import AttachmentDisplay from 'components/AttachmentDisplay.vue';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainWriteError } from 'src/ts/firebase-errors.ts';
import { sanitizeEditorHtml } from 'src/ts/editor-sanitize.ts';
import { getReign } from 'src/ts/shared-utils.ts';
import { useDocument } from 'vuefire';
import { useFunctionAsync } from 'boot/vuefire.ts';
import DocumentSeparator from 'components/DocumentSeparator.vue';
import DocumentCollaboratorsDialog from 'components/documents/DocumentCollaboratorsDialog.vue';
import DocumentHistoryDialog from 'components/documents/DocumentHistoryDialog.vue';
import { stamp } from './common.ts';
import { loggedInUser, loggedInUserClaims } from 'src/ts/auth.ts';

const route = useRoute();
const router = useRouter();
const jsConfetti = new JSConfetti();
const docuId = computed(() => doc(documentsCollection(), route.params.id! as string)); // dynamic id so we can auto reload during an id change
const docu = useDocument(docuId);

// --- permission tiers (mirror firestore.rules) ---
const hasNoAuthor = computed(() => {
  const a = docu.value?.authorEmail;
  return !!loggedInUser.value && (!a || a === 'legacy');
});
const isAuthor = computed(() => !!docu.value?.authorEmail && docu.value.authorEmail === loggedInUser.value?.email);
const isManager = computed(() => {
  const d = docu.value;
  if (!d) return false;
  const email = loggedInUser.value?.email;
  const roles = loggedInUserClaims.roles ?? [];
  return (!!email && (d.managerEmails ?? []).includes(email)) || (d.managerRoles ?? []).some((r) => roles.includes(r));
});
const isEditorTier = computed(() => {
  const d = docu.value;
  if (!d) return false;
  const email = loggedInUser.value?.email;
  const roles = loggedInUserClaims.roles ?? [];
  return (!!email && (d.editorEmails ?? []).includes(email)) || (d.editorRoles ?? []).some((r) => roles.includes(r));
});
// Only council leadership may maintain an unowned (legacy) doc, and only one they can read — which a loaded
// `docu` already implies. Like any non-owner, they can't claim it or change its collaborators in place.
const LEGACY_STEWARD_ROLES = ['Chairman', 'Speaker', 'DeputySpeaker', 'JudicialCommitteeChairman'];
const isLegacySteward = computed(() => hasNoAuthor.value && (loggedInUserClaims.roles ?? []).some((r) => LEGACY_STEWARD_ROLES.includes(r)));
const canEdit = computed(() => isAuthor.value || isLegacySteward.value || isManager.value || isEditorTier.value);
const canManageCollaborators = computed(() => isAuthor.value || isManager.value);
const canDelete = computed(() => isAuthor.value || isLegacySteward.value || isManager.value);
const canOwnDoc = computed(() => isAuthor.value); // owner-only actions (transfer)
// A rename creates the doc under its new ID, owned by the caller, then deletes the old one.
const canRename = computed(() => isAuthor.value || isLegacySteward.value);
const managingCollaborators = ref(false);

// A Judicial Committee document created from a template never went through DocumentDialog and its share checkbox, so the template page sends
// it here with ?askShare and the question is asked once the document has loaded. The write changes editorRoles alone (no stamp()), which
// recordDocumentHistory and updateIdCache treat as bookkeeping (onlyJudicialShareChanged).
watch(docu, (d) => {
  if (!d || route.query.askShare === undefined) return;
  void router.replace({ query: { ...route.query, askShare: undefined } });
  if (!d.type?.judicialCommitteeOnly || !canManageCollaborators.value || (d.editorRoles ?? []).includes(JUDICIAL_COMMITTEE_SHARE_ROLE)) return;
  const target = doc(documentsCollection(), (d as any).id);
  Dialog.create({ title: '共用公文', message: '是否提供評議委員會共編權限？', cancel: true, persistent: true }).onOk(async () => {
    try {
      await updateDoc(target, { editorRoles: arrayUnion(JUDICIAL_COMMITTEE_SHARE_ROLE) });
      notifySuccess('已提供評議委員會共編權限');
    } catch (e) {
      notifyError('共用失敗', e);
    }
  });
});
const showHistory = ref(false);

const content = ref('');
const editingContent = ref(false);
const editing = reactive({} as models.Document);
const action = ref<'edit' | null>(null);
const attachmentAction = ref<'add' | 'edit' | null>(null);
const attachmentUploading = computed(() => attachmentAction.value !== null);
const attachment = reactive({} as { description: string; urls: string[]; index: number });
const attachmentDraggable = ref(!useQuasar().platform.is.mobile);
const attachmentUploader = ref<InstanceType<typeof AttachmentUploader> | null>(null);
const editingPublishedAt = ref(false);
const publishedDate = ref('');
const publishedTime = ref('');
const editingId = ref(false);
const editingIdPrefix = ref('');
const editingIdNumber = ref('');

async function update() {
  Loading.show();
  try {
    // The Firestore key is the full ID (idPrefix第idNumber號), so these two fields may only change through submitId(), which moves the
    // document to its new key. Writing an edited idNumber back under the old key strands the document: every list links to the new ID.
    editing.idPrefix = docu.value!.idPrefix;
    editing.idNumber = docu.value!.idNumber;
    Object.assign(editing, stamp());
    await setDoc(doc(documentsCollection(), (docu.value as any).id), editing);
  } catch (e) {
    notifyError('編輯失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  action.value = null;
  notifySuccess('編輯成功');
}

function edit() {
  Object.assign(editing, docu.value);
  action.value = 'edit';
}

function editContent() {
  content.value = sanitizeEditorHtml((docu.value as any).content as string);
  editingContent.value = true;
}

function editPublishedAt() {
  publishedDate.value = date.formatDate(docu.value?.publishedAt ?? new Date(), 'YYYY-MM-DD');
  publishedTime.value = date.formatDate(docu.value?.publishedAt ?? new Date(), 'HH:mm');
  editingPublishedAt.value = true;
}

async function submitContent() {
  Loading.show();
  try {
    await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
      content: content.value,
      ...stamp(),
    });
  } catch (e) {
    notifyError('編輯失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('編輯成功');
  editingContent.value = false;
}

async function publish() {
  Loading.show({ message: '更改公開狀態' });
  try {
    await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
      published: true,
      publishedAt: new Date(),
      ...stamp(),
    });
    Loading.show({ message: '寄發通知郵件' });
    const publishDocumentFn = await useFunctionAsync('publishDocument');
    await publishDocumentFn({ docId: (docu.value as any).id });
  } catch (e) {
    const { message, report } = explainWriteError(e, '發布失敗');
    notifyError(message, e, { report });
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('成功發布公文');
  void jsConfetti.addConfetti();
  await router.push(`/document/${(docu.value as any).id}`);
}

async function retract() {
  Loading.show();
  try {
    await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
      published: false,
      publishedAt: null,
      ...stamp(),
    });
  } catch (e) {
    notifyError('撤回失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('成功撤回公文');
}

async function remove() {
  Loading.show();
  try {
    await deleteDoc(doc(documentsCollection(), (docu.value as any).id));
  } catch (e) {
    notifyError('刪除失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('成功刪除公文');
  await router.push('/manage/document/');
}

function uploadAttachment(a?: Attachment) {
  if (a) {
    attachment.description = a.description;
    attachment.urls = a.urls;
    attachment.index = docu.value!.attachments.findIndex((x) => x === a);
    attachmentAction.value = 'edit';
  } else {
    attachment.urls = [];
    attachment.description = '';
    attachmentAction.value = 'add';
  }
}

async function submitAttachment() {
  if (!attachmentUploader.value?.check()) {
    return;
  }
  Loading.show();
  try {
    if (attachmentAction.value === 'add') {
      await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
        attachments: arrayUnion(attachment),
        ...stamp(),
      });
    } else if (attachmentAction.value === 'edit') {
      docu.value!.attachments[attachment.index] = attachment;
      await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
        attachments: docu.value!.attachments,
        ...stamp(),
      });
    }
  } catch (e) {
    notifyError('上傳附件失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('上傳成功');
  attachmentAction.value = null;
}

async function removeAttachment(a: Attachment) {
  Loading.show();
  try {
    await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
      attachments: arrayRemove(a),
      ...stamp(),
    });
  } catch (e) {
    notifyError('刪除附件失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('刪除附件成功');
}

async function rearrangeAttachment() {
  Loading.show();
  try {
    await updateDoc(doc(documentsCollection(), route.params.id! as string), {
      attachments: docu.value!.attachments,
      ...stamp(),
    });
  } catch (e) {
    notifyError('重新排序失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('成功重新排序附件');
}

async function submitPublishedAt() {
  Loading.show();
  try {
    const date = new Date(`${publishedDate.value}T${publishedTime.value}`);
    await updateDoc(doc(documentsCollection(), (docu.value as any).id), {
      publishedAt: date,
      reign: getReign(date),
      ...stamp(),
    });
  } catch (e) {
    notifyError('編輯失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('編輯成功');
  editingPublishedAt.value = false;
}

function editId() {
  editingIdPrefix.value = (docu.value as any).idPrefix;
  editingIdNumber.value = (docu.value as any).idNumber;
  editingId.value = true;
}

async function submitId() {
  const oldId = (docu.value as any).id;
  const newId = `${editingIdPrefix.value}第${editingIdNumber.value}號`;
  if (oldId === newId) {
    // The key already is this ID. If the stored number disagrees with it (a document stranded by the old bug, which every list then links to
    // the wrong ID), there is nothing to move: realign the fields in place. Only when they already agree is this a no-op rename.
    if (docu.value!.idPrefix === editingIdPrefix.value && docu.value!.idNumber === editingIdNumber.value) {
      notifyError('新公文字號不可與舊公文字號相同');
      return;
    }
    Loading.show();
    try {
      await updateDoc(doc(documentsCollection(), oldId), { idPrefix: editingIdPrefix.value, idNumber: editingIdNumber.value, ...stamp() });
    } catch (e) {
      notifyError('編輯失敗', e);
      Loading.hide();
      return;
    }
    Loading.hide();
    notifySuccess('編輯成功');
    editingId.value = false;
    return;
  }
  Loading.show();
  try {
    try {
      const existingDoc = await getDoc(doc(documentsCollection(), newId));
      if (existingDoc.exists()) {
        notifyError('該公文字號已存在，請使用其他公文字號');
        Loading.hide();
        return;
      }
    } catch (e: any) {
      if (e?.code !== 'permission-denied') {
        throw e;
      }
    }
    // The rename is a create of a new doc; the create rule requires authorEmail == caller.
    // Normal owners already satisfy this; a legacy/unowned doc claims authorship on rename.
    // Built on a copy: docu is the live document, and an early return below (ID already taken, write refused) used to leave it
    // carrying the new number while still stored under the old key, for the next save to persist.
    const renamed = { ...docu.value!, idPrefix: editingIdPrefix.value, idNumber: editingIdNumber.value };
    if (!renamed.authorEmail || renamed.authorEmail === 'legacy') {
      renamed.authorEmail = loggedInUser.value?.email ?? undefined;
    }
    Object.assign(renamed, stamp());
    await setDoc(doc(documentsCollection(), newId), renamed);
    await router.push(newId);
    await deleteDoc(doc(documentsCollection(), oldId));
  } catch (e) {
    notifyError('編輯失敗', e);
    Loading.hide();
    return;
  }
  Loading.hide();
  notifySuccess('編輯成功');
  editingId.value = false;
}
</script>

<style scoped></style>
