<template>
  <FormDialog
    :model-value="action != null"
    :submit-disable="isJudicial && prosecutionError !== null"
    :submit-label="action == 'edit' ? '儲存' : '建立公文'"
    :title="action == 'edit' ? '編輯公文資訊' : '新建公文'"
    @cancel="$emit('canceled')"
    @submit="submit"
  >
    <fieldset class="form-group">
      <legend>基本資料</legend>
      <q-select
        v-model="parentValue.type"
        :disable="action == 'edit'"
        :option-label="(o) => o.translation"
        :options="types"
        label="公文類別"
        outlined
      />
      <q-input v-model="parentValue.subject" :label="isMeetingNotice || isMeetingRecord ? '會議名稱' : '主旨'" autogrow outlined />
      <!-- The number is part of the document's Firestore key, so on an existing document it can only be changed by renaming (編輯公文字號), not here. -->
      <q-input
        v-if="parentValue.type.firebase.startsWith('JudicialCommittee')"
        v-model="parentValue.idNumber"
        :disable="action == 'edit'"
        :hint="action == 'edit' ? '如需更改編號，請使用「編輯公文字號」' : undefined"
        label="編號（數字部分，如：三 或 3）"
        outlined
      />
      <q-input
        v-if="isJudicial"
        :error="prosecutionError !== null"
        :error-message="prosecutionError ?? undefined"
        :model-value="prosecutionText"
        label="一審案號、啟字或上字公文字號或連結"
        outlined
        @update:model-value="updateProsecutionId"
      />
    </fieldset>

    <fieldset class="form-group">
      <legend>{{ isMeetingRecord ? '主席與紀錄' : '發文' }}</legend>
      <div class="field-row">
        <q-select
          v-model="parentValue.fromSpecific"
          :label="isMeetingRecord ? '會議主席' : '發文者'"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentSpecificIdentity.VALUES)"
          outlined
        />
        <q-input
          v-if="isOrder || isAnnouncement || isMeetingRecord || isMeetingNotice"
          v-model="parentValue.fromName"
          :label="isMeetingRecord || isMeetingNotice ? '會議主席姓名' : '發文者姓名'"
          outlined
        />
      </div>
      <div v-if="isMeetingRecord" class="field-row">
        <q-select
          v-model="parentValue.secretarySpecific"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentSpecificIdentity.VALUES)"
          label="會議紀錄"
          outlined
        />
        <q-input v-model="parentValue.secretaryName" label="會議紀錄姓名" outlined />
      </div>
    </fieldset>

    <fieldset v-if="isMeetingRecord || isMeetingNotice" class="form-group">
      <legend>會議</legend>
      <div class="field-row">
        <q-input :model-value="meetingDate" label="會議日期" outlined stack-label type="date" @update:model-value="updateMeetingDate" />
        <q-input :model-value="meetingTime" label="會議時間" outlined stack-label type="time" @update:model-value="updateMeetingTime" />
      </div>
      <q-input v-model="parentValue.location" label="會議地點" outlined />
    </fieldset>

    <fieldset v-if="!hideAudience" class="form-group">
      <legend>{{ isMeetingNotice ? '出席與列席' : '受文' }}</legend>
      <q-select
        v-model="parentValue.toSpecific"
        :label="`${isMeetingNotice ? '出席人' : '受文者'}（可多選）`"
        :option-label="(o) => o.translation"
        :options="Object.values(DocumentSpecificIdentity.VALUES)"
        multiple
        outlined
        use-chips
      />
      <ListEditor
        v-if="parentValue.toSpecific.map((s) => s.firebase).includes(DocumentSpecificIdentity.Other.firebase)"
        v-model="parentValue.toOther"
        :item-label="`其他${isMeetingNotice ? '出席人' : '受文者'}`"
      />
      <q-select
        v-model="parentValue.ccSpecific"
        :label="`${isMeetingNotice ? '列席人' : '副本受文者'}（可多選）`"
        :option-label="(o) => o.translation"
        :options="Object.values(DocumentSpecificIdentity.VALUES)"
        multiple
        outlined
        use-chips
      />
      <ListEditor
        v-if="parentValue.ccSpecific.map((s) => s.firebase).includes(DocumentSpecificIdentity.Other.firebase)"
        v-model="parentValue.ccOther"
        :item-label="`其他${isMeetingNotice ? '列席人' : '副本受文者'}`"
      />
    </fieldset>

    <fieldset v-if="!hideAudience" class="form-group">
      <legend>保密</legend>
      <q-select
        v-model="parentValue.confidentiality"
        :option-label="(o) => o.translation"
        :options="Object.values(DocumentConfidentiality.VALUES)"
        label="密等"
        outlined
      />
      <template v-if="parentValue.confidentiality?.firebase === DocumentConfidentiality.Confidential.firebase">
        <q-select
          v-model="parentValue.viewers"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentSpecificIdentity.VALUES)"
          hint="留空代表僅特定幹部可見"
          label="指定閱覽人（可多選）"
          multiple
          outlined
          use-chips
        />
        <q-toggle :model-value="hasDeclassifyAt" label="設定解密時間" @update:model-value="updateHasDeclassifyAt" />
        <div v-if="hasDeclassifyAt" class="field-row">
          <q-input :model-value="declassifyDate" label="解密日期" outlined stack-label type="date" @update:model-value="updateDeclassifyDate" />
          <q-input :model-value="declassifyTime" label="解密時間" outlined stack-label type="time" @update:model-value="updateDeclassifyTime" />
        </div>
      </template>
    </fieldset>

    <fieldset v-if="offerShare" class="form-group">
      <legend>共同編輯</legend>
      <q-checkbox v-model="shareWithJudicialCommittee" label="提供評議委員會共編權限" />
      <p class="field-note">
        僅限持有「評議委員會」身分的帳號，主任委員、副主任委員、評議委員等身分不在內。未發布的草稿不會列在對方的公文管理清單，請將網址告知對方。
      </p>
    </fieldset>
  </FormDialog>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import * as models from 'src/ts/models.ts';
