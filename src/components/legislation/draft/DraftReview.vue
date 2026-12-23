<template>
  <div class="draft-review">
    <template v-if="store.amendmentType === 'partial'">
      <div v-if="!changed.length" class="empty-state">
        <p>這份草案還沒有任何修改。</p>
        <q-btn color="primary" label="回去修改條文" no-caps unelevated @click="emit('back')" />
      </div>
      <div v-else ref="host" class="split-host">
        <SplitHandle
          v-if="$q.screen.width > 767"
          :container="host"
          :span="SIDES"
          :split="split"
          :style="{ left: `${split.share * SIDES * 100}%` }"
          class="no-print"
        />
        <table class="draft-table">
          <colgroup>
            <col :style="{ width: `${split.share * SIDES * 100}%` }" />
            <col :style="{ width: `${(1 - split.share) * SIDES * 100}%` }" />
            <col />
          </colgroup>
          <caption class="sr-only">
            修正草案對照表
          </caption>
          <thead>
            <tr>
              <th scope="col">修正條文</th>
              <th scope="col">現行條文</th>
              <th scope="col">說明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item of changed" :key="item.id">
              <td>
                <span aria-hidden="true" class="draft-table__side">修正條文</span>
                <p class="draft-table__heading">
                  <DiffText
                    v-if="item.status !== 'deleted'"
                    :after="headingOf(item.current)"
                    :before="item.originalContent ? headingOf(item.originalContent) : headingOf(item.current)"
                    side="new"
                  />
                  <span v-else>{{ headingOf(item.current) }}</span>
                  <span :class="['tag', TONE[item.status as keyof typeof TONE]]">{{ CHANGE_LABELS[item.status as keyof typeof TONE] }}</span>
                </p>
                <p v-if="item.status === 'deleted'" class="draft-table__gone">（刪除）</p>
                <DiffBody
                  v-else
                  :after="textOf(item.current)"
                  :before="item.originalContent ? textOf(item.originalContent) : ''"
                  :fold="false"
                  side="new"
                />
                <q-btn :icon="matEdit" class="draft-table__edit" color="primary" dense flat label="回去修改" no-caps @click="emit('fix', item.id)" />
              </td>
              <td>
                <span aria-hidden="true" class="draft-table__side">現行條文</span>
                <p v-if="item.status === 'added' || !item.originalContent" class="draft-table__gone">（新增）</p>
                <template v-else>
                  <p class="draft-table__heading">
                    <DiffText
                      :after="item.status === 'deleted' ? headingOf(item.originalContent) : headingOf(item.current)"
                      :before="headingOf(item.originalContent)"
                      side="old"
                    />
                  </p>
                  <DiffBody
                    :after="item.status === 'deleted' ? textOf(item.originalContent) : textOf(item.current)"
                    :before="textOf(item.originalContent)"
                    :fold="false"
                    side="old"
                  />
                </template>
              </td>
              <td>
                <span aria-hidden="true" class="draft-table__side">說明</span>
                <DraftReasonField v-model="item.comment" label="說明" />
                <span v-if="lacksReason(item)" class="tag tag--warn draft-table__missing">缺說明</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <div v-else class="surface draft-review__full">
      <DraftAmendmentDiffPrint amendment-type="full" :full-content="store.fullContent" :legislation="legislation" :partial-content="[]" />
    </div>

    <footer class="draft-review__bar surface">
      <p>
        <b>{{ store.amendmentType === 'partial' ? `${changed.length} 條` : '全文修正' }}</b>
        <span v-if="missing" class="draft-review__missing">{{ missing }} 條還缺說明</span>
        <span>已自動儲存</span>
      </p>
      <div>
        <q-btn color="primary" flat label="匯出草案檔" no-caps @click="emit('export')" />
        <q-btn :icon="$q.screen.gt.xs ? matPrint : undefined" class="btn-tinted" label="列印對照表" no-caps unelevated @click="emit('print')" />
        <q-btn
          :disable="!canSubmit"
          :icon="$q.screen.gt.xs ? matSend : undefined"
          color="primary"
          label="送出審查"
          no-caps
          unelevated
          @click="emit('submit')"
        />
      </div>
      <p v-if="!loggedInUser" class="draft-review__hint">送出前需要登入（網頁右上角）。</p>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { matEdit, matPrint, matSend } from '@quasar/extras/material-icons';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import type { Legislation } from 'src/ts/models.ts';
