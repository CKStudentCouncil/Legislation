<template>
  <q-dialog :model-value="action != null" persistent>
    <q-card class="dialog-md">
      <q-card-section>
        <h6 class="q-ma-none">{{ action == 'edit' ? '編輯' : '新建' }}公文</h6>
      </q-card-section>
      <q-card-section>
        <q-select v-model="parentValue.type" :disable="action == 'edit'" :option-label="(o) => o.translation" :options="types" label="公文類別" />
        <q-input v-model="parentValue.subject" :label="isMeetingNotice || isMeetingRecord ? '會議名稱' : '主旨'" />
        <!-- The number is part of the document's Firestore key, so on an existing document it can only be changed by renaming (編輯公文字號), not here. -->
        <q-input
          v-if="parentValue.type.firebase.startsWith('JudicialCommittee')"
          v-model="parentValue.idNumber"
          :disable="action == 'edit'"
          :hint="action == 'edit' ? '如需更改編號，請使用「編輯公文字號」' : undefined"
          label="編號 (數字部分如：三 或 3)"
        />
        <q-select
          v-model="parentValue.fromSpecific"
          :label="isMeetingRecord ? '會議主席' : '發文者'"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentSpecificIdentity.VALUES)"
        />
        <q-input
          v-if="isOrder || isAnnouncement || isMeetingRecord || isMeetingNotice"
          v-model="parentValue.fromName"
          :label="isMeetingRecord || isMeetingNotice ? '會議主席姓名' : '發文者姓名'"
        />
        <div v-if="isMeetingRecord">
          <q-select
            v-model="parentValue.secretarySpecific"
            :option-label="(o) => o.translation"
            :options="Object.values(DocumentSpecificIdentity.VALUES)"
            label="會議紀錄"
          />
          <q-input v-model="parentValue.secretaryName" label="會議紀錄姓名" />
        </div>
        <div v-if="isMeetingRecord || isMeetingNotice">
          <div>會議時間</div>
          <div class="row q-gutter-sm">
            <q-date :model-value="meetingDate" class="col" mask="YYYY-MM-DD" @update:model-value="updateMeetingDate" />
            <q-time :model-value="meetingTime" class="col" format24h mask="HH:mm" @update:model-value="updateMeetingTime" />
          </div>
          <q-input v-model="parentValue.location" label="會議地點" />
        </div>
        <q-select
          v-if="!hideAudience"
          v-model="parentValue.toSpecific"
          :label="`${isMeetingNotice ? '出席人' : '受文者'} (可多選)`"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentSpecificIdentity.VALUES)"
          multiple
          use-chips
        />
        <div v-if="parentValue.toSpecific.map((s) => s.firebase).includes(DocumentSpecificIdentity.Other.firebase) && !hideAudience">
          <div class="q-mt-sm q-mb-sm">其他{{ isMeetingNotice ? '出席人' : '受文者' }}</div>
          <ListEditor v-model="parentValue.toOther" />
        </div>
        <q-select
          v-if="!hideAudience"
          v-model="parentValue.ccSpecific"
          :label="`${isMeetingNotice ? '列席人' : '副本受文者'} (可多選)`"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentSpecificIdentity.VALUES)"
          multiple
          use-chips
        />
        <div v-if="parentValue.ccSpecific.map((s) => s.firebase).includes(DocumentSpecificIdentity.Other.firebase) && !hideAudience">
          <div class="q-mt-sm q-mb-sm">其他{{ isMeetingNotice ? '列席人' : '副本受文者' }}</div>
          <ListEditor v-model="parentValue.ccOther" />
        </div>
        <q-select
          v-if="!hideAudience"
          v-model="parentValue.confidentiality"
          :option-label="(o) => o.translation"
          :options="Object.values(DocumentConfidentiality.VALUES)"
          label="密等"
        />
        <div
          v-if="
            parentValue.confidentiality &&
            parentValue.confidentiality.firebase === DocumentConfidentiality.Confidential.firebase &&
            !hideAudience
          "
        >
          <q-select
            v-model="parentValue.viewers"
            label="指定閱覽人 (可多選，留空代表僅特定幹部可見)"
            :option-label="(o) => o.translation"
            :options="Object.values(DocumentSpecificIdentity.VALUES)"
            multiple
            use-chips
          />
          <q-toggle :model-value="hasDeclassifyAt" @update:model-value="updateHasDeclassifyAt" label="設定解密時間" />
          <div v-if="hasDeclassifyAt" class="row q-gutter-sm">
            <q-date :model-value="declassifyDate" class="col" mask="YYYY-MM-DD" @update:model-value="updateDeclassifyDate" />
            <q-time :model-value="declassifyTime" class="col" format24h mask="HH:mm" @update:model-value="updateDeclassifyTime" />
          </div>
        </div>
        <q-input
          v-if="isJudicial"
          :error="prosecutionError !== null"
          :error-message="prosecutionError ?? undefined"
          :model-value="prosecutionText"
          label="一審案號、啟字或上字公文字號或連結"
          @update:model-value="updateProsecutionId"
        />
        <template v-if="offerShare">
          <q-checkbox v-model="shareWithJudicialCommittee" label="提供評議委員會共編權限" />
          <div class="text-caption text-grey-7">
            僅限持有「評議委員會」身分的帳號，主任委員、副主任委員、評議委員等身分不在內。未發布的草稿不會列在對方的公文管理清單，請將網址告知對方。
          </div>
        </template>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="取消" @click="$emit('canceled')" />
        <q-btn color="primary" :disable="isJudicial && prosecutionError !== null" label="確定" unelevated @click="submit" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import * as models from 'src/ts/models.ts';
