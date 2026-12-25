<template>
  <FormDialog
    v-model="dialogModel"
    description="權限由低到高：檢視者可閱覽，編輯者可編輯內容與資訊，管理者還能管理協作者。按「儲存」後才會生效。"
    title="管理協作者"
    @submit="save"
  >
    <fieldset class="form-group">
      <legend>新增協作者</legend>
      <q-btn-toggle
        v-model="addKind"
        :options="[
          { label: '電子郵件', value: 'email' },
          { label: '角色', value: 'role' },
        ]"
        aria-label="用什麼新增"
        class="segmented self-start"
        no-caps
        unelevated
        @update:model-value="(kind) => trackChoice('manage_collaborator_kind', kind)"
      />
      <div class="field-row">
        <q-input v-if="addKind === 'email'" v-model="addEmail" label="電子郵件" outlined type="email" @keyup.enter="addGrantee" />
        <q-select v-else v-model="addRole" :option-label="(o) => o.translation" :options="roleOptions" label="角色" outlined />
        <q-select v-model="addTier" :options="tierOptions" class="collaborators__tier" emit-value label="權限" map-options outlined />
      </div>
      <q-checkbox v-if="addKind === 'email'" v-model="addNotify" label="寄通知信給對方（系統制式內容）" />
      <q-btn
        :disable="checking || (addKind === 'email' ? !addEmail.trim() : !addRole)"
        :icon="matAdd"
        :loading="checking"
        class="btn-tinted self-start"
        label="加入名單"
        no-caps
        unelevated
        @click="addGrantee"
      />
    </fieldset>

    <fieldset class="form-group">
      <legend>目前的協作者</legend>
      <p v-if="grantees.length === 0" class="field-note">尚無協作者。</p>
      <ul v-else class="surface rows collaborators">
        <li v-for="(g, i) in grantees" :key="g.kind + ':' + g.value">
          <q-avatar v-if="g.kind === 'email' && userInfo[g.value]?.photoURL" size="32px">
            <img :src="userInfo[g.value]?.photoURL || undefined" alt="" referrerpolicy="no-referrer" />
          </q-avatar>
          <q-icon v-else :name="granteeIcon(g)" class="text-label-2" size="32px" />
          <span class="collaborators__who">
            <b>{{ granteeLabel(g) }}</b>
            <small>{{ granteeCaption(g) }}<template v-if="g.isNew && g.kind === 'email' && g.notify">，儲存後寄通知</template></small>
          </span>
          <q-select
            v-model="g.tier"
            :aria-label="`${granteeLabel(g)}的權限`"
            :options="tierOptions"
            borderless
            dense
            emit-value
            map-options
            options-dense
          />
          <q-btn :aria-label="`移除${granteeLabel(g)}`" :icon="matClose" dense flat round @click="remove(i)" />
        </li>
      </ul>
    </fieldset>

    <fieldset v-if="isOwner" class="form-group">
      <q-expansion-item class="surface" header-class="text-negative" label="轉移所有權">
        <div class="form-group q-pa-md">
          <p class="field-note">把擁有者換成另一個人，您會改列為管理者。上面名單的變更也會一併儲存。</p>
          <q-input v-model="transferEmail" label="新擁有者的電子郵件" outlined type="email" />
          <q-btn :disable="!transferEmail.trim()" class="self-start" color="negative" label="轉移所有權" no-caps outline @click="confirmTransfer" />
        </div>
      </q-expansion-item>
    </fieldset>
  </FormDialog>
</template>

<script lang="ts" setup>
import { icon } from 'src/ts/icons.ts';
import { matAccountCircle, matAdd, matBadge, matClose } from '@quasar/extras/material-icons';
import { computed, ref, watch } from 'vue';
import { doc as firestoreDoc, updateDoc } from 'firebase/firestore';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { DocumentSpecificIdentity } from 'src/ts/models.ts';
import type * as models from 'src/ts/models.ts';
import { stamp } from 'src/ts/document-actions.ts';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { useFunctionAsync } from 'src/boot/vuefire.ts';
import { Loading } from 'quasar';
import { confirmAction } from 'src/ts/confirm.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import FormDialog from 'components/FormDialog.vue';

