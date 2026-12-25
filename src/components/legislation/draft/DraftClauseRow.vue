<template>
  <div :class="['clause-row', `clause-row--${item.status}`]">
    <div class="clause-row__head">
      <component :is="isClause(item.current) ? 'h3' : 'h2'" :class="{ 'clause-row__division': !isClause(item.current) }">
        <button v-if="canExpand" :aria-expanded="expanded" type="button" @click="emit('expand')">
          {{ headingOf(item.current) }}
        </button>
        <span v-else :class="{ 'clause-row__struck': item.status === 'deleted' }">{{ headingOf(item.current) }}</span>
        <span v-if="item.status !== 'unchanged'" :class="['tag', TONE[item.status]]">{{ CHANGE_LABELS[item.status] }}</span>
      </component>
      <div v-if="!reorder" class="clause-row__actions">
        <template v-if="item.status === 'unchanged'">
          <q-btn :icon="matEdit" color="primary" dense flat label="修正" no-caps @click="emit('edit')" />
          <q-btn :icon="matDelete" color="negative" dense flat label="刪除" no-caps @click="emit('delete')" />
        </template>
        <template v-else-if="item.status === 'modified'">
          <q-btn :icon="matEdit" color="primary" dense flat label="修改" no-caps @click="emit('edit')" />
          <q-btn :icon="matUndo" color="primary" dense flat label="還原" no-caps @click="emit('restore')" />
        </template>
        <q-btn v-else-if="item.status === 'deleted'" :icon="matUndo" color="primary" dense flat label="取消刪除" no-caps @click="emit('restore')" />
        <template v-else>
          <q-btn :icon="matEdit" color="primary" dense flat label="修改" no-caps @click="emit('edit')" />
          <q-btn :icon="matDelete" color="negative" dense flat label="移除" no-caps @click="emit('remove')" />
        </template>
        <q-btn :aria-label="`在${item.current.title}下方新增條文`" :icon="matPlaylistAdd" color="primary" dense flat round @click="emit('add')">
          <q-tooltip>在下方新增條文</q-tooltip>
        </q-btn>
      </div>
    </div>

    <template v-if="item.status === 'unchanged'">
      <p v-if="text && !expanded" class="clause-row__preview">{{ text }}</p>
      <DiffBody v-else-if="text" :after="text" :before="text" :fold="false" plain side="new" />
    </template>
    <DiffBody v-else-if="item.status === 'modified'" :after="textOf(item.current)" :before="textOf(item.originalContent)" />
    <DiffBody v-else-if="item.status === 'added'" :after="textOf(item.current)" />
    <DiffBody v-else :before="textOf(item.originalContent)" />

    <DraftReasonField v-if="item.status === 'deleted'" v-model="item.comment" label="刪除的理由（會寫進說明欄）" />
    <p v-else-if="item.status !== 'unchanged'" :class="['clause-row__reason', { 'clause-row__reason--missing': lacksReason(item) }]">
      {{ lacksReason(item) ? '還沒寫說明' : `說明：${item.comment}` }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { matDelete, matEdit, matPlaylistAdd, matUndo } from '@quasar/extras/material-icons';
import { headingOf, isClause, textOf } from 'src/ts/legislation-compare.ts';
import { CHANGE_LABELS, lacksReason } from 'src/ts/draft-changes.ts';
import type { DraftContent } from 'stores/draft-amendment.ts';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DraftReasonField from 'components/legislation/draft/DraftReasonField.vue';

// One item of the law in the in-place editor: what it says, what the draft does to it, and what can be done.
const props = defineProps<{ expanded: boolean; reorder?: boolean }>();
const emit = defineEmits<{ expand: []; edit: []; delete: []; restore: []; remove: []; add: [] }>();
const item = defineModel<DraftContent>('item', { required: true });

const TONE = { modified: 'tag--accent', added: 'tag--ins', deleted: 'tag--del' };
const text = computed(() => textOf(item.value.current));
const canExpand = computed(() => item.value.status === 'unchanged' && !!text.value && !props.reorder);
</script>

<style lang="scss">
.clause-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 0;

  &--added,
  &--modified,
  &--deleted {
    margin: 4px -12px;
    padding: 12px;
    border-radius: 12px;
    background: var(--fill);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 8px;

    h2,
    h3 {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      line-height: 1.6;
    }

    h3 button {
      padding: 0;
      border: 0;
      background: none;
      color: var(--label);
      font: inherit;
      text-align: left;
      cursor: pointer;

      @media (pointer: coarse) {
        min-height: 40px;
      }
    }
  }

  &__division {
    font-size: 1.15rem !important;
  }

  &__struck {
    color: var(--label-2);
    text-decoration: line-through;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    margin-left: auto;

    .q-btn {
      min-height: 32px;
      font-size: 0.8rem;

      @media (pointer: coarse) {
        min-height: 44px;
      }
    }
  }

  &__preview {
    overflow: hidden;
    margin: 0;
    color: var(--label-2);
    font-size: 0.9rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__reason {
    margin: 0;
    color: var(--label-2);
    font-size: 0.85rem;
    white-space: break-spaces;

    &--missing {
      color: var(--warn);
      font-weight: 600;
    }
  }
}
</style>