import { DocumentConfidentiality, DocumentGeneralIdentity, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { canNameDocument, isLawsuitKey } from 'src/ts/shared-utils.ts';
import ListEditor from 'components/ListEditor.vue';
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
const hideAudience = computed(
  () => isOrder.value || isAnnouncement.value || parentValue.value.type.firebase.startsWith('JudicialCommittee') || isMeetingRecord.value,
);
const isMeetingNotice = computed(() => parentValue.value.type.firebase == DocumentType.MeetingNotice.firebase);
const isMeetingRecord = computed(() => parentValue.value.type.firebase == DocumentType.Record.firebase);
const isOrder = computed(() => parentValue.value.type.firebase == DocumentType.Order.firebase);
const isAnnouncement = computed(() => parentValue.value.type.firebase == DocumentType.Announcement.firebase);
const isJudicial = computed(() => parentValue.value.type.judicialCommitteeOnly);
// A date field edited through a separate date picker and time picker: the text each shows, and what to do when either is changed. The Date is
// changed in place (a new one is stored first only when there was none), exactly as it always was.
//TODO: fix/why doesn't the date selector update while the data does?
function dateTimeField(field: 'meetingTime' | 'declassifyAt') {
  const dateText = computed(() => date.formatDate(parentValue.value[field] ?? new Date(), 'YYYY-MM-DD'));
  const timeText = computed(() => date.formatDate(parentValue.value[field] ?? new Date(), 'HH:mm'));

  function updateDate(dt: string) {
    const d = dt.split('-');
    if (parentValue.value[field] == null || d.length < 3) {
      parentValue.value[field] = new Date();
    }
    parentValue.value[field]?.setFullYear(parseInt(d[0]!), parseInt(d[1]!) - 1, parseInt(d[2]!));
  }

  function updateTime(tm: string | null) {
    if (tm == null) return;
    const t = tm.split(':');
    if (parentValue.value[field] == null || t.length < 2) {
      parentValue.value[field] = new Date();
    }
    parentValue.value[field]?.setHours(parseInt(t[0]!), parseInt(t[1]!), 0);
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
