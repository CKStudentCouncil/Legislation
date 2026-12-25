<template>
  <q-page class="page-container">
    <header class="page-head">
      <h1 class="page-title">郵寄清單管理</h1>
      <q-tabs class="segmented-nav" dense no-caps>
        <q-route-tab exact label="帳戶" to="/manage/accounts" />
        <q-route-tab label="郵寄清單" to="/manage/accounts/mailing_list" />
      </q-tabs>
    </header>
    <SignInPrompt v-if="currentReader === null" />
    <div v-else-if="loadError" class="sheet empty-state" role="alert">
      <q-icon :name="matLock" size="40px" />
      <h2>無法讀取郵寄清單</h2>
      <p>這個帳號沒有管理郵寄清單的權限。</p>
    </div>
    <div v-else-if="!mailingList" class="empty-state" role="status"><q-spinner aria-label="載入中" color="primary" size="32px" /></div>
    <q-table
      v-else
      :columns="columns"
      :filter="filter"
      :rows="mailingList?.main"
      bordered
      class="surface stacked-on-phones"
      flat
      color="primary"
      row-key="email"
    >
      <template v-slot:top-right>
        <div class="row justify-end q-gutter-sm">
          <q-btn :icon="matAddToPhotos" class="btn-tinted" label="批次新增" unelevated @click="bulkAdd" />
          <q-btn :icon="matPlaylistRemove" class="btn-tinted" label="批次刪除" unelevated @click="bulkRemoveUser" />
          <q-btn :icon="matAdd" color="primary" label="新增郵寄標的" unelevated @click="add" />
          <q-input v-model="filter" dense label="搜尋">
            <template v-slot:append>
              <q-icon :name="matSearch" />
            </template>
          </q-input>
        </div>
      </template>
      <template v-slot:body="props">
        <q-tr :props="props">
          <q-td v-for="col in props.cols" :key="col.name" :props="props">
            <div v-if="col.name !== 'roles'">{{ col.value }}</div>
            <div v-else>
              <q-chip v-for="role of col.value" :key="role" :label="role.translation" />
            </div>
          </q-td>
          <q-td key="actions" style="text-align: right">
            <q-btn :aria-label="`編輯 ${props.row.email}`" :icon="matEdit" flat round @click="edit(props.row)">
              <q-tooltip>編輯</q-tooltip>
            </q-btn>
            <q-btn :aria-label="`刪除 ${props.row.email}`" :icon="matDelete" color="negative" flat round @click="del(props.row)">
              <q-tooltip>刪除</q-tooltip>
            </q-btn>
          </q-td>
        </q-tr>
      </template>
    </q-table>
  </q-page>
  <FormDialog
    :model-value="dialog"
    :submit-disable="!target.email.trim()"
    :submit-label="action === 'edit' ? '儲存' : '新增'"
    :title="action === 'edit' ? '編輯郵寄標的' : '新增郵寄標的'"
    @cancel="action = ''"
    @submit="submit()"
  >
    <div class="form-group">
      <q-input v-model="target.email" :disable="action == 'edit'" :readonly="action == 'edit'" label="電子郵件" outlined type="email" />
      <RoleSelect v-model="target.roles" :firebase="false" />
    </div>
  </FormDialog>
  <FormDialog v-model="bulkAction" :submit-disable="!bulkEmail.trim()" submit-label="全部新增" title="批次新增郵寄標的" @submit="bulkSubmit()">
    <div class="form-group">
      <q-input v-model="bulkEmail" autogrow label="電子郵件（每行一個）" outlined type="textarea" />
      <RoleSelect v-model="bulkRole" />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
import { matAdd, matAddToPhotos, matDelete, matEdit, matLock, matPlaylistRemove, matSearch } from '@quasar/extras/material-icons';
import type { DocumentSpecificIdentity } from 'src/ts/models.ts';
import { convertMailingListEntryToFirebase } from 'src/ts/models.ts';
import { mailingListDoc } from 'src/ts/model-converters.ts';
import { useDocument } from 'vuefire';
import { currentReader, loggedInUser } from 'src/ts/auth.ts';
import { confirmAction } from 'src/ts/confirm.ts';
import FormDialog from 'components/FormDialog.vue';
import SignInPrompt from 'components/SignInPrompt.vue';
import type { QTableColumn } from 'quasar';
import { Dialog } from 'quasar';
import { computed, reactive, ref, watch } from 'vue';
import RoleSelect from 'components/RoleSelect.vue';
import { notifySuccess } from 'src/ts/utils.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { arrayRemove, arrayUnion, updateDoc } from 'firebase/firestore';

