<template>
  <q-page class="page-container-narrow">
    <JudicialNav />

    <section aria-labelledby="lawsuit-by-number" class="surface lawsuit-panel">
      <h2 id="lawsuit-by-number" class="lawsuit-panel__title">依案件號查詢</h2>
      <q-form class="lawsuit-form" @submit="searchById">
        <q-option-group
          v-model="courtType"
          :options="courtTypeOptions"
          aria-label="法庭類型"
          class="lawsuit-form__wide"
          inline
          type="radio"
          @update:model-value="(value) => trackChoice('judicial_court', `court:${value}`)"
        />
        <q-select
          v-if="courtType === '一般法庭'"
          v-model="generalCaseType"
          :options="generalCaseTypeOptions"
          label="訴訟案件類型"
          outlined
          @update:model-value="(value) => trackChoice('judicial_court', `case:${value}`)"
        />
        <q-select
          v-if="courtType === '憲章法庭'"
          v-model="idPrefix"
          :options="constitutionalPrefixOptions"
          label="案件號字首"
          outlined
          @update:model-value="(value) => trackChoice('judicial_court', `prefix:${value}`)"
        />
        <q-select
          v-else
          v-model="idPrefix"
          :disable="!generalCaseType"
          :hint="generalCaseType ? undefined : '請先選擇案件類型'"
          :options="generalPrefixOptions"
          label="案件號字首"
          outlined
          @update:model-value="(value) => trackChoice('judicial_court', `prefix:${value}`)"
        />
        <q-input v-model="idNumber" label="案件號" outlined />
        <div class="lawsuit-form__wide lawsuit-form__submit">
          <q-btn :icon="matSearch" :loading="searching" color="primary" label="查詢案件" type="submit" unelevated />
          <span aria-live="polite" class="text-label-2">{{ casePreview ? `查詢 ${casePreview}` : '' }}</span>
        </div>
      </q-form>
    </section>

    <section aria-labelledby="lawsuit-by-reign" class="surface lawsuit-panel">
      <h2 id="lawsuit-by-reign" class="lawsuit-panel__title">依屆次瀏覽啟字公文</h2>
      <q-form class="lawsuit-reign" @submit="loadOptions">
        <q-input v-model="reign" :label="`屆次 (例：${getCurrentReign()})`" :rules="[isReign]" class="col" hide-bottom-space outlined />
        <q-btn class="btn-tinted lawsuit-reign__button" label="列出案件" type="submit" unelevated />
      </q-form>

      <div v-if="q" aria-live="polite" class="q-mt-md">
        <div v-if="pending" class="text-center q-pa-md"><q-spinner color="primary" size="32px" /></div>
        <p v-else-if="error" class="text-label-2 q-mb-none">無法讀取啟字公文，請稍後再試。</p>
        <p v-else-if="sortedOptions.length === 0" class="text-label-2 q-mb-none">查無啟字公文，請確認屆期正確。</p>
        <q-list v-else separator>
          <q-item v-for="doc of sortedOptions" :key="doc.id" v-ripple :to="lawsuitLink(doc)" class="lawsuit-option" clickable>
            <q-item-section>
              <q-item-label class="lawsuit-option__subject">{{ doc.subject }}</q-item-label>
              <q-item-label caption>{{ doc.getFullId() }}</q-item-label>
              <q-item-label :lines="2" caption>{{ stripHtml(doc.content).slice(0, 100) }}</q-item-label>
            </q-item-section>
            <q-item-section side><q-icon :name="matChevronRight" /></q-item-section>
          </q-item>
        </q-list>
      </div>
    </section>
  </q-page>
</template>

<script lang="ts" setup>
import { matChevronRight, matSearch } from '@quasar/extras/material-icons';
import JudicialNav from 'components/documents/JudicialNav.vue';
import { computed, ref, watch } from 'vue';
import { notifyError } from 'src/ts/utils.ts';
import { getMeta, stripHtml } from 'src/ts/text-utils.ts';
import { explainQueryError } from 'src/ts/firebase-errors.ts';
import { formatDocumentId, getCurrentReign } from 'src/ts/shared-utils.ts';
import { isReign } from 'src/ts/checks.ts';
import * as models from 'src/ts/models.ts';
import { DocumentConfidentiality } from 'src/ts/models.ts';
import { documentsCollection } from 'src/ts/model-converters.ts';
import { query, where } from 'firebase/firestore';
import { useCollection } from 'vuefire';
import { sortBy } from 'src/ts/sort-by.ts';
import { useRouter } from 'vue-router';
import { useMeta } from 'quasar';
import { useDocumentStore } from 'stores/document.ts';
import { currentReader } from 'src/ts/auth.ts';
import { isLawsuitKey } from 'src/ts/shared-utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';

const store = useDocumentStore();
const searching = ref(false);
const reign = ref(getCurrentReign());
const q = ref<any>(null);
// Once per search: a live listener on a reign's 啟字 list would stay open, and be re-read whole when its stream resumed, for as long as the
// reader stays on this page.
const { data: options, pending, error } = useCollection(q, { once: true });
const sortedOptions = computed(() => sortBy(options.value, (option: any) => option.idNumber));

