<template>
  <q-page class="page-container">
    <header class="page-head">
      <h1 class="page-title">修正草案審查</h1>
      <span v-if="request" class="tag tag--warn">待審查</span>
    </header>

    <SignInPrompt v-if="currentReader === null" reason="修正草案只有審查人員能看。請用收到審查通知信的帳號登入。" />
    <div v-else-if="loadError" class="sheet empty-state" role="alert">
      <q-icon :name="matLock" size="40px" />
      <h2>無法讀取這份草案</h2>
      <p>這個帳號沒有審查修正草案的權限。如果審查通知信是寄到另一個帳號，請登出後改用那個帳號。</p>
    </div>
    <div v-else-if="request === null" class="sheet empty-state">
      <q-icon :name="matSearchOff" size="40px" />
      <h2>找不到這份草案</h2>
      <p>已經核准或退回的草案會移除。如果還沒有人處理，請確認信裡的連結是否完整。</p>
      <q-btn class="q-mt-sm" color="primary" label="回到法令列表" no-caps to="/manage/legislation" unelevated />
    </div>
    <div v-else-if="!request || !legislation || !loggedInUserClaims.roles.length" class="empty-state" role="status">
      <q-spinner aria-label="載入中" color="primary" size="40px" />
    </div>
    <template v-else>
      <AmendmentSummary :legislation-id="request.legislationId" :name="request.legislationName" :rows="rows" />

      <p v-if="!isApprover" class="notice">
        <q-icon :name="matInfo" size="20px" />
        <span>這份草案由{{ approver }}審查。您可以閱讀對照表，但不能做決定。</span>
      </p>
      <DraftSteps v-else :current="step - 1" label="審查步驟" :reachable="reachable" :steps="STEPS" @pick="(index) => goTo(index + 1)" />

      <!-- 1. 對照表 -->
      <template v-if="step === 1 || !isApprover">
        <DraftAmendmentDiffPrint
          :amendment-type="request.amendmentType"
          :full-content="request.fullContent || []"
          :legislation="legislation"
          :partial-content="request.partialContent || []"
        />
        <footer v-if="isApprover" class="action-bar surface">
          <p>
            <b>{{ scope }}</b>
          </p>
          <div>
            <q-btn color="primary" label="下一步：審核決定" no-caps unelevated @click="goTo(2)" />
          </div>
        </footer>
      </template>

      <!-- 2. 審核決定 -->
      <template v-else-if="step === 2">
        <section class="surface review-panel">
          <fieldset class="review-choices">
            <legend class="review-panel__title">審核決定</legend>
            <label v-for="choice of CHOICES" :key="choice.value" :class="{ 'review-choices__on': decision === choice.value }">
              <q-radio :aria-label="choice.label" :color="choice.color" :model-value="decision" :val="choice.value" @update:model-value="decide" />
              <span @click="decide(choice.value)">
                <b>{{ choice.label }}</b>
                <small>{{ choice.description }}</small>
              </span>
            </label>
          </fieldset>
          <q-input
            v-if="decision === 'reject'"
            v-model="rejectReason"
            autogrow
            class="q-mt-md"
            hint="會寫在寄給提案人的通知信裡"
            label="退回理由（選填）"
            outlined
            type="textarea"
          />
        </section>
        <footer class="action-bar surface">
          <p class="text-label-2">{{ decision ? '' : '請先選擇核准或退回' }}</p>
          <div>
            <q-btn color="primary" flat label="上一步" no-caps @click="goTo(1)" />
            <q-btn
              v-if="decision === 'reject'"
              :loading="busy === 'reject'"
              color="negative"
              label="退回草案"
              no-caps
              unelevated
              @click="confirmReject"
            />
            <q-btn v-else :disable="!decision" color="primary" label="下一步：公布令" no-caps unelevated @click="startPublishing" />
          </div>
        </footer>
      </template>

      <!-- 3. 公布令 -->
      <template v-else-if="step === 3">
        <section class="surface review-panel">
          <h2 class="review-panel__title">公布令</h2>
          <p class="text-label-2">
            下面是依修改條文自動擬好的公布令。直接在這裡改就可以；若要加附件或用完整編輯器，先建立公文草稿，改完再回到這一頁。
          </p>
          <q-input v-model="draftDocumentFromName" label="發文者姓名" outlined />
          <q-input v-model="draftDocumentContent" autogrow class="q-mt-md" label="公文內文" outlined type="textarea" />
          <div class="q-mt-md">
            <p v-if="draftDocumentId" class="review-panel__done">
              <q-icon :name="matCheckCircle" color="positive" size="20px" />
              <span>已建立公文草稿 {{ draftDocumentId }}。之後的修改請在公文編輯器裡做。</span>
              <q-btn
                :href="`/manage/document/${draftDocumentId}`"
                :icon-right="matOpenInNew"
                class="btn-tinted"
                label="開啟公文編輯器"
                no-caps
                target="_blank"
                unelevated
              />
            </p>
            <q-btn
              v-else
              :icon="matNoteAdd"
              :loading="busy === 'draft'"
              class="btn-tinted"
              label="建立公文草稿"
              no-caps
              unelevated
              @click="createDraft"
            />
          </div>
        </section>
        <footer class="action-bar surface">
          <div>
            <q-btn color="primary" flat label="上一步" no-caps @click="goTo(2)" />
            <q-btn color="primary" label="下一步：立法沿革" no-caps unelevated @click="goTo(4)" />
          </div>
        </footer>
      </template>

      <!-- 4. 立法沿革 -->
      <template v-else>
        <section class="surface review-panel">
          <h2 class="review-panel__title">立法沿革</h2>
          <p class="text-label-2">核准後，下面這一句會記在〈{{ request.legislationName }}〉的立法沿革裡。</p>
          <q-input v-model="historySummary" autogrow label="立法沿革摘要" outlined type="textarea" />
        </section>
        <footer class="action-bar surface">
          <div>
            <q-btn color="primary" flat label="上一步" no-caps @click="goTo(3)" />
            <q-btn
              :disable="!historySummary.trim()"
              :loading="busy === 'approve'"
              color="primary"
              label="核准並公布"
              no-caps
              unelevated
              @click="confirmApprove"
            />
          </div>
        </footer>
      </template>
    </template>
  </q-page>
