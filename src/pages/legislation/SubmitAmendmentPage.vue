<template>
  <q-page class="page-container">
    <header class="page-head">
      <h1 class="page-title">送出修法草案</h1>
    </header>

    <div v-if="!legislation || currentReader === undefined" class="empty-state" role="status">
      <q-spinner aria-label="載入中" color="primary" size="40px" />
    </div>
    <div v-else-if="!store.activeDraftId || !store.amendmentType" class="sheet empty-state">
      <q-icon :name="matDrafts" size="40px" />
      <h2>沒有要送出的草案</h2>
      <p>重新整理頁面之後，要回草案列表把草案再開一次。草案仍存在這台裝置上。</p>
      <q-btn :to="draftPath" class="q-mt-sm" color="primary" label="回到草案列表" no-caps unelevated />
    </div>
    <SignInPrompt v-else-if="!loggedInUser" reason="草案具名送出，審查結果會寄到您的信箱。" />
    <template v-else>
      <AmendmentSummary :legislation-id="legislationId" :name="legislation.name" :rows="rows">
        <p>送出後會寄信通知{{ approver }}審查。核准或退回的結果會寄到上面的信箱。送出之後就不能自行修改或撤回。</p>
      </AmendmentSummary>

      <DraftAmendmentDiffPrint
        :amendment-type="store.amendmentType"
        :full-content="store.fullContent"
        :legislation="legislation"
        :partial-content="store.partialContent"
      />

      <footer class="action-bar surface">
        <p>
          <b>{{ scope }}</b>
        </p>
        <div>
          <q-btn :to="draftPath" color="primary" flat label="回去修改" no-caps />
          <q-btn :disable="!hasChanges" :icon="matSend" :loading="sending" color="primary" label="送出審查" no-caps unelevated @click="send" />
        </div>
      </footer>
    </template>
  </q-page>
</template>

<script setup lang="ts">
import { matDrafts, matSend } from '@quasar/extras/material-icons';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDocument } from 'vuefire';
import { legislationDocument } from 'src/ts/model-converters.ts';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import AmendmentSummary from 'components/legislation/AmendmentSummary.vue';
import DraftAmendmentDiffPrint from 'components/legislation/DraftAmendmentDiffPrint.vue';
import SignInPrompt from 'components/SignInPrompt.vue';
import { currentReader, loggedInUser } from 'src/ts/auth.ts';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';
import { approverRoleForCategory } from 'src/ts/shared-utils.ts';
import { DocumentSpecificIdentity } from 'src/ts/models.ts';
import { changedItems, clauseCount } from 'src/ts/draft-changes.ts';
import { trackChoice } from 'src/ts/analytics.ts';

const route = useRoute();
const router = useRouter();
const store = useDraftAmendmentStore();

const legislationId = computed(() => route.params.id as string);
const draftPath = computed(() => `/legislation/${legislationId.value}/amendment`);
const legislation = useDocument(computed(() => legislationDocument(legislationId.value)));

const approver = computed(() => DocumentSpecificIdentity.VALUES[approverRoleForCategory(legislation.value?.category?.firebase)]!.translation);
const changed = computed(() => changedItems(store.partialContent));
const hasChanges = computed(() => (store.amendmentType === 'full' ? store.fullContent.length > 0 : changed.value.length > 0));
const scope = computed(() =>
  store.amendmentType === 'full' ? `全文修正，共 ${clauseCount(store.fullContent)} 條` : `部分修正，${changed.value.length} 條`,
);
const rows = computed(() => [
  { label: '草案名稱', value: store.getActiveDraftName() ?? '' },
  { label: '修正方式', value: scope.value },
  { label: '提案人', value: loggedInUser.value?.displayName || '（帳號沒有姓名）' },
  { label: '聯絡信箱', value: loggedInUser.value?.email || '（帳號沒有信箱）' },
]);

const sending = ref(false);

async function send() {
  trackChoice('draft_action', 'send');
  if (!loggedInUser.value?.displayName) {
    notifyError('這個帳號沒有姓名，無法具名送出');
    return;
  }

  sending.value = true;
  try {
    const submitAmendmentRequest = await useFunctionAsync('submitAmendmentRequest');
    await submitAmendmentRequest({
      legislationId: legislationId.value,
      legislationName: legislation.value?.name,
      legislationCategory: legislation.value?.category,
      amendmentType: store.amendmentType,
      partialContent: store.amendmentType === 'partial' ? changed.value : undefined,
      fullContent: store.amendmentType === 'full' ? store.fullContent : undefined,
    });
    notifySuccess(`已送出審查，已通知${approver.value}`);
    store.quitDraft();
    void router.push(`/legislation/${legislationId.value}`);
  } catch (e) {
    const { message, report } = explainFunctionError(e, `送出失敗：${(e as Error).message}`);
    notifyError(message, e, { report });
  } finally {
    sending.value = false;
  }
}
</script>
