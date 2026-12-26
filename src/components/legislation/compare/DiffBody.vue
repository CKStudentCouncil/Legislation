<template>
  <div class="diff-body">
    <template v-for="(block, i) of blocks" :key="i">
      <button v-if="block.fold && !opened.has(i)" class="fold-button diff-body__fold" type="button" @click="open(i)">
        <q-icon :name="matUnfoldMore" class="no-print" size="16px" />
        {{ block.lines.length }} {{ prose ? '段' : block.unit }}未修正
      </button>
      <template v-else>
        <p
          v-for="(line, j) of block.fold ? block.lines : [block.line]"
          :key="j"
          :class="['diff-line', { 'diff-line--item': line.item, 'diff-line--sub': line.item && SUB_ITEM.test(line.after ?? line.before ?? '') }]"
        >
          <span v-if="!line.item && !prose" aria-hidden="true" class="diff-line__no">{{ numberOf(line) }}</span>
          <!-- One line: the text keeps its own spaces, so none may come from the markup. -->
          <span class="diff-line__text"
            ><template v-if="plain">{{ side === 'old' ? line.before : line.after }}</template
            ><DiffText v-else :after="line.after" :before="line.before" :side="side"
          /></span>
        </p>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import { matUnfoldMore } from '@quasar/extras/material-icons';
import { compareLines, foldLines } from 'src/ts/legislation-compare.ts';
import type { ComparedLine, LineBlock } from 'src/ts/legislation-compare.ts';
import DiffText from 'components/legislation/compare/DiffText.vue';
import { trackChoice } from 'src/ts/analytics.ts';

// The text of a clause, paragraph by paragraph, marked against its other version. A side shows only its own lines; `plain` shows that
// side as it reads, unmarked. `prose` is for text that is not a clause (the body of a 公文), whose paragraphs have no 項 numbers.
const props = withDefaults(
  defineProps<{
    before?: string;
    after?: string;
    side?: 'both' | 'old' | 'new';
    plain?: boolean;
    prose?: boolean;
    /** Gather runs of unchanged paragraphs behind a button. */
    fold?: boolean;
  }>(),
  { before: '', after: '', side: 'both', plain: false, prose: false, fold: true },
);
const emit = defineEmits<{ expand: [] }>();

const SUB_ITEM = /^[(（]/;

const lines = computed(() =>
  compareLines(props.before, props.after).filter((line) =>
    props.side === 'old' ? line.before !== undefined : props.side === 'new' ? line.after !== undefined : true,
  ),
);
const blocks = computed<LineBlock[]>(() => (props.fold ? foldLines(lines.value) : lines.value.map((line) => ({ fold: false, line }))));

const opened = reactive(new Set<number>());
watch(
  () => [props.before, props.after],
  () => opened.clear(),
);

function open(i: number) {
  trackChoice('compare_expand', 'lines');
  opened.add(i);
  emit('expand');
}

// The new numbering unless this is the old side; a removed paragraph has no number where both are shown together.
function numberOf(line: ComparedLine) {
  return (props.side === 'old' ? line.beforeNumber : line.afterNumber) ?? '';
}
</script>

<style lang="scss">
.diff-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-wrap: anywhere;
}

.diff-line {
  display: flex;
  gap: 4px;
  margin: 0;

  &__no {
    flex: 0 0 1.3em;
    padding-top: 0.1em;
    color: var(--accent);
    font-size: 0.85em;
    font-style: italic;
  }

  &__text {
    flex: 1;
    min-width: 0;
    white-space: break-spaces;
  }

  // Items hang from their number, so that a wrapped line starts under the text and not under the numeral.
  &--item {
    display: block;
    padding-left: 3.6em;
    text-indent: -2em;
  }

  &--sub {
    padding-left: 5.6em;
    text-indent: -3em;
  }
}

.diff-body__fold {
  margin-left: 1.5em;
}

@media print {
  .diff-line__no {
    color: #000;
  }
}
</style>