</template>

<script setup lang="ts">
import { matCheckCircle, matInfo, matLock, matNoteAdd, matOpenInNew, matSearchOff } from '@quasar/extras/material-icons';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDocument, useFirestore } from 'vuefire';
import { doc, updateDoc } from 'firebase/firestore';
import { confirmAction } from 'src/ts/confirm.ts';
import SignInPrompt from 'components/SignInPrompt.vue';
import AmendmentSummary from 'components/legislation/AmendmentSummary.vue';
import DraftAmendmentDiffPrint from 'components/legislation/DraftAmendmentDiffPrint.vue';
import DraftSteps from 'components/legislation/draft/DraftSteps.vue';
import { create as createDocument, getEmptyDocument } from 'src/ts/document-actions.ts';
import { legislationDocument } from 'src/ts/model-converters.ts';
import { DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { celebrate } from 'src/ts/confetti.ts';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { currentReader, loggedInUser, loggedInUserClaims } from 'src/ts/auth.ts';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError, explainWriteError } from 'src/ts/firebase-errors.ts';
import { approverRoleForCategory } from 'src/ts/shared-utils.ts';
import { changedItems, clauseCount } from 'src/ts/draft-changes.ts';
import { formatDateTime } from 'src/ts/text-utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';

const STEPS = ['看對照表', '審核決定', '公布令', '立法沿革'];
const CHOICES = [
  { value: 'approve' as const, label: '核准並公布', color: 'primary', description: '發布公布令、更新法令條文，並記入立法沿革。' },
  { value: 'reject' as const, label: '退回', color: 'negative', description: '刪除這份送審草案，並寄信告訴提案人。' },
];

const route = useRoute();
const router = useRouter();
const db = useFirestore();

const requestId = computed(() => route.params.id as string);
// Asked for only once it is known who is asking. A link from the notification mail loads the page afresh, and a read sent before the sign-in
// is restored goes out anonymous, is refused, and is never retried.
const requestRef = computed(() => (currentReader.value ? doc(db, 'amendmentRequests', requestId.value) : null));
const { data: request, error: loadError, promise: requestRead } = useDocument(requestRef);
// The page shows a refusal itself; without this the same one also surfaces as an unhandled rejection, which Sentry records as a fault.
watch(requestRead, (read) => void read?.catch(() => {}), { immediate: true });
const legislation = useDocument(computed(() => (request.value?.legislationId ? legislationDocument(request.value.legislationId) : null)));

const approverRole = computed(() => approverRoleForCategory(request.value?.categoryId));
const approver = computed(() => DocumentSpecificIdentity.VALUES[approverRole.value]!.translation);
// What resolveAmendmentRequest requires, and the only role that may save the review in progress (firestore.rules).
const isApprover = computed(() => loggedInUserClaims.roles.includes(approverRole.value));

