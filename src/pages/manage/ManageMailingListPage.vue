<template>
  <q-page class="page-container">
    <header class="page-head">
      <h1 class="page-title">郵寄清單管理</h1>
      <q-tabs class="segmented-nav" dense no-caps>
        <q-route-tab exact label="帳戶" to="/manage/accounts" />
        <q-route-tab label="郵寄清單" to="/manage/accounts/mailing_list" />
      </q-tabs>
    </header>
    <q-table
      v-if="mailingList"
      :columns="columns"
      :filter="filter"
      :loading="!mailingList"
      :rows="mailingList?.main"
      bordered
      class="surface"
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
  <q-dialog v-model="dialog">
    <q-card class="dialog-md">
      <q-card-section>
        <h6 class="q-ma-none">編輯郵寄標的</h6>
      </q-card-section>
      <q-card-section>
        <q-input v-model="target.email" :disable="action == 'edit'" :readonly="action == 'edit'" label="Email" />
        <RoleSelect v-model="target.roles" :firebase="false" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="取消" @click="action = ''" />
        <q-btn color="primary" flat label="儲存" @click="submit()" />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog v-model="bulkAction">
    <q-card class="dialog-md">
      <q-card-section>
        <h6 class="q-ma-none">批次新增郵寄標的</h6>
      </q-card-section>
      <q-card-section>
        <q-input v-model="bulkEmail" label="Email (每行一個)" type="textarea" />
        <RoleSelect v-model="bulkRole" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="取消" @click="bulkAction = false" />
        <q-btn color="primary" flat label="儲存" @click="bulkSubmit()" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts" setup>
import { matAdd, matAddToPhotos, matDelete, matEdit, matPlaylistRemove, matSearch } from '@quasar/extras/material-icons';
import type { DocumentSpecificIdentity } from 'src/ts/models.ts';
import { convertMailingListEntryToFirebase } from 'src/ts/models.ts';
import { mailingListDoc, useMailingList } from 'src/ts/model-converters.ts';
import type { QTableColumn } from 'quasar';
import { Dialog } from 'quasar';
import { computed, reactive, ref } from 'vue';
import RoleSelect from 'components/RoleSelect.vue';
import { notifySuccess } from 'src/ts/utils.ts';
import { withLoading } from 'src/ts/with-loading.ts';
import { arrayRemove, arrayUnion, updateDoc } from 'firebase/firestore';

const columns = [
  { name: 'email', label: 'Email', field: 'email', sortable: true, align: 'left' },
  { name: 'roles', label: '身分', field: 'roles', sortable: true, align: 'left' },
] as QTableColumn[];
const mailingList = useMailingList();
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
  Dialog.create({
    title: '刪除郵寄標的',
    message: '確定要刪除此郵寄標的嗎？',
    cancel: true,
    persistent: true,
  }).onOk(async () => {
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
  Dialog.create({
    title: '批次刪除郵寄標的',
    message: '請勾選要刪除的郵寄標的，預設全選除了目前登入之郵寄標的',
    options: {
      type: 'checkbox',
      model: mailingList.value!.main.map((a) => a.email),
      items: mailingList.value!.main.map((a) => ({ label: a.email, value: a.email })),
    },
    cancel: true,
    persistent: true,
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
