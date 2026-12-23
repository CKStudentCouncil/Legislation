<template>
  <div ref="host" :class="['split-pane', { 'split-pane--stacked': stacked }]" :style="columns">
    <div class="split-pane__side"><slot name="start" /></div>
    <SplitHandle v-if="!stacked" :container="host" :split="split" class="no-print" />
    <div class="split-pane__side"><slot name="end" /></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useSplit } from 'components/legislation/compare/split.ts';
import type { SplitKind } from 'components/legislation/compare/split.ts';
import SplitHandle from 'components/legislation/compare/SplitHandle.vue';

// Two sides with a line between them that can be dragged.
const props = defineProps<{ kind: SplitKind }>();
const split = useSplit(props.kind);

// Too narrow for two columns of text: one goes above the other, and there is no line to drag.
const STACK_BELOW = 560;
const host = ref<HTMLElement | null>(null);
const stacked = ref(false);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(([box]) => (stacked.value = box!.contentRect.width < STACK_BELOW));
  observer.observe(host.value!);
});
onBeforeUnmount(() => observer?.disconnect());

const columns = computed(() =>
  stacked.value ? undefined : { gridTemplateColumns: `minmax(0, ${split.share}fr) auto minmax(0, ${1 - split.share}fr)` },
);
</script>

<style lang="scss">
.split-pane {
  display: grid;

  &__side {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  > .split-handle {
    @media (pointer: coarse) {
      z-index: 1;
      margin: 0 -12px;
    }
  }

  &--stacked {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
}

@media print {
  .split-pane {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
    column-gap: 12px;
  }
}
</style>