const courtTypeOptions = [
  { label: '一般法庭', value: '一般法庭' },
  { label: '憲章法庭', value: '憲章法庭' },
];
const constitutionalPrefixOptions = ['憲字', '憲更字', '憲大字', '審大字', '憲大更字', '審大更字'];
const generalCaseTypeOptions = ['行政訴訟案件', '職務訴訟案件', '賠償訴訟案件', '確認訴訟案件', '選舉無效訴訟案件', '其他訴訟案件'];

const generalCasePrefixMap: Record<string, string[]> = {
  行政訴訟案件: ['政字', '政更字', '政上字', '政大字', '政大更字'],
  職務訴訟案件: ['職字', '職更字', '職上字', '職大字', '職大更字'],
  賠償訴訟案件: ['償字', '償更字', '償上字', '償大字', '償大更字'],
  確認訴訟案件: ['確字', '確更字', '確上字', '確大字', '確大更字'],
  選舉無效訴訟案件: ['選字', '選更字', '選上字', '選大字', '選大更字'],
  其他訴訟案件: ['訴字', '訴更字', '訴上字', '訴大字', '訴大更字'],
};

const courtType = ref<'憲章法庭' | '一般法庭'>('一般法庭');
const generalCaseType = ref<string | null>(null);
const idPrefix = ref('');
const idNumber = ref<string | number>('');
const router = useRouter();

// What the form will look for, shown beside the button once there is enough to say it.
const casePreview = computed(() => {
  const caseNumber = String(idNumber.value).trim();
  return idPrefix.value && caseNumber ? formatDocumentId(idPrefix.value, caseNumber) : '';
});

const generalPrefixOptions = computed(() => {
  if (!generalCaseType.value) return [];
  return generalCasePrefixMap[generalCaseType.value] || [];
});

watch(courtType, (newValue) => {
  idPrefix.value = '';
  generalCaseType.value = null;

  if (newValue === '憲章法庭') {
    idPrefix.value = constitutionalPrefixOptions[0] ?? '';
  }
});

watch(generalCaseType, (newValue) => {
  idPrefix.value = '';
  if (newValue && generalCasePrefixMap[newValue]?.length) {
    idPrefix.value = generalCasePrefixMap[newValue][0] ?? '';
  }
});

useMeta({ title: '訴訟檢索', meta: getMeta('訴訟檢索') });

async function searchById() {
  // An empty 案件號 still built an ID out of nothing and pushed to it — the reader who filed
  // LEGISLATION-B was sent to /document/judicial/lawsuit/政啟字第號, which can never exist.
  const caseNumber = String(idNumber.value).trim();
  if (!idPrefix.value || !caseNumber) {
    notifyError('請先選擇字首並輸入案件號');
    return;
  }
  // The lookup is a Firestore round-trip on a phone; without a loading state the button
  // invites a second tap, and that second call is the one that lands after the first has
  // navigated away.
  if (searching.value) return;
  searching.value = true;
  const primaryId = formatDocumentId(idPrefix.value, caseNumber);
  try {
    // As the reader the lawsuit page will read for, so it can reuse this thread instead of reading it again.
    const docs = await store.loadLawsuit(primaryId, currentReader.value);
    if (docs.length > 0) {
      void router.push(`/document/judicial/lawsuit/${primaryId}`);
    } else {
      const prefix = courtType.value === '一般法庭' ? '政' : '憲';
      void router.push(`/document/judicial/lawsuit/${formatDocumentId(`${prefix}啟字`, caseNumber)}`);
    }
  } catch (e) {
    const { message, report } = explainQueryError(e, '無法查詢此案件號');
    notifyError(message, e, { report });
  } finally {
    searching.value = false;
  }
}

// A 啟字 links to the key its thread is filed under (its case number, or its own ID when nothing comes before it), which the lawsuit page
// reads in one query, and failing that to its own Firestore key. Never getFullId(): a document stranded by an ID edit has idPrefix/idNumber
// that disagree with its key.
function lawsuitLink(doc: models.Document & { id: string }): string {
  const key = isLawsuitKey(doc.lawsuitRoot) ? doc.lawsuitRoot : doc.id;
  return `/document/judicial/lawsuit/${encodeURIComponent(key)}`;
}

// The form has already checked that 屆次 reads as one.
function loadOptions() {
  q.value = query(
    documentsCollection(),
    where('reign', '==', reign.value),
    where('type', '==', models.DocumentType.CourtProsecutions.firebase),
    where('confidentiality', '==', DocumentConfidentiality.Public.firebase),
    where('published', '==', true),
  );
}
</script>

<style scoped>
.lawsuit-panel {
  padding: 20px;
  margin-bottom: 16px;
}

.lawsuit-panel__title {
  margin: 0 0 12px;
  font-size: 1.1rem;
  font-weight: 650;
  line-height: 1.4;
  letter-spacing: 0;
}

.lawsuit-form {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: start;
  gap: 12px;
}

.lawsuit-form__wide {
  grid-column: 1 / -1;
}

.lawsuit-form__submit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.lawsuit-reign {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.lawsuit-reign__button {
  min-height: 56px;
}

.lawsuit-option {
  padding: 10px 4px;
}

.lawsuit-option__subject {
  font-weight: 600;
}

@media (max-width: 599px) {
  .lawsuit-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