const scope = computed(() => {
  if (!request.value) return '';
  return request.value.amendmentType === 'full'
    ? `全文修正，共 ${clauseCount(request.value.fullContent || [])} 條`
    : `部分修正，${changedItems(request.value.partialContent || []).length} 條`;
});
const rows = computed(() => {
  const data = request.value;
  if (!data) return [];
  return [
    { label: '提案人', value: data.petitionerName },
    ...(data.petitionerEmail ? [{ label: '聯絡信箱', value: data.petitionerEmail, href: `mailto:${data.petitionerEmail}` }] : []),
    { label: '送出時間', value: formatDateTime(data.createdAt?.toDate?.()) },
    { label: '修正方式', value: scope.value },
  ];
});

/* --- the review in progress, kept on the request so that it can be left and taken up again --- */

const step = ref(1);
const decision = ref<'approve' | 'reject' | null>(null);
const rejectReason = ref('');
const draftDocumentContent = ref('');
const historySummary = ref('');
const draftDocumentId = ref<string | null>(null);
const draftDocumentFromName = ref('');

// Steps 3 and 4 exist once the decision is to approve and their text has been drawn up.
const reachable = computed(() => (decision.value === 'approve' && (historySummary.value || draftDocumentContent.value) ? 3 : 1));

let hydrated = false;

watch(
  request,
  (data) => {
    if (hydrated || !data) return;
    const saved = data.reviewState ?? {};
    if (saved.step) step.value = saved.step;
    if (saved.decision) decision.value = saved.decision;
    if (saved.rejectReason) rejectReason.value = saved.rejectReason;
    if (saved.draftDocumentContent) draftDocumentContent.value = saved.draftDocumentContent;
    if (saved.historySummary) historySummary.value = saved.historySummary;
    if (saved.draftDocumentId) draftDocumentId.value = saved.draftDocumentId;
    if (saved.draftDocumentFromName) draftDocumentFromName.value = saved.draftDocumentFromName;
    hydrated = true;
  },
  { immediate: true },
);

let saveTimer: ReturnType<typeof setTimeout> | null = null;
watch([step, decision, rejectReason, draftDocumentContent, historySummary, draftDocumentId, draftDocumentFromName], () => {
  const target = requestRef.value;
  if (!hydrated || !target || !isApprover.value) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void updateDoc(target, {
      reviewState: {
        step: step.value,
        decision: decision.value,
        rejectReason: rejectReason.value,
        draftDocumentContent: draftDocumentContent.value,
        historySummary: historySummary.value,
        draftDocumentId: draftDocumentId.value,
        draftDocumentFromName: draftDocumentFromName.value,
      },
    }).catch((e) => {
      // Not worth stopping the reviewer for: what is on the screen is what gets sent. A request resolved meanwhile has nothing to save to.
      console.warn('Could not save the review in progress.', e);
    });
  }, 1000);
});

// The reader's own moves. A step or a decision restored with the review in progress is set directly and is not counted.
function goTo(next: number) {
  trackChoice('review_step', String(next));
  step.value = next;
}

function decide(choice: 'approve' | 'reject') {
  if (decision.value !== choice) trackChoice('review_decision', choice);
  decision.value = choice;
}

/* --- approving --- */

function startPublishing() {
  const data = request.value;
  if (!data) return;
  goTo(3);
  // Drawn up once: coming back through here must not write over what the reviewer has since changed.
  if (draftDocumentContent.value || historySummary.value) return;
  draftDocumentFromName.value ||= loggedInUser.value?.displayName || '';

  const name = data.legislationName;
  if (data.amendmentType === 'full') {
    const count = clauseCount(data.fullContent || []);
    historySummary.value = `公布${name}全文修正共${count}條`;
    draftDocumentContent.value = `茲修正${name}全文共${count}條，公布之。`;
    return;
  }
  const titles = (status: 'added' | 'modified' | 'deleted') =>
    (data.partialContent || [])
      .filter((change: any) => change.status === status)
      .map((change: any) => change.current?.title || change.originalContent?.title || '')
      .join('、');
  const added = titles('added');
  const modified = titles('modified');
  const deleted = titles('deleted');
  const summary = [added && `增訂${added}條文`, modified && `修正${modified}條文`, deleted && `刪除${deleted}條文`];
  const order = [added && `增訂${name}${added}`, modified && `修訂${name}${modified}`, deleted && `刪除${name}${deleted}`];
  historySummary.value = `公布${summary.filter(Boolean).join('，')}`;
  draftDocumentContent.value = `茲${order.filter(Boolean).join('，')}，公布之。`;
}

