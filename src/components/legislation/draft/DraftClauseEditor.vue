<template>
  <div :class="['clause-editor', { 'clause-editor--sheet': sheet }]">
    <header class="clause-editor__head">
      <h3>
        {{ headingOf(item.current) }}
        <span :class="['tag', item.status === 'added' ? 'tag--ins' : 'tag--accent']">{{ item.status === 'added' ? '本條新增' : '修正中' }}</span>
      </h3>
      <div class="clause-editor__actions">
        <q-btn v-if="item.status === 'modified'" :icon="matUndo" color="primary" dense flat label="還原" no-caps @click="restore(item)" />
        <q-btn v-if="item.status === 'added'" :icon="matDelete" color="negative" dense flat label="移除" no-caps @click="remove(item)" />
        <q-btn :icon="matCheck" class="clause-editor__done" color="primary" label="完成" no-caps unelevated @click="emit('done')" />
      </div>
    </header>

    <p v-if="item.status === 'added'" class="clause-editor__hint">核定公布後，新增的條文會排在全文最後。</p>

    <q-btn-toggle
      v-if="sheet && item.originalContent"
      v-model="tab"
      :options="TABS"
      aria-label="檢視"
      class="segmented segmented--full"
      no-caps
      unelevated
      @update:model-value="(value: string) => trackChoice('draft_panel', value)"
    />

    <div v-show="tab === 'edit'" class="clause-editor__pane">
      <DraftClauseFields
        v-model:content="item.current"
        :original="item.originalContent"
        :suggest="suggest(item)"
        :titles="item.status === 'added'"
        autofocus
      />
      <template v-if="!sheet && item.originalContent">
        <p class="clause-editor__label">與現行條文的差異</p>
        <DiffBody :after="textOf(item.current)" :before="textOf(item.originalContent)" />
      </template>
    </div>
    <div v-if="tab === 'diff'" class="clause-editor__pane">
      <DiffBody :after="textOf(item.current)" :before="textOf(item.originalContent)" :fold="false" />
    </div>
    <div v-if="tab === 'original'" class="clause-editor__pane">
      <DiffBody :after="textOf(item.originalContent)" :before="textOf(item.originalContent)" :fold="false" plain side="new" />
    </div>

    <DraftReasonField v-model="item.comment" />

    <q-btn
      v-if="item.status !== 'added'"
      :icon="matDelete"
      class="clause-editor__delete"
      color="negative"
      flat
      label="刪除本條"
      no-caps
      @click="onDelete"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { matCheck, matDelete, matUndo } from '@quasar/extras/material-icons';
import { trackChoice } from 'src/ts/analytics.ts';
import { headingOf, textOf } from 'src/ts/legislation-compare.ts';
import { refreshStatus } from 'src/ts/draft-changes.ts';
import type { DraftContent } from 'stores/draft-amendment.ts';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DraftClauseFields from 'components/legislation/draft/DraftClauseFields.vue';
import DraftReasonField from 'components/legislation/draft/DraftReasonField.vue';
import { useClauseActions } from 'components/legislation/draft/use-clause-actions.ts';

// One clause being edited, in the page or (on a phone) in a sheet from the bottom.
defineProps<{ sheet?: boolean }>();
const emit = defineEmits<{ done: [] }>();
const item = defineModel<DraftContent>('item', { required: true });
const { remove, restore, markDeleted, suggest } = useClauseActions();

const TABS = [
  { label: '編輯', value: 'edit' },
  { label: '看差異', value: 'diff' },
  { label: '現行條文', value: 'original' },
];
const tab = ref<'edit' | 'diff' | 'original'>('edit');

watch(
  () => item.value.current,
  () => refreshStatus(item.value),
  { deep: true },
);

function onDelete() {
  markDeleted(item.value);
  emit('done');
}
</script>

<style lang="scss">
.clause-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 16px;
  border: 2px solid var(--accent);
  border-radius: 14px;
  background: var(--surface);

  &--sheet {
    border: 0;
    border-radius: 0;
    padding: 12px 16px calc(16px + env(safe-area-inset-bottom));
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;

    h3 {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      line-height: 1.5;
    }
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  &__pane {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  &__label {
    margin: 0;
    color: var(--label-2);
    font-size: 0.8rem;
    font-weight: 700;
  }

  &__hint {
    margin: 0;
    color: var(--label-2);
    font-size: 0.85rem;
  }

  &__delete {
    align-self: flex-start;
  }
}
</style>
