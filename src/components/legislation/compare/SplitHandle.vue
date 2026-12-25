<template>
  <div
    :aria-valuemax="SPLIT_MAX * 100"
    :aria-valuemin="SPLIT_MIN * 100"
    :aria-valuenow="Math.round(split.share * 100)"
    :class="['split-handle', { 'split-handle--dragging': dragging }]"
    aria-label="調整兩欄寬度"
    aria-orientation="vertical"
    role="separator"
    tabindex="0"
    title="拖曳調整兩欄寬度，按兩下復原"
    @dblclick="split.reset()"
    @keydown="onKey"
    @keyup="split.keep()"
    @lostpointercapture="stop"
    @pointercancel="stop"
    @pointerdown="start"
    @pointermove="drag"
    @pointerup="stop"
  >
    <span aria-hidden="true" class="split-handle__grip" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { SPLIT_MAX, SPLIT_MIN } from 'components/legislation/compare/split.ts';
import type { Split } from 'components/legislation/compare/split.ts';

const props = withDefaults(
  defineProps<{
    split: Split;
    /** What the two sides are laid out in. */
    container: HTMLElement | null;
    /** How much of the container's width the two sides take together. */
    span?: number;
  }>(),
  { span: 1 },
);

const dragging = ref(false);
let startX = 0;
let moved = false;

function start(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault(); // no text selection while dragging
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  startX = e.clientX;
  moved = false;
  dragging.value = true;
}

function drag(e: PointerEvent) {
  if (!dragging.value || !props.container) return;
  // a finger that lands on the line to scroll the page must not nudge it
  if (!moved && Math.abs(e.clientX - startX) < 3) return;
  moved = true;
  const box = props.container.getBoundingClientRect();
  props.split.move((e.clientX - box.left) / (box.width * props.span));
}

function stop() {
  if (!dragging.value) return;
  dragging.value = false;
  if (moved) props.split.keep();
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault();
    props.split.reset();
    return;
  }
  const { share } = props.split;
  const to = { ArrowLeft: share - 0.05, ArrowRight: share + 0.05, Home: SPLIT_MIN, End: SPLIT_MAX }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  props.split.move(to);
}
</script>

<style lang="scss">
.split-handle {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 20px;
  cursor: col-resize;
  outline: none;
  // vertical swipes still scroll the page
  touch-action: pan-y;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(50% - 1px);
    width: 2px;
  }

  &__grip {
    position: relative;
    flex: none;
    width: 6px;
    height: 36px;
    border-radius: 999px;
    background: var(--label-2);
    opacity: 0.5;
  }

  &:hover,
  &:focus-visible,
  &--dragging {
    &::before {
      background: var(--accent);
    }

    .split-handle__grip {
      background: var(--accent);
      opacity: 1;
    }
  }

  @media (pointer: coarse) {
    width: 44px;
  }
}

// Laid over a table, along the line between two of its columns.
.split-host {
  position: relative;

  > .split-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 1;
    align-items: flex-start;
    margin-left: -10px;

    .split-handle__grip {
      // stays in sight as a long table scrolls past
      position: sticky;
      top: 96px;
      margin-top: 8px;
    }

    @media (pointer: coarse) {
      margin-left: -22px;
    }
  }
}
</style>
