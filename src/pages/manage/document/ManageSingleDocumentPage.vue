<template>
  <q-page class="row items-center justify-evenly" padding>
    <div v-if="!docu">載入中...(或查無此公文)</div>
    <div v-else style="max-width: min(1170px, 97vw)">
      <div class="q-gutter-md q-mb-md">
        <q-btn v-if="canEdit" color="positive" :icon="matEdit" label="編輯資訊" @click="edit" />
        <q-btn v-if="canEdit" color="primary" :icon="matEdit" label="編輯內文" @click="editContent" />
        <q-btn v-if="canEdit" color="accent" :icon="matAttachment" label="上傳附件" @click="attachmentEditor?.add()" />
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
      <DocumentSeparator v-if="docu.attachments.length > 0" />
      <AttachmentListEditor
        ref="attachmentEditor"
        v-model="docu.attachments"
        :default-draggable="!platform.is.mobile"
        :filename-prefix="`${route.params.id}_附件_`"
        @add="addAttachment"
        @replace="replaceAttachment"
        @remove="removeAttachment"
        @reorder="rearrangeAttachment"
      />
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
    :docId="currentId()"
    :isOwner="canOwnDoc"
  />
  <DocumentHistoryDialog v-if="docu" v-model="showHistory" :docId="currentId()" :currentDoc="docu" :canRevert="canEdit" />
</template>

<script lang="ts" setup>
import { mat123, matAttachment, matClose, matDelete, matEdit, matGroup, matHistory, matSchedule, matSend, matSettings } from '@quasar/extras/material-icons';
import { useRoute, useRouter } from 'vue-router';
import type { Attachment } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { arrayRemove, arrayUnion, deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { date, Dialog, Loading, useQuasar } from 'quasar';
import { celebrate } from 'src/ts/confetti.ts';
import ProEditor from 'components/ProEditor.vue';
import { computed, reactive, ref, watch } from 'vue';
import DocumentDialog from 'components/documents/DocumentDialog.vue';
import type * as models from 'src/ts/models';
import { JUDICIAL_COMMITTEE_SHARE_ROLE } from 'src/ts/models';
import AttachmentListEditor from 'components/AttachmentListEditor.vue';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainWriteError } from 'src/ts/firebase-errors.ts';
import { sanitizeEditorHtml } from 'src/ts/editor-sanitize.ts';
import { formatDocumentId, getReign } from 'src/ts/shared-utils.ts';
import { useDocument } from 'vuefire';
import { useFunctionAsync } from 'boot/vuefire.ts';
import DocumentSeparator from 'components/DocumentSeparator.vue';
import DocumentCollaboratorsDialog from 'components/documents/DocumentCollaboratorsDialog.vue';
import DocumentHistoryDialog from 'components/documents/DocumentHistoryDialog.vue';
import { stamp } from 'src/ts/document-actions.ts';
import { documentPermissions } from 'src/ts/document-permissions.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { loggedInUser, loggedInUserClaims } from 'src/ts/auth.ts';

const route = useRoute();
const router = useRouter();
const docuId = computed(() => doc(documentsCollection(), route.params.id! as string)); // dynamic id so we can auto reload during an id change
const docu = useDocument(docuId);

// vuefire hands the document back with its Firestore key as `id`; the Document interface does not declare it.
function currentId(): string {
  return (docu.value as (models.Document & { readonly id: string }) | null)!.id;
}

// What this person may do to this document: the tiers of firestore.rules, which still decide what actually works.
const permissions = computed(() =>
  documentPermissions(
    docu.value,
    loggedInUser.value ? { uid: loggedInUser.value.uid, email: loggedInUser.value.email, roles: loggedInUserClaims.roles } : null,
  ),
);
const canEdit = computed(() => permissions.value.canEdit);
const canManageCollaborators = computed(() => permissions.value.canManageCollaborators);
const canDelete = computed(() => permissions.value.canDelete);
const canOwnDoc = computed(() => permissions.value.canOwn); // owner-only actions (transfer)
const canRename = computed(() => permissions.value.canRename);
const managingCollaborators = ref(false);

