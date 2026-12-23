<template>
  <template v-for="(segment, i) of segments" :key="i">
    <ins v-if="segment.kind === 'added'" class="diff-ins">{{ segment.text }}</ins>
    <del v-else-if="segment.kind === 'removed'" class="diff-del">{{ segment.text }}</del>
    <span v-else>{{ segment.text }}</span>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { diffSegments } from 'src/ts/legislation-compare.ts';

// One stretch of text, old against new. `side` keeps one half of a side-by-side pair: the old with its removals, or the new with its
// additions. Where a side has no text at all, all of the other is marked.
const props = withDefaults(defineProps<{ before?: string | undefined; after?: string | undefined; side?: 'both' | 'old' | 'new' }>(), {
  before: '',
  after: '',
  side: 'both',
});

const segments = computed(() =>
  diffSegments(props.before, props.after).filter(
    (s) => !(props.side === 'old' && s.kind === 'added') && !(props.side === 'new' && s.kind === 'removed'),
  ),
);
</script>
