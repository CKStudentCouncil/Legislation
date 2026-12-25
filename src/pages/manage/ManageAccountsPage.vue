<template>
  <q-page class="page-container">
    <header class="page-head">
      <h1 class="page-title">帳號管理</h1>
      <q-tabs class="segmented-nav" dense no-caps>
        <q-route-tab exact label="帳戶" to="/manage/accounts" />
        <q-route-tab label="郵寄清單" to="/manage/accounts/mailing_list" />
      </q-tabs>
    </header>
    <SignInPrompt v-if="currentReader === null" />
    <q-table
      v-else
      :columns="columns"
      :filter="filter"
      :loading="loading"
      :rows="Object.values(accounts)"
      bordered
      class="surface stacked-on-phones"
      flat
      color="primary"
      row-key="email"
    >
      <template v-slot:top-right>
        <div class="row justify-end q-gutter-sm">
          <q-btn :icon="matAdd" color="primary" label="新增帳號" unelevated @click="add" />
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
              <q-chip v-for="role of col.value" :key="role" :label="DocumentSpecificIdentity.VALUES[role]?.translation" />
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
    :submit-label="action === 'edit' ? '儲存' : '建立帳號'"
    :title="action === 'edit' ? '編輯帳號' : '新增帳號'"
    @cancel="action = ''"
    @submit="submit()"
  >
    <div class="form-group">
      <q-input v-model="targetUser.name" :disable="action == 'edit'" :readonly="action == 'edit'" label="姓名" outlined />
      <q-input
        ref="emailRef"
        v-model="targetUser.email"
        :disable="action == 'edit'"
        :readonly="action == 'edit'"
        :rules="['email']"
        error-message="請輸入有效的電子郵件地址"
        label="電子郵件"
        outlined
        type="email"
      />
      <RoleSelect v-model="targetUser.roles" />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
import { matAdd, matDelete, matEdit, matSearch } from '@quasar/extras/material-icons';
import { computed, reactive, ref, watch } from 'vue';
import type { User } from 'src/ts/models.ts';
import { DocumentSpecificIdentity } from 'src/ts/models.ts';
import { currentReader, getAllUsers } from 'src/ts/auth.ts';
import { useFunctionAsync } from 'boot/vuefire.ts';
import type { QTableColumn } from 'quasar';
import { confirmAction } from 'src/ts/confirm.ts';
import FormDialog from 'components/FormDialog.vue';
import SignInPrompt from 'components/SignInPrompt.vue';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import RoleSelect from 'components/RoleSelect.vue';

const columns = [
  { name: 'name', label: '姓名', field: 'name', sortable: true, align: 'left' },
  { name: 'roles', label: '身分', field: 'roles', sortable: true, align: 'left' },
  { name: 'email', label: '電子郵件', field: 'email', sortable: true, align: 'left' },
] as QTableColumn[];
const loading = ref(true);
const action = ref('');
const targetUser = reactive({} as User);
const accounts = reactive([] as User[]);
const filter = ref('');
const dialog = computed(() => {
  return action.value === 'edit' || action.value === 'add';
});
const emailRef = ref();

async function load() {
  loading.value = true;
  accounts.length = 0; // Typescript magic
  try {
    for (const acc of await getAllUsers()) {
      accounts.push(acc);
    }
  } catch (e) {
    // Nothing awaits this, so a rejection here would escape as an unhandled one
    // (LEGISLATION-D) and leave the table spinning. A visitor without the account-manager
    // role is told so rather than reported.
    const { message, report } = explainFunctionError(e, '無法載入帳號列表');
    notifyError(message, e, { report });
  } finally {
    loading.value = false;
  }
}

function edit(row: any) {
  action.value = 'edit';
  targetUser.name = row.name;
  targetUser.email = row.email;
  targetUser.roles = row.roles;
  targetUser.uid = row.uid;
}

function add() {
  action.value = 'add';
  targetUser.name = '';
  targetUser.email = '';
  targetUser.roles = [];
  targetUser.uid = '';
}

async function submit() {
  if (emailRef.value.validate() !== true) return;
  const saved = await withLoading(
    async () => {
      if (action.value === 'edit') {
        const editUserFn = await useFunctionAsync('editUser');
        await editUserFn({
          uid: targetUser.uid,
          claims: {
            roles: targetUser.roles,
          },
        });
      } else if (action.value === 'add') {
        const addUserFn = await useFunctionAsync('addUser');
        await addUserFn(targetUser);
      }
    },
    '更新失敗',
    { explain: explainFunctionError },
  );
  if (!saved) return;
  action.value = '';
  await load();
  notifySuccess('帳號資料已更新');
}

function del(row: any) {
  confirmAction({ title: '刪除帳號', message: `確定要刪除 ${row.email} 的帳號嗎？刪除後無法復原。`, ok: '刪除帳號', danger: true }, async () => {
    const deleted = await withLoading(
      async () => {
        const deleteUserFn = await useFunctionAsync('deleteUser');
        await deleteUserFn({ uid: row.uid });
      },
      '刪除失敗',
      { explain: explainFunctionError },
    );
    if (!deleted) return;
    await load();
    notifySuccess('成功刪除帳號');
  });
}

// Once it is known who is asking, and again when that changes: signing in on this page fills the table.
watch(
  currentReader,
  (reader) => {
    if (reader) void load();
    else accounts.length = 0;
  },
  { immediate: true },
);
</script>
