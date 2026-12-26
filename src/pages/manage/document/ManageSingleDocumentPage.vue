<template>
  <q-page class="page-container">
    <template v-if="!docu">
      <div v-if="docuPending || currentReader === undefined" aria-label="載入中" class="sheet" role="status">
        <q-skeleton class="q-mx-auto" type="text" width="60%" />
        <q-skeleton class="q-mx-auto q-mb-lg" type="text" width="35%" />
        <q-skeleton v-for="n of 6" :key="n" type="text" />
      </div>
      <div v-else class="sheet empty-state" role="status">
        <q-icon :name="matSearchOff" size="40px" />
        <h2>查無此公文</h2>
        <p>這份公文不存在，或您沒有檢視權限。</p>
        <q-btn class="q-mt-sm" color="primary" label="回到公文列表" to="/manage/document" unelevated />
      </div>
    </template>
    <template v-else>
      <div class="sheet-actions">
        <span :class="['tag', docu.published ? 'tag--accent' : 'tag--warn']">
          {{ docu.published ? `已發布 ${formatDate(docu.publishedAt)}` : '草稿，尚未發布' }}
        </span>
        <q-space />
        <q-btn v-if="docu.published" :icon="matOpenInNew" :to="`/document/${currentId()}`" color="primary" dense flat label="檢視公開頁面" />
      </div>
      <div class="sheet-actions">
        <div class="action-tiles">
          <q-btn v-if="canEdit && !docu.published" :icon="matSend" color="primary" label="發布公文" unelevated>
            <q-popup-proxy>
              <div class="publish-confirm">
                <p class="text-weight-bold">確認發布公文？</p>
                <p>發布公文即視同您同意本系統之<a href="/about" target="_blank">《使用者條款》</a>。發布後會寄發通知郵件，並前往檢視頁面。</p>
                <div class="row justify-end q-gutter-sm">
                  <q-btn v-close-popup flat label="取消" />
                  <q-btn v-close-popup color="primary" label="確認發布" unelevated @click="publish" />
                </div>
              </div>
            </q-popup-proxy>
          </q-btn>
          <template v-if="canEdit">
            <q-btn :icon="matEdit" class="btn-tinted" label="編輯資訊" unelevated @click="edit" />
            <q-btn :icon="matEditNote" class="btn-tinted" label="編輯內文" unelevated @click="editContent" />
            <q-btn :icon="matAttachment" class="btn-tinted" label="上傳附件" unelevated @click="attachmentEditor?.add()" />
          </template>
          <q-btn v-if="canEdit || canManageCollaborators || canDelete" :icon="matMoreHoriz" class="btn-tinted" label="更多" unelevated>
            <q-menu>
              <q-list style="min-width: 200px">
                <q-item v-if="canEdit" v-close-popup clickable @click="showHistory = true">
                  <q-item-section avatar><q-icon :name="matHistory" /></q-item-section>
                  <q-item-section>歷史版本</q-item-section>
                </q-item>
                <q-item v-if="canManageCollaborators" v-close-popup clickable @click="managingCollaborators = true">
                  <q-item-section avatar><q-icon :name="matGroup" /></q-item-section>
                  <q-item-section>管理協作者</q-item-section>
                </q-item>
                <!-- A draft has no publish time, and the list's sort relies on that: publish() sets it, and until then it must stay null. -->
                <q-item v-if="canEdit && docu.published" v-close-popup clickable @click="editPublishedAt()">
                  <q-item-section avatar><q-icon :name="matSchedule" /></q-item-section>
                  <q-item-section>編輯發布時間</q-item-section>
                </q-item>
                <q-item v-if="canEdit && canRename" v-close-popup clickable @click="editId()">
                  <q-item-section avatar><q-icon :name="mat123" /></q-item-section>
                  <q-item-section>編輯公文字號</q-item-section>
                </q-item>
                <q-separator v-if="(canEdit && docu.published) || canDelete" />
                <q-item v-if="canEdit && docu.published" v-close-popup class="text-negative" clickable @click="confirmRetract">
                  <q-item-section avatar><q-icon :name="matUndo" /></q-item-section>
                  <q-item-section>撤回公文</q-item-section>
                </q-item>
                <q-item v-if="canDelete" v-close-popup class="text-negative" clickable @click="confirmRemove">
                  <q-item-section avatar><q-icon :name="matDelete" /></q-item-section>
                  <q-item-section>刪除公文</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </div>
      </div>
      <article class="sheet">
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
      </article>
    </template>
  </q-page>
  <FormDialog v-model="editingContent" size="lg" submit-label="儲存內文" title="編輯內文" @submit="submitContent()">
    <ProEditor v-model="content" />
  </FormDialog>
  <FormDialog
    v-model="editingPublishedAt"
    :submit-disable="!publishedDate || !publishedTime"
    description="屆數會依照發布時間一起改。"
    title="編輯發布時間"
    @submit="submitPublishedAt()"
  >
    <div class="field-row">
      <q-input v-model="publishedDate" label="發布日期" outlined stack-label type="date" />
      <q-input v-model="publishedTime" label="發布時間" outlined stack-label type="time" />
    </div>
  </FormDialog>
  <FormDialog
    v-model="editingId"
    :submit-disable="!editingIdPrefix.trim() || !editingIdNumber.trim()"
    description="公文網址會跟著改變，舊網址將無法開啟。"
    submit-label="變更字號"
    title="編輯公文字號"
    @submit="submitId()"
  >
    <div class="form-group">
      <div class="field-row">
        <q-input v-model="editingIdPrefix" hint="例：建班主令字" label="字首" outlined />
        <q-input v-model="editingIdNumber" hint="例：07910000001" label="文號" outlined />
      </div>
      <p class="field-note">變更後的公文字號</p>
      <p class="doc-new-id">{{ editingIdPrefix }}第{{ editingIdNumber }}號</p>
    </div>
  </FormDialog>
  <DocumentDialog v-model="editing" :action="action" :shareable="canManageCollaborators" @canceled="action = null" @submit="update" />
  <DocumentCollaboratorsDialog v-if="docu" v-model="managingCollaborators" :doc="docu" :docId="currentId()" :isOwner="canOwnDoc" />
  <DocumentHistoryDialog v-if="docu" v-model="showHistory" :docId="currentId()" :canRevert="canEdit" />