// The promulgation order, from the text on this page. Each category of order is issued by its own head, everything else by the Chairman.
async function createOrder(): Promise<string> {
  const order = getEmptyDocument();
  order.type = DocumentType.Order;
  order.subject = `公布${request.value?.legislationName}修正草案`;
  order.content = draftDocumentContent.value;
  if (draftDocumentFromName.value) order.fromName = draftDocumentFromName.value;

  const category = legislation.value?.category?.firebase;
  order.fromSpecific = DocumentSpecificIdentity.Chairman;
  if (category === 'StudentCouncilOrder') order.fromSpecific = DocumentSpecificIdentity.Speaker;
  if (category === 'JudicialCommitteeOrder') order.fromSpecific = DocumentSpecificIdentity.JudicialCommitteeChairman;

  order.toSpecific = [
    DocumentSpecificIdentity.StudentCouncil,
    DocumentSpecificIdentity.JudicialCommittee,
    DocumentSpecificIdentity.ExecutiveDepartment,
  ];
  return createDocument(order, false);
}

const busy = ref<'draft' | 'approve' | 'reject' | null>(null);

async function createDraft() {
  busy.value = 'draft';
  try {
    draftDocumentId.value = await createOrder();
    notifySuccess('已建立公文草稿');
  } catch (e) {
    const { message, report } = explainWriteError(e, `無法建立公文草稿：${(e as Error).message}`);
    notifyError(message, e, { report });
  } finally {
    busy.value = null;
  }
}

function confirmReject() {
  const told = rejectReason.value.trim() ? '與您寫的理由' : '（您沒有寫理由）';
  confirmAction(
    { title: '退回草案', message: `退回後這份送審草案會刪除，提案人會收到通知信${told}。確定退回？`, ok: '退回草案', danger: true },
    () => void resolveRequest('reject'),
  );
}

function confirmApprove() {
  confirmAction(
    { title: '核准並公布', message: '公布令會發布、法令條文會更新、提案人會收到通知信。這些無法復原，確定公布？', ok: '核准並公布' },
    () => void resolveRequest('approve'),
  );
}

async function resolveRequest(action: 'approve' | 'reject') {
  busy.value = action;
  if (saveTimer) clearTimeout(saveTimer);
  try {
    const payload: Record<string, unknown> = { requestId: requestId.value, action, resolutionReason: rejectReason.value || undefined };
    if (action === 'approve') {
      // Kept at once, so that a failure after this point does not draw up a second order on the next try.
      draftDocumentId.value ??= await createOrder();
      payload.historySummary = historySummary.value;
      payload.documentId = draftDocumentId.value;
    }

    const resolveAmendmentRequest = await useFunctionAsync('resolveAmendmentRequest');
    const result = await resolveAmendmentRequest(payload);

    if (action === 'approve') {
      void celebrate();
      notifySuccess('已核准並公布');
      const documentId = (result.data as { result?: { documentId?: string } } | null)?.result?.documentId;
      if (documentId) await router.push(`/manage/document/${documentId}`);
    } else {
      notifySuccess('已退回草案');
      await router.push('/manage/legislation');
    }
  } catch (e) {
    const { message, report } = explainFunctionError(e, `操作失敗：${(e as Error).message}`);
    notifyError(message, e, { report });
  } finally {
    busy.value = null;
  }
}
</script>

<style lang="scss">
.review-panel {
  padding: 20px;

  &__title {
    margin: 0 0 8px;
    padding: 0;
    font-size: 1.15rem;
    font-weight: 700;
    line-height: 1.5;
    letter-spacing: 0;
  }

  &__done {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin: 0;

    span {
      flex: 1;
      min-width: 200px;
      overflow-wrap: anywhere;
    }
  }
}

.review-choices {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  border: 0;

  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    border: 1px solid var(--separator);
    border-radius: 12px;
    cursor: pointer;

    > span {
      flex: 1;
      padding: 10px 14px 10px 0;
    }
  }

  .q-radio {
    margin-left: 6px;
  }

  b,
  small {
    display: block;
  }

  small {
    color: var(--label-2);
    font-size: 0.875rem;
  }

  &__on {
    border-color: var(--accent) !important;
    background: var(--accent-tint);
  }
}
</style>