const props = defineProps<{
  modelValue: boolean;
  doc: models.Document;
  docId: string;
  isOwner: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const dialogModel = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const roleOptions = Object.values(DocumentSpecificIdentity.VALUES);
type Identity = (typeof roleOptions)[number];
type Tier = 'viewer' | 'editor' | 'manager';

const tierOptions = [
  { label: '檢視者', value: 'viewer' },
  { label: '編輯者', value: 'editor' },
  { label: '管理者', value: 'manager' },
];

// One unified entry per grantee. `value` is a role firebase string (kind 'role') or an email
// (kind 'email'). `isNew`/`notify` track grants added this session that opted into a notification.
interface Grantee {
  kind: 'role' | 'email';
  value: string;
  tier: Tier;
  isNew: boolean;
  notify: boolean;
}

interface UserInfo {
  exists: boolean;
  displayName: string | null;
  photoURL: string | null;
}

const grantees = ref<Grantee[]>([]);
const addKind = ref<'role' | 'email'>('email');
const addRole = ref<Identity | null>(null);
const addEmail = ref('');
const addTier = ref<Tier>('viewer');
const addNotify = ref(true);
const transferEmail = ref('');
// email → Firebase Auth account info (existence + avatar), fetched via the lookupUsersByEmail
// Cloud Function. `checking` gates the add button while a lookup is in flight.
const userInfo = ref<Record<string, UserInfo>>({});
const checking = ref(false);

// `viewers` is persisted as Identity instances on the model; the editor/manager role arrays are raw
// firebase strings. Normalize all role lists to firebase strings.
function asFirebaseStrings(values: (string | Identity)[] | undefined): string[] {
  return (values ?? []).map((v) => (typeof v === 'string' ? v : v.firebase)).filter((v): v is string => !!v);
}

function buildList(): Grantee[] {
  const d = props.doc;
  const out: Grantee[] = [];
  const pushRoles = (vals: (string | Identity)[] | undefined, tier: Tier) =>
    asFirebaseStrings(vals).forEach((value) => out.push({ kind: 'role', value, tier, isNew: false, notify: false }));
  const pushEmails = (vals: string[] | undefined, tier: Tier) =>
    (vals ?? []).forEach((value) => out.push({ kind: 'email', value, tier, isNew: false, notify: false }));
  pushRoles(d.viewers, 'viewer');
  pushEmails(d.viewerEmails, 'viewer');
  pushRoles(d.editorRoles, 'editor');
  pushEmails(d.editorEmails, 'editor');
  pushRoles(d.managerRoles, 'manager');
  pushEmails(d.managerEmails, 'manager');
  return out;
}

// Seed the editable list only on the closed→open transition. We deliberately do NOT depend on
// props.doc here: vuefire reassigns docu.value to a fresh object on every snapshot, so watching it
// would clobber the user's unsaved edits whenever any concurrent write touches this document.
watch(
  () => props.modelValue,
  (open, wasOpen) => {
    if (!open || wasOpen) return;
    grantees.value = buildList();
    userInfo.value = {};
    // Populate avatars for existing email grantees. Best-effort: a lookup failure must not break the dialog.
    void fetchUsers(grantees.value.filter((g) => g.kind === 'email').map((g) => g.value)).catch(() => {});
    addKind.value = 'email';
    addRole.value = null;
    addEmail.value = '';
    addTier.value = 'viewer';
    addNotify.value = true;
    transferEmail.value = '';
    checking.value = false;
  },
  { immediate: true },
);

function roleLabel(fb: string): string {
  return DocumentSpecificIdentity.VALUES[fb]?.translation ?? fb;
}
function granteeLabel(g: Grantee): string {
  return g.kind === 'role' ? roleLabel(g.value) : g.value;
}
// A role is shown with its department's (category's) icon; an email without a resolved avatar falls
// back to a generic person icon.
function granteeIcon(g: Grantee): string {
  // `generic.icon` is a models.ts ligature name, so it has to go through the SVG bridge;
  // the two fallbacks are already SVG path data.
  if (g.kind === 'role') return icon(DocumentSpecificIdentity.VALUES[g.value]?.generic.icon) ?? matBadge;
  return matAccountCircle;
}
function granteeCaption(g: Grantee): string {
  if (g.kind === 'role') return '角色';
  return userInfo.value[g.value]?.displayName || '電子郵件';
}

// Resolve account info for emails not already cached. Callers that need a definitive existence
// answer (add / transfer) await this and handle a throw; the on-open avatar population ignores failures.
async function fetchUsers(emails: string[]): Promise<void> {
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))].filter((e) => !(e in userInfo.value));
  if (wanted.length === 0) return;
  const fn = await useFunctionAsync('lookupUsersByEmail');
  const res = await fn({ emails: wanted });
  userInfo.value = { ...userInfo.value, ...(res.data as { users: Record<string, UserInfo> }).users };
}

async function emailHasAccount(email: string): Promise<boolean> {
  await fetchUsers([email]);
  return userInfo.value[email]?.exists ?? false;
}