import { loggedInUser } from 'src/ts/auth.ts';
import { headingOf, textOf } from 'src/ts/legislation-compare.ts';
import { CHANGE_LABELS, changedItems, lacksReason } from 'src/ts/draft-changes.ts';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DiffText from 'components/legislation/compare/DiffText.vue';
import { useSplit } from 'components/legislation/compare/split.ts';
import SplitHandle from 'components/legislation/compare/SplitHandle.vue';
import DraftAmendmentDiffPrint from 'components/legislation/DraftAmendmentDiffPrint.vue';
import DraftReasonField from 'components/legislation/draft/DraftReasonField.vue';

// The draft as it will be read: 修正條文, 現行條文 and 說明 side by side, with the reasons still to be written or mended.
defineProps<{ legislation: Legislation }>();
const emit = defineEmits<{ back: []; fix: [id: string]; export: []; print: []; submit: [] }>();

const store = useDraftAmendmentStore();
// 修正條文 and 現行條文 share this much of the table; 說明 keeps the rest.
const SIDES = 0.72;
const split = useSplit('draft', 38 / 72);
const host = ref<HTMLElement | null>(null);
const TONE = { modified: 'tag--accent', added: 'tag--ins', deleted: 'tag--del' };

const changed = computed(() => changedItems(store.partialContent));
const missing = computed(() => (store.amendmentType === 'partial' ? changed.value.filter(lacksReason).length : 0));
const canSubmit = computed(() => (store.amendmentType === 'partial' ? changed.value.length > 0 : store.fullContent.length > 0));
</script>

<style lang="scss">
.draft-review {
  &__full {
    padding: 20px;

    // the printed heading is spread to the page's width, which on screen only pulls its characters apart
    .title-line {
      text-align: center;
      text-align-last: center;
    }
  }

  &__bar {
    position: sticky;
    bottom: 8px;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin-top: 16px;
    padding: 12px 16px;

    @media screen and (max-width: 599px) {
      bottom: calc(var(--tabbar-h) + 8px + env(safe-area-inset-bottom));
    }

    p {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      margin: 0;
    }

    > div {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
  }

  &__missing {
    color: var(--warn);
    font-weight: 700;
  }

  &__hint {
    width: 100%;
    color: var(--label-2);
    font-size: 0.85rem;
  }
}

.draft-table {
  width: 100%;
  table-layout: fixed;
  border: 1px solid var(--separator);
  border-radius: 16px;
  border-collapse: separate;
  border-spacing: 0;
  background: var(--surface);
  line-height: 1.75;

  th,
  td {
    padding: 12px 18px;
    text-align: left;
    vertical-align: top;
  }

  th {
    color: var(--label-2);
    font-size: 0.875rem;
  }

  th + th,
  td + td {
    border-left: 1px solid var(--separator);
  }

  td {
    border-top: 1px solid var(--separator);
  }

  p {
    margin: 0 0 4px;
  }

  &__heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-weight: 700;
  }

  &__gone {
    color: var(--label-2);
    font-weight: 600;
  }

  &__edit {
    margin-top: 6px;
  }

  &__missing {
    display: inline-block;
    margin-top: 6px;
  }

  // Which column is which is said by the headings, until they stack.
  &__side {
    display: none;
    color: var(--label-2);
    font-size: 0.8rem;
    font-weight: 700;
  }

  @media screen and (max-width: 767px) {
    display: block;
    background: none;
    border: 0;

    thead,
    caption {
      display: none;
    }

    tbody,
    tr,
    td {
      display: block;
    }

    tr {
      margin-bottom: 10px;
      border: 1px solid var(--separator);
      border-radius: 14px;
      background: var(--surface);
    }

    td {
      border-top: 0;
    }

    td + td {
      border-left: 0;
      border-top: 1px solid var(--separator);
    }

    &__side {
      display: block;
    }
  }
}
</style>
