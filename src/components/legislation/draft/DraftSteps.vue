<template>
  <ol aria-label="起草步驟" class="draft-steps">
    <li v-for="(name, i) of STEPS" :key="name" :aria-current="i === current ? 'step' : undefined" :class="{ 'draft-steps--reached': i <= current }">
      <button :disabled="i > reachable" type="button" @click="emit('pick', i)">
        <span aria-hidden="true" class="draft-steps__no">
          <q-icon v-if="i < current" :name="matCheck" size="14px" />
          <template v-else>{{ i + 1 }}</template>
        </span>
        {{ name }}
      </button>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { matCheck } from '@quasar/extras/material-icons';

// Where the guided way stands: choosing, editing, checking.
defineProps<{ current: number; /** The furthest step that can be gone to. */ reachable: number }>();
const emit = defineEmits<{ pick: [step: number] }>();
const STEPS = ['選條文', '逐條修改', '檢查送出'];
</script>

<style lang="scss">
.draft-steps {
  display: flex;
  gap: 10px;
  margin: 0 0 16px;
  padding: 0;
  list-style: none;

  li {
    flex: 1;
    border-top: 4px solid var(--separator);
  }

  &--reached {
    border-top-color: var(--accent) !important;
  }

  button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 6px 0;
    border: 0;
    background: none;
    color: var(--label-2);
    font: inherit;
    font-size: 0.9rem;
    font-weight: 600;
    text-align: left;
    cursor: pointer;

    &:disabled {
      cursor: default;
    }
  }

  li[aria-current] button {
    color: var(--label);
    font-weight: 700;
  }

  &__no {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--fill);
    font-size: 0.8rem;
    font-weight: 700;
  }

  &--reached &__no {
    background: var(--accent);
    color: var(--surface);
  }
}
</style>
