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
    <div v-else-if="loadError" class="sheet empty-state" role="alert">
      <q-icon :name="matLock" size="40px" />
      <h2>無法載入帳號列表</h2>
      <p>{{ loadError }}</p>
    </div>
    <PeopleList
      v-else
      :loading="loading"
      :people="people"
      add-label="新增帳號"
      search-hint="搜尋姓名、電子郵件或身分"
      noun="帳號"
      unit="個帳號"
      @add="add"
      @edit="edit"
      @remove="del"
    />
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
import { matLock } from '@quasar/extras/material-icons';
import { computed, reactive, ref, watch } from 'vue';
import type { User } from 'src/ts/models.ts';
import type { Person } from 'src/ts/people-list.ts';
import PeopleList from 'components/manage/PeopleList.vue';
import { currentReader, getAllUsers } from 'src/ts/auth.ts';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { confirmAction } from 'src/ts/confirm.ts';
import FormDialog from 'components/FormDialog.vue';
import SignInPrompt from 'components/SignInPrompt.vue';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import RoleSelect from 'components/RoleSelect.vue';

const loading = ref(true);
const action = ref('');
const targetUser = reactive({} as User);
const accounts = reactive([] as User[]);
const loadError = ref('');
const people = computed<Person[]>(() => accounts.map((a) => ({ id: a.uid, name: a.name, email: a.email, roles: a.roles })));
const dialog = computed(() => {
  return action.value === 'edit' || action.value === 'add';
});
const emailRef = ref();

async function load() {
  loading.value = true;
  loadError.value = '';
  accounts.length = 0; // Typescript magic
  try {
    for (const acc of await getAllUsers()) {
      accounts.push(acc);
    }
  } catch (e) {
    // Nothing awaits this, so a rejection here would escape as an unhandled one
    // (LEGISLATION-D) and leave the list spinning. A visitor without the account-manager
    // role is told so rather than reported.
    const { message, report } = explainFunctionError(e, '無法載入帳號列表');
    loadError.value = message;
    notifyError(message, e, { report });
  } finally {
    loading.value = false;
  }
}

function edit(uid: string) {
  const row = accounts.find((a) => a.uid === uid);
  if (!row) return;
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

function del(uid: string) {
  const row = accounts.find((a) => a.uid === uid);
  if (!row) return;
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

// Once it is known who is asking, and again when that changes: signing in on this page fills the list.
watch(
  currentReader,
  (reader) => {
    if (reader) void load();
    else accounts.length = 0;
  },
  { immediate: true },
);
</script>
