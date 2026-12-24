<template>
  <LegislationPage manage>
    <template v-slot:actions>
      <q-btn :icon="matAdd" color="primary" label="新增法令" unelevated @click="add" />
    </template>
  </LegislationPage>
  <LegislationDialog v-model="target" :action="action" @canceled="action = null" @submit="submit" />
</template>

<script lang="ts" setup>
import { matAdd } from '@quasar/extras/material-icons';
import LegislationPage from 'pages/legislation/LegislationPage.vue';
import { reactive, ref } from 'vue';
import type { Addendum, LegislationHistory, Legislation, LegislationContent } from 'src/ts/models.ts';
import { LegislationCategory } from 'src/ts/models.ts';
import { legislationDocument } from 'src/ts/model-converters.ts';
import { firestoreDb } from 'src/ts/firestore-db.ts';
import { nextLegislationId } from 'src/ts/legislation-editing.ts';
import { date } from 'quasar';
import LegislationDialog from 'components/legislation/LegislationDialog.vue';
import { useRouter } from 'vue-router';
import { collection, getDocs, setDoc } from 'firebase/firestore';
import { notifySuccess } from 'src/ts/utils.ts';
import { withLoading } from 'src/ts/with-loading.ts';

const action = ref<'add' | null>(null);

const target = reactive({} as { name: string; category: LegislationCategory; createdAt: string; preface?: string });
const router = useRouter();

function add() {
  target.name = '';
  target.category = LegislationCategory.StudentCouncil;
  target.createdAt = date.formatDate(new Date(), 'YYYY-MM-DD');
  action.value = 'add';
}

async function submit() {
  await withLoading(async () => {
    const db = firestoreDb();
    // The next number is read now, once, rather than followed by a live listener that every visit to this page would keep open: the IDs only
    // matter at the moment a law is created, and a read made then cannot be stale or still loading.
    const existing = await getDocs(collection(db, 'legislation'));
    const id = nextLegislationId(
      existing.docs.map((d) => d.id),
      target.category.idPrefix,
    );
    await setDoc(legislationDocument(id, db), {
      ...target,
      // Not written back into target: after a failed write the dialog is still open, and its date field shows that text.
      createdAt: date.extractDate(target.createdAt, 'YYYY-MM-DD'),
      history: [] as LegislationHistory[],
      content: [] as LegislationContent[],
      addendum: [] as Addendum[],
      attachments: [] as string[],
    } as unknown as Legislation);
    action.value = null;
    notifySuccess('新增法令成功');
    await router.push(`/manage/legislation/${id}`);
  }, '新增法令失敗');
}
</script>