</template>

<script lang="ts" setup>
import {
  mat123,
  matAttachment,
  matDelete,
  matEdit,
  matEditNote,
  matGroup,
  matHistory,
  matMoreHoriz,
  matOpenInNew,
  matSchedule,
  matSearchOff,
  matSend,
  matUndo,
} from '@quasar/extras/material-icons';
import { formatDate } from 'src/ts/text-utils.ts';
import { useRoute, useRouter } from 'vue-router';
import type { Attachment } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { arrayRemove, arrayUnion, deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { date, Loading, useQuasar } from 'quasar';
import { confirmAction } from 'src/ts/confirm.ts';
import FormDialog from 'components/FormDialog.vue';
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
import { sanitizeEditorHtml, stripTextColors } from 'src/ts/editor-sanitize.ts';
import { formatDocumentId, getReign } from 'src/ts/shared-utils.ts';
import { useDocument } from 'vuefire';
import { useFunctionAsync } from 'boot/vuefire.ts';
import DocumentSeparator from 'components/DocumentSeparator.vue';
import DocumentCollaboratorsDialog from 'components/documents/DocumentCollaboratorsDialog.vue';
import DocumentHistoryDialog from 'components/documents/DocumentHistoryDialog.vue';
import { stamp } from 'src/ts/document-actions.ts';
import { documentPermissions, isPublicPublished } from 'src/ts/document-permissions.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { currentReader, loggedInUser, loggedInUserClaims } from 'src/ts/auth.ts';

const route = useRoute();
const router = useRouter();
// Read as whoever is asking: not until that is known (a read sent while the sign-in is being restored goes out anonymous), and again on every
// sign-in and sign-out, since a refused listener is never retried and a new reference makes vuefire listen afresh. It follows an id change too.
const docuId = computed(() => (currentReader.value === undefined ? null : doc(documentsCollection(), route.params.id! as string)));
const { data: stored, pending: docuPending, promise: docuRead } = useDocument(docuId);
// The page shows a refusal itself; without this the same one also surfaces as an unhandled rejection, which Sentry records as a fault.
watch(docuRead, (read) => void read?.catch(() => {}), { immediate: true });
// A new listener is answered from the SDK's cache before the server has applied the rules, so signing out would bring a draft back until the
// refusal arrived. Signed out, only what the rules hand anyone is shown.
const docu = computed(() => (currentReader.value === null && stored.value && !isPublicPublished(stored.value) ? null : stored.value));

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
  confirmAction({ title: '共用公文', message: '要讓評議委員會也能編輯這份公文嗎？', ok: '提供共編權限' }, async () => {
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
        content: stripTextColors(content.value),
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

function confirmRetract() {
  confirmAction(
    { title: '撤回公文', message: '撤回後公文回到草稿，公開頁面將無法檢視。確定撤回？', ok: '撤回公文', danger: true },
    () => void retract(),
  );
}

function confirmRemove() {
  confirmAction({ title: '刪除公文', message: '刪除後無法從這裡復原。確定刪除？', ok: '刪除公文', danger: true }, () => void remove());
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

function removeAttachment(a: Attachment) {
  confirmAction(
    { title: '刪除附件', message: `確定要從這份公文移除「${a.description || '未命名附件'}」嗎？`, ok: '刪除附件', danger: true },
    () => void deleteAttachment(a),
  );
}

async function deleteAttachment(a: Attachment) {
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
    // renamedFrom is all the new document's history has to tell that it was renamed: its versions start over at this create.
    const copy = { ...docu.value!, idPrefix: editingIdPrefix.value, idNumber: editingIdNumber.value, renamedFrom: oldId };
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

<style scoped>
.publish-confirm {
  max-width: 340px;
  padding: 16px 18px;
}

.doc-new-id {
  margin: -8px 0 0;
  font-size: 1.15rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}
</style>
