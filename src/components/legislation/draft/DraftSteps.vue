<template>
  <ol :aria-label="label" class="draft-steps">
    <li v-for="(name, i) of steps" :key="name" :aria-current="i === current ? 'step' : undefined" :class="{ 'draft-steps--reached': i <= current }">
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

// Where a step-by-step task stands: the guided way through a draft (choosing, editing, checking), and the review of one.
withDefaults(defineProps<{ current: number; /** The furthest step that can be gone to. */ reachable: number; steps?: string[]; label?: string }>(), {
  steps: () => ['選條文', '逐條修改', '檢查送出'],
  label: '起草步驟',
});
const emit = defineEmits<{ pick: [step: number] }>();
</script>

<style lang="scss">
.draft-steps {
  display: flex;
  gap: 10px;
  margin: 0 0 16px;

  @media screen and (max-width: 599px) {
    gap: 6px;
  }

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

    // On a phone the name goes under its number, which leaves it the whole width of its column instead of breaking it in two.
    @media screen and (max-width: 599px) {
      flex-direction: column;
      gap: 4px;
      font-size: 0.8rem;
      line-height: 1.3;
      text-align: center;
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