import { DocumentConfidentiality, DocumentGeneralIdentity, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { canNameDocument, isLawsuitKey } from 'src/ts/shared-utils.ts';
import ListEditor from 'components/ListEditor.vue';
import FormDialog from 'components/FormDialog.vue';
import { withJudicialShare } from 'src/ts/judicial-share.ts';
import { date } from 'quasar';

const props = defineProps<{
  action: 'edit' | 'add' | null;
  modelValue: models.Document;
  // Whether the caller may change the collaborator lists (firestore.rules: author or manager), which the share checkbox writes to.
  shareable?: boolean;
}>();
const emits = defineEmits({
  submit: null,
  canceled: null,
  'update:modelValue': null,
});

const parentValue = computed({
  get() {
    return props.modelValue;
  },
  set(val) {
    emits('update:modelValue', val);
  },
});

const types = computed(() =>
  Object.values(models.DocumentType.VALUES).filter(
    // fromSpecific rehydrates to undefined for identities that are no longer registered in
    // DocumentSpecificIdentity.VALUES, so this must survive an unresolvable sender.
    (t) => parentValue.value.fromSpecific?.generic?.firebase === DocumentGeneralIdentity.JudicialCommittee.firebase || !t.judicialCommitteeOnly,
  ),
);

// Orders, announcements, meeting records and the judicial committee's documents are addressed to no one in particular and are not kept
// confidential, so neither the recipients nor the confidentiality are asked for.
// The dialog is mounted before the page has its document, so the type may not be there yet.
const hideAudience = computed(
  () => isOrder.value || isAnnouncement.value || parentValue.value.type?.firebase.startsWith('JudicialCommittee') || isMeetingRecord.value,
);
const isMeetingNotice = computed(() => parentValue.value.type?.firebase == DocumentType.MeetingNotice.firebase);
const isMeetingRecord = computed(() => parentValue.value.type?.firebase == DocumentType.Record.firebase);
const isOrder = computed(() => parentValue.value.type?.firebase == DocumentType.Order.firebase);
const isAnnouncement = computed(() => parentValue.value.type?.firebase == DocumentType.Announcement.firebase);
const isJudicial = computed(() => !!parentValue.value.type?.judicialCommitteeOnly);
// A date field edited through a date field and a time field: the text each shows, and what to do when either is changed. A new Date is stored
// each time, since a Date changed in place is not seen by Vue and the fields would go on showing the old one. A field left half-filled reports
// an empty string, which changes nothing.
function dateTimeField(field: 'meetingTime' | 'declassifyAt') {
  const dateText = computed(() => date.formatDate(parentValue.value[field] ?? new Date(), 'YYYY-MM-DD'));
  const timeText = computed(() => date.formatDate(parentValue.value[field] ?? new Date(), 'HH:mm'));

  function updateDate(value: string | number | null) {
    const [year, month, day] = String(value ?? '')
      .split('-')
      .map(Number);
    if (!year || !month || !day) return;
    const next = new Date(parentValue.value[field] ?? new Date());
    next.setFullYear(year, month - 1, day);
    parentValue.value[field] = next;
  }

  function updateTime(value: string | number | null) {
    const [hours, minutes] = String(value ?? '')
      .split(':')
      .map(Number);
    if (hours === undefined || minutes === undefined || !String(value ?? '')) return;
    const next = new Date(parentValue.value[field] ?? new Date());
    next.setHours(hours, minutes, 0);
    parentValue.value[field] = next;
  }

  return { dateText, timeText, updateDate, updateTime };
}

const { dateText: meetingDate, timeText: meetingTime, updateDate: updateMeetingDate, updateTime: updateMeetingTime } = dateTimeField('meetingTime');
const {
  dateText: declassifyDate,
  timeText: declassifyTime,
  updateDate: updateDeclassifyDate,
  updateTime: updateDeclassifyTime,
} = dateTimeField('declassifyAt');

const hasDeclassifyAt = computed(() => parentValue.value.declassifyAt != null);

function updateHasDeclassifyAt(val: boolean) {
  if (val) {
    parentValue.value.declassifyAt = new Date();
  } else {
    parentValue.value.declassifyAt = null;
  }
}

// What the 案號 field shows, kept apart from the model: input that cannot be used stays on screen with its error (and 確定 disabled) instead of
// looking as if it were set, and a pasted link is replaced by the key it was read as, which is what gets saved.
const prosecutionText = ref('');
const prosecutionError = ref<string | null>(null);
const shareWithJudicialCommittee = ref(true);
// Whether the Judicial Committee was in editorRoles when the dialog opened: what a save leaves it as while the checkbox is not on offer.
const sharedWhenOpened = ref(false);
const offerShare = computed(() => props.shareable && isJudicial.value);
watch(
  () => [props.action, props.modelValue] as const,
  () => {
    prosecutionText.value = props.modelValue.prosecutionId ?? '';
    prosecutionError.value = null;
    sharedWhenOpened.value = (props.modelValue.editorRoles ?? []).includes(models.JUDICIAL_COMMITTEE_SHARE_ROLE);
    shareWithJudicialCommittee.value = props.action === 'add' || sharedWhenOpened.value;
  },
  { immediate: true },
);

// Sharing a Judicial Committee document with the committee: ticked on a new one, as it stands on an existing one. Written into
// editorRoles here so it goes out with the same write as the rest of the dialog. The dialog stays open when that write fails, and the type
// may be changed before the next try, so what is written is worked out from how the document was when the dialog opened and not from what
// an earlier try left in editorRoles: a document whose type no longer offers the box goes out as it came.
function submit() {
  const share = offerShare.value ? shareWithJudicialCommittee.value : sharedWhenOpened.value;
  const current = parentValue.value.editorRoles;
  const roles = withJudicialShare(current, share);
  if (roles !== current) parentValue.value.editorRoles = [...(roles ?? [])];
  emits('submit');
}

const UNREADABLE_LINK = '無法辨識此連結，請貼上公文頁面或訴訟頁面的連結';

// A thread key from what was typed or pasted. A pasted link is either `/document/<公文字號>` or the lawsuit page's
// `/document/judicial/lawsuit/<key>` (its 複製連結 adds only a query string): the key is the one path segment after those.
function parseProsecutionId(text: string): { key: string; fromLink: boolean } | { error: string } {
  const value = text.trim();
  if (!/^https?:\/\//i.test(value)) {
    if (value.includes('/')) return { error: '案號不可含「/」；如要貼上連結，請貼上完整網址' };
    if (value && !(isLawsuitKey(value) && canNameDocument(value))) return { error: '無效的案號' };
    return { key: value, fromLink: false };
  }
  let path: string;
  try {
    path = decodeURIComponent(new URL(value).pathname);
  } catch {
    return { error: UNREADABLE_LINK };
  }
  const key = path.match(/^\/document\/(?:judicial\/lawsuit\/)?([^/]+)\/?$/)?.[1]?.trim();
  // `/document/judicial` is the judicial search page, not a document.
  if (!key || key === 'judicial' || !isLawsuitKey(key) || !canNameDocument(key)) return { error: UNREADABLE_LINK };
  return { key, fromLink: true };
}

function updateProsecutionId(input: string | number | null) {
  prosecutionText.value = String(input ?? '');
  const parsed = parseProsecutionId(prosecutionText.value);
  if ('error' in parsed) {
    prosecutionError.value = parsed.error;
    return;
  }
  prosecutionError.value = null;
  parentValue.value.prosecutionId = parsed.key;
  if (parsed.fromLink) prosecutionText.value = parsed.key;
}
</script>
