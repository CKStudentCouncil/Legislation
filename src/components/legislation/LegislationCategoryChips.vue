<template>
  <div aria-label="按類別篩選" class="category-chips" role="group">
    <button :aria-pressed="selected === ''" class="category-chip" type="button" @click="$emit('select', '')">全部</button>
    <button
      v-for="category of Object.values(LegislationCategory.VALUES)"
      :key="category.firebase"
      :aria-pressed="selected === category.firebase"
      :class="['category-chip', { 'category-chip--none': isEmpty(category.firebase) }]"
      type="button"
      @click="$emit('select', category.firebase)"
    >
      {{ category.translation }}
    </button>
  </div>
</template>

<script lang="ts" setup>
import { LegislationCategory } from 'src/ts/models.ts';

// The category filter. Drawn from the enum, so it can be rendered on the server before the search widgets exist. A page the server
// searched for is not searched again until the reader does something, so `counts` is empty at first; once a search has answered,
// categories with nothing in them are dimmed. No numbers are shown: they would appear only after the first interaction.
const props = defineProps<{
  selected: string;
  counts?: { label: string; count: number }[];
}>();
defineEmits<{ select: [category: string] }>();

function isEmpty(firebase: string) {
  return !!props.counts?.length && !props.counts.some((item) => item.label === firebase && item.count > 0);
}
</script>

<style scoped lang="scss">
.category-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 2px 0;

  @media (max-width: 599px) {
    flex-wrap: nowrap;
    overflow-x: auto;
    margin: 0 -14px;
    padding: 2px 14px;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }
}

.category-chip {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid var(--separator);
  border-radius: 999px;
  background: var(--surface);
  color: var(--label);
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
  transition:
    background-color 0.2s var(--ease-out),
    border-color 0.2s ease,
    color 0.2s ease,
    transform 0.15s var(--ease-out);

  &:active {
    transform: scale(0.96);
  }

  &[aria-pressed='true'] {
    background: var(--accent-tint);
    border-color: var(--accent);
    color: var(--accent);
    font-weight: 600;
  }

  &--none:not([aria-pressed='true']) {
    color: var(--label-2);
  }

  @media (pointer: coarse) {
    min-height: 44px;
  }
}
</style>