// A Judicial Committee document created from a template never went through DocumentDialog and its share checkbox, so the template page sends
// it here with ?askShare and the question is asked once the document has loaded. The write changes editorRoles alone (no stamp()), which
// the recordDocumentHistory trigger's history and ID-cache jobs treat as bookkeeping (onlyJudicialShareChanged).
watch(docu, (d) => {
  if (!d || route.query.askShare === undefined) return;
  void router.replace({ query: { ...route.query, askShare: undefined } });
  if (!d.type?.judicialCommitteeOnly || !canManageCollaborators.value || (d.editorRoles ?? []).includes(JUDICIAL_COMMITTEE_SHARE_ROLE)) return;
  const target = doc(documentsCollection(), currentId());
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
const { platform } = useQuasar();
const attachmentEditor = ref<InstanceType<typeof AttachmentListEditor> | null>(null);
const editingPublishedAt = ref(false);
const publishedDate = ref('');
const publishedTime = ref('');
const editingId = ref(false);
const editingIdPrefix = ref('');
const editingIdNumber = ref('');

async function update() {
  const saved = await withLoading(async () => {
    // The Firestore key is the full ID (idPrefix第idNumber號), so these two fields may only change through submitId(), which moves the
    // document to its new key. Writing an edited idNumber back under the old key strands the document: every list links to the new ID.
    editing.idPrefix = docu.value!.idPrefix;
    editing.idNumber = docu.value!.idNumber;
    Object.assign(editing, stamp());
    await setDoc(doc(documentsCollection(), currentId()), editing);
  }, '編輯失敗');
  if (!saved) return;
  action.value = null;
  notifySuccess('編輯成功');
}

function edit() {
  Object.assign(editing, docu.value);
  action.value = 'edit';
}

function editContent() {
  content.value = sanitizeEditorHtml(docu.value!.content);
  editingContent.value = true;
}

function editPublishedAt() {
  publishedDate.value = date.formatDate(docu.value?.publishedAt ?? new Date(), 'YYYY-MM-DD');
  publishedTime.value = date.formatDate(docu.value?.publishedAt ?? new Date(), 'HH:mm');
  editingPublishedAt.value = true;
}

async function submitContent() {
  const saved = await withLoading(
    () =>
      updateDoc(doc(documentsCollection(), currentId()), {
        content: content.value,
        ...stamp(),
      }),
    '編輯失敗',
  );
  if (!saved) return;
  notifySuccess('編輯成功');
  editingContent.value = false;
}

async function publish() {
  const published = await withLoading(
    async () => {
      await updateDoc(doc(documentsCollection(), currentId()), {
        published: true,
        publishedAt: new Date(),
        ...stamp(),
      });
      Loading.show({ message: '寄發通知郵件' });
      const publishDocumentFn = await useFunctionAsync('publishDocument');
      await publishDocumentFn({ docId: currentId() });
    },
    '發布失敗',
    { message: '更改公開狀態', explain: explainWriteError },
  );
  if (!published) return;
  notifySuccess('成功發布公文');
  void celebrate();
  await router.push(`/document/${currentId()}`);
}

async function retract() {
  const retracted = await withLoading(
    () =>
      updateDoc(doc(documentsCollection(), currentId()), {
        published: false,
        publishedAt: null,
        ...stamp(),
      }),
    '撤回失敗',
  );
  if (!retracted) return;
  notifySuccess('成功撤回公文');
}

async function remove() {
  const removed = await withLoading(() => deleteDoc(doc(documentsCollection(), currentId())), '刪除失敗');
  if (!removed) return;
  notifySuccess('成功刪除公文');
  await router.push('/manage/document/');
}

async function addAttachment(attachment: Attachment) {
  const uploaded = await withLoading(
    () =>
      updateDoc(doc(documentsCollection(), currentId()), {
        attachments: arrayUnion(attachment),
        ...stamp(),
      }),
    '上傳附件失敗',
  );
  if (!uploaded) return;
  notifySuccess('上傳成功');
  attachmentEditor.value?.close();
}

async function replaceAttachment(index: number, attachment: Attachment) {
  const uploaded = await withLoading(async () => {
    docu.value!.attachments[index] = attachment;
    await updateDoc(doc(documentsCollection(), currentId()), {
      attachments: docu.value!.attachments,
      ...stamp(),
    });
  }, '上傳附件失敗');
  if (!uploaded) return;
  notifySuccess('上傳成功');
  attachmentEditor.value?.close();
}

async function removeAttachment(a: Attachment) {
  const removed = await withLoading(
    () =>
      updateDoc(doc(documentsCollection(), currentId()), {
        attachments: arrayRemove(a),
        ...stamp(),
      }),
    '刪除附件失敗',
  );
  if (removed) notifySuccess('刪除附件成功');
}

async function rearrangeAttachment() {
  const rearranged = await withLoading(
    () =>
      updateDoc(doc(documentsCollection(), route.params.id! as string), {
        attachments: docu.value!.attachments,
        ...stamp(),
      }),
    '重新排序失敗',
  );
  if (rearranged) notifySuccess('成功重新排序附件');
}

async function submitPublishedAt() {
  const saved = await withLoading(() => {
    const date = new Date(`${publishedDate.value}T${publishedTime.value}`);
    return updateDoc(doc(documentsCollection(), currentId()), {
      publishedAt: date,
      reign: getReign(date),
      ...stamp(),
    });
  }, '編輯失敗');
  if (!saved) return;
  notifySuccess('編輯成功');
  editingPublishedAt.value = false;
}

function editId() {
  editingIdPrefix.value = docu.value!.idPrefix;
  editingIdNumber.value = docu.value!.idNumber;
  editingId.value = true;
}

async function submitId() {
  const oldId = currentId();
  const newId = formatDocumentId(editingIdPrefix.value, editingIdNumber.value);
  if (oldId === newId) {
    // The key already is this ID. If the stored number disagrees with it (a document stranded by the old bug, which every list then links to
    // the wrong ID), there is nothing to move: realign the fields in place. Only when they already agree is this a no-op rename.
    if (docu.value!.idPrefix === editingIdPrefix.value && docu.value!.idNumber === editingIdNumber.value) {
      notifyError('新公文字號不可與舊公文字號相同');
      return;
    }
    const realigned = await withLoading(
      () => updateDoc(doc(documentsCollection(), oldId), { idPrefix: editingIdPrefix.value, idNumber: editingIdNumber.value, ...stamp() }),
      '編輯失敗',
    );
    if (!realigned) return;
    notifySuccess('編輯成功');
    editingId.value = false;
    return;
  }
  const renamed = await withLoading(async () => {
    try {
      const existingDoc = await getDoc(doc(documentsCollection(), newId));
      if (existingDoc.exists()) {
        notifyError('該公文字號已存在，請使用其他公文字號');
        return false;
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
    const copy = { ...docu.value!, idPrefix: editingIdPrefix.value, idNumber: editingIdNumber.value };
    if (!copy.authorEmail || copy.authorEmail === 'legacy') {
      copy.authorEmail = loggedInUser.value?.email ?? undefined;
    }
    Object.assign(copy, stamp());
    await setDoc(doc(documentsCollection(), newId), copy);
    await router.push(newId);
    await deleteDoc(doc(documentsCollection(), oldId));
  }, '編輯失敗');
  if (!renamed) return;
  notifySuccess('編輯成功');
  editingId.value = false;
}
</script>