async function addGrantee() {
  if (addKind.value === 'role') {
    if (!addRole.value) return;
    const fb = addRole.value.firebase;
    const existing = grantees.value.find((g) => g.kind === 'role' && g.value === fb);
    if (existing) existing.tier = addTier.value;
    else grantees.value.push({ kind: 'role', value: fb, tier: addTier.value, isNew: true, notify: false });
    addRole.value = null;
  } else {
    const email = addEmail.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      notifyError('請輸入有效的電子郵件');
      return;
    }
    // Block granting access to an address with no account — it could never sign in to use the grant.
    checking.value = true;
    let exists: boolean;
    try {
      exists = await emailHasAccount(email);
    } catch (e) {
      notifyError('無法驗證此電子郵件帳號，請稍後再試', e);
      return;
    } finally {
      checking.value = false;
    }
    if (!exists) {
      notifyError('此電子郵件尚未註冊帳號，無法新增為協作者');
      return;
    }
    const existing = grantees.value.find((g) => g.kind === 'email' && g.value === email);
    if (existing) {
      existing.tier = addTier.value;
      existing.notify = existing.notify || addNotify.value;
    } else {
      grantees.value.push({ kind: 'email', value: email, tier: addTier.value, isNew: true, notify: addNotify.value });
    }
    addEmail.value = '';
  }
}

function remove(i: number) {
  grantees.value.splice(i, 1);
}

// Project the unified grantee list back into the six persisted arrays, by tier and kind.
const rolesForTier = (tier: Tier) => grantees.value.filter((g) => g.kind === 'role' && g.tier === tier).map((g) => g.value);
const emailsForTier = (tier: Tier) => grantees.value.filter((g) => g.kind === 'email' && g.tier === tier).map((g) => g.value);
function collaboratorArrays() {
  return {
    viewers: rolesForTier('viewer'),
    viewerEmails: emailsForTier('viewer'),
    editorRoles: rolesForTier('editor'),
    editorEmails: emailsForTier('editor'),
    managerRoles: rolesForTier('manager'),
    managerEmails: emailsForTier('manager'),
  };
}

async function save() {
  Loading.show();
  try {
    await updateDoc(firestoreDoc(documentsCollection(), props.docId), {
      ...collaboratorArrays(),
      ...stamp(),
    });
  } catch (e) {
    notifyError('儲存協作者失敗', e);
    Loading.hide();
    return;
  }

  // Send opt-in notifications only for newly-added email grantees that requested one. A failure here
  // must not undo the (already-saved) permission change — surface it but still report success.
  const toNotify = [...new Set(grantees.value.filter((g) => g.kind === 'email' && g.isNew && g.notify).map((g) => g.value))];
  if (toNotify.length > 0) {
    try {
      const fn = await useFunctionAsync('notifyDocumentAccess');
      await fn({ docId: props.docId, emails: toNotify });
    } catch (e) {
      Loading.hide();
      // Keep this message — the access change did land, which the generic explanation would not
      // say — and take only the verdict on whether Sentry should hear about it.
      const { report } = explainFunctionError(e, '');
      notifyError('權限已更新，但寄送通知失敗', e, { report });
      dialogModel.value = false;
      return;
    }
  }
  Loading.hide();
  notifySuccess('已更新協作者');
  dialogModel.value = false;
}

function confirmTransfer() {
  confirmAction(
    { title: '轉移所有權', message: `把這份公文的所有權轉移給 ${transferEmail.value.trim()}？這個動作無法復原。`, ok: '轉移所有權', danger: true },
    () => void transferOwnership(),
  );
}

async function transferOwnership() {
  const newOwner = transferEmail.value.trim().toLowerCase();
  if (!newOwner) return;
  // The new owner must have an account, otherwise they could never sign in to manage the document.
  let exists: boolean;
  try {
    exists = await emailHasAccount(newOwner);
  } catch (e) {
    notifyError('無法驗證新擁有者帳號，請稍後再試', e);
    return;
  }
  if (!exists) {
    notifyError('此電子郵件尚未註冊帳號，無法轉移所有權');
    return;
  }
  const oldOwner = props.doc.authorEmail;
  // Persist the full collaborator state (so in-session edits aren't dropped) alongside the
  // ownership change. Keep the previous owner as a manager so they don't lose access, and drop the
  // new owner from the manager list since they're now the author.
  const managers = new Set(emailsForTier('manager'));
  if (oldOwner && oldOwner !== 'legacy') managers.add(oldOwner.toLowerCase());
  managers.delete(newOwner);
  const transferred = await withLoading(
    () =>
      updateDoc(firestoreDoc(documentsCollection(), props.docId), {
        ...collaboratorArrays(),
        authorEmail: newOwner,
        managerEmails: [...managers],
        ...stamp(),
      }),
    '轉移所有權失敗',
  );
  if (!transferred) return;
  notifySuccess('已轉移所有權');
  dialogModel.value = false;
}
</script>

<style lang="scss">
.collaborators {
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px 6px 12px;
  }

  &__who {
    flex: 1;
    min-width: 0;

    b,
    small {
      display: block;
      overflow-wrap: anywhere;
    }

    b {
      font-weight: 600;
    }

    small {
      color: var(--label-2);
    }
  }

  &__tier {
    flex: 0 1 130px !important;
  }
}
</style>