const columns = [
  { name: 'email', label: '電子郵件', field: 'email', sortable: true, align: 'left' },
  { name: 'roles', label: '身分', field: 'roles', sortable: true, align: 'left' },
] as QTableColumn[];
// Asked for once it is known who is asking: a read sent while the sign-in is still being restored is refused and never retried.
const listRef = computed(() => (currentReader.value ? mailingListDoc() : null));
const { data: mailingList, error: loadError, promise: listRead } = useDocument(listRef);
// The page shows a refusal itself; without this the same one also surfaces as an unhandled rejection, which Sentry records as a fault.
watch(listRead, (read) => void read?.catch(() => {}), { immediate: true });
const filter = ref('');
const action = ref('' as 'edit' | 'add' | '');
const bulkAction = ref(false);
const dialog = computed(() => {
  return action.value === 'edit' || action.value === 'add';
});
const target = reactive({
  email: '',
  roles: [] as DocumentSpecificIdentity[],
  index: 0,
});
const bulkEmail = ref('');
const bulkRole = ref<string[]>([]);

function add() {
  action.value = 'add';
  target.email = '';
  target.roles = [];
}

function bulkAdd() {
  bulkEmail.value = '';
  bulkRole.value = [];
  bulkAction.value = true;
}

function edit(row: any) {
  action.value = 'edit';
  target.email = row.email;
  target.roles = row.roles;
  target.index = mailingList.value!.main.findIndex((e) => e.email === row.email);
}

function del(row: any) {
  confirmAction({ title: '刪除郵寄標的', message: `之後的通知信不會再寄給 ${row.email}。確定刪除？`, ok: '刪除', danger: true }, async () => {
    const ok = await withLoading(
      () =>
        updateDoc(mailingListDoc(), {
          main: arrayRemove(convertMailingListEntryToFirebase(row)),
        }),
      '刪除失敗',
    );
    if (ok) notifySuccess('成功刪除郵寄標的');
  });
}

async function submit() {
  const ok = await withLoading(async () => {
    if (action.value === 'edit') {
      mailingList.value!.main[target.index] = target;
      await updateDoc(mailingListDoc(), {
        main: mailingList.value!.main.map(convertMailingListEntryToFirebase),
      });
    } else if (action.value === 'add') {
      await updateDoc(mailingListDoc(), {
        main: arrayUnion(convertMailingListEntryToFirebase(target)),
      });
    }
  }, '更新失敗');
  if (!ok) return;
  action.value = '';
  notifySuccess('郵寄標的已更新');
}

async function bulkSubmit() {
  const ok = await withLoading(() => {
    const emails = bulkEmail.value
      .split('\n')
      .map((e) => e.trim())
      .filter((e) => !!e);
    const roles = bulkRole.value;
    return updateDoc(mailingListDoc(), {
      main: arrayUnion(
        ...emails.map((email) => {
          return { email, roles };
        }),
      ),
    });
  }, '批次新增失敗');
  if (!ok) return;
  bulkAction.value = false;
  notifySuccess('成功批次新增郵寄標的');
}

function bulkRemoveUser() {
  // Everyone but whoever is doing this starts ticked, for clearing the list at the end of a term, as the message says.
  Dialog.create({
    title: '批次刪除郵寄標的',
    message: '勾選要刪除的郵寄標的。預設勾選您自己以外的所有人。',
    options: {
      type: 'checkbox',
      model: mailingList.value!.main.map((a) => a.email).filter((email) => email !== loggedInUser.value?.email),
      items: mailingList.value!.main.map((a) => ({ label: a.email, value: a.email })),
    },
    cancel: { label: '取消', flat: true, noCaps: true },
    ok: { label: '刪除勾選的項目', color: 'negative', unelevated: true, noCaps: true },
  }).onOk(async (data: any) => {
    const ok = await withLoading(
      () =>
        updateDoc(mailingListDoc(), {
          main: mailingList.value!.main.filter((a) => !data.includes(a.email)).map(convertMailingListEntryToFirebase),
        }),
      '刪除失敗',
    );
    if (ok) notifySuccess('郵寄標的已批次刪除');
  });
}
</script>
