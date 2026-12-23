<template>
  <div class="redline">
    <div class="redline__controls no-print">
      <q-btn-toggle
        :model-value="marks"
        :options="MARKS"
        aria-label="顯示方式"
        class="segmented redline__marks"
        no-caps
        unelevated
        @update:model-value="chooseMarks"
      />
      <div v-if="!$q.screen.lt.md && changed.length" class="redline__stepper">
        <q-btn :icon="matKeyboardArrowUp" aria-label="上一處改動" :disable="current <= 0" dense flat round @click="step(-1)" />
        <span aria-live="polite">{{ current + 1 }} / {{ changed.length }}</span>
        <q-btn :icon="matKeyboardArrowDown" aria-label="下一處改動" :disable="current >= changed.length - 1" dense flat round @click="step(1)" />
      </div>
    </div>

    <div class="redline__layout">
      <aside v-if="!$q.screen.lt.md" class="redline__side no-print">
        <h2>{{ changed.length }} 項有變動</h2>
        <button
          v-for="(entry, i) of changed"
          :key="entry.key"
          :aria-current="i === current ? 'location' : undefined"
          class="redline__item"
          type="button"
          @click="pick(i)"
        >
          <b>{{ titleOf(entry) }}</b>
          <small>{{ summaryOf(entry) }}</small>
        </button>
        <template v-if="between.length">
          <h2>其間的沿革</h2>
          <p v-for="(amendment, i) of between" :key="i" class="redline__amendment">
            <b>{{ formatDate(amendment.date) }}</b>
            <small>{{ amendment.brief }}</small>
          </p>
        </template>
      </aside>

      <article ref="sheet" class="sheet redline__sheet">
        <h2 class="redline__law">{{ lawName }}</h2>
        <p class="redline__basis">
          {{ marks === 'old' ? `${fromLabel}的條文` : marks === 'new' ? `${toLabel}的條文` : `以 ${toLabel}為底，標出自 ${fromLabel}以來的改動` }}
        </p>
        <template v-for="block of blocks" :key="block.key">
          <template v-if="block.kind === 'fold'">
            <button v-if="!opened.has(block.key) && !printing" class="fold-button" type="button" @click="open(block.key)">
              <q-icon :name="matUnfoldMore" class="no-print" size="16px" />
              {{ clauseRange(block.clauses) }}未修正
            </button>
            <p v-else-if="printing" class="redline__skipped">（{{ clauseRange(block.clauses) }}未修正）</p>
            <div v-for="clause of opened.has(block.key) && !printing ? block.clauses : []" :key="clause.index" class="redline__plain">
              <h3 class="redline__heading">{{ headingOf(clause) }}</h3>
              <p v-if="clause.deleted" class="text-label-2">（刪除）</p>
              <DiffBody v-else :after="textOf(clause)" :before="textOf(clause)" :fold="false" plain side="new" />
            </div>
          </template>
          <h3 v-else-if="block.kind === 'division'" class="redline__division">{{ headingOf(block.content) }}</h3>
          <section v-else :id="anchorOf(block.entry)" :class="['redline__change', `redline__change--${block.entry.status}`]">
            <h3 class="redline__heading">
              <span v-if="marks === 'marks'">
                <DiffText :after="headingAfter(block.entry)" :before="headingBefore(block.entry)" />
              </span>
              <span v-else>{{ marks === 'old' ? headingBefore(block.entry) : headingAfter(block.entry) }}</span>
              <span v-if="isRewrite(block.entry)" class="tag tag--warn">整條改寫</span>
              <span v-else :class="['tag', STATUS_TONE[block.entry.status]]">{{ STATUS_LABEL[block.entry.status] }}</span>
            </h3>
            <template v-if="block.entry.status === 'noted'">
              <p class="redline__note">{{ noteOf(block.entry) }}</p>
              <DiffBody :after="textOf(block.entry.after)" :before="textOf(block.entry.before)" :fold="!printing" />
            </template>
            <template v-else-if="marks === 'new'">
              <p v-if="block.entry.status === 'removed'" class="redline__note">（本條刪除）</p>
              <DiffBody v-else :after="textOf(block.entry.after)" :before="textOf(block.entry.after)" :fold="false" plain side="new" />
            </template>
            <template v-else-if="marks === 'old'">
              <p v-if="block.entry.status === 'added'" class="redline__note">（當時尚無本條）</p>
              <DiffBody v-else :after="textOf(block.entry.before)" :before="textOf(block.entry.before)" :fold="false" plain side="old" />
            </template>
            <CompareRewrite v-else-if="isRewrite(block.entry)" :after="textOf(block.entry.after)" :before="textOf(block.entry.before)" />
            <DiffBody v-else :after="textOf(block.entry.after)" :before="textOf(block.entry.before)" :fold="!printing" />
          </section>
        </template>
        <p v-if="!changed.length" class="redline__note text-center">兩個版本的條文相同。</p>
      </article>
    </div>

    <div v-if="$q.screen.lt.md && changed.length" class="redline__dock no-print">
      <q-btn :icon="matKeyboardArrowUp" aria-label="上一處改動" :disable="current <= 0" flat round @click="step(-1)" />
      <div aria-live="polite">
        <b>{{ titleOf(changed[current] ?? changed[0]!) }}</b>
        <small>{{ current < 0 ? `共 ${changed.length} 處` : `第 ${current + 1} 處，共 ${changed.length} 處` }}</small>
      </div>
      <q-btn :icon="matKeyboardArrowDown" aria-label="下一處改動" :disable="current >= changed.length - 1" flat round @click="step(1)" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { matKeyboardArrowDown, matKeyboardArrowUp, matUnfoldMore } from '@quasar/extras/material-icons';
import { trackChoice } from 'src/ts/analytics.ts';
import { formatDate } from 'src/ts/text-utils.ts';
import { clauseRange, headingOf, isClause, isRewrite, noteOf, textOf } from 'src/ts/legislation-compare.ts';
import type { ComparedEntry } from 'src/ts/legislation-compare.ts';
import type { LegislationContent } from 'src/ts/models.ts';
import CompareRewrite from 'components/legislation/compare/CompareRewrite.vue';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DiffText from 'components/legislation/compare/DiffText.vue';
import { scrollToElement, STATUS_LABEL, STATUS_TONE } from 'components/legislation/compare/shared.ts';

// 紅線本: the law as it reads, with the changes marked where they are.
const props = defineProps<{
  entries: ComparedEntry[];
  lawName: string;
  fromLabel: string;
  toLabel: string;
  /** The amendments made between the two versions, stored text or not. */
  between: { date: Date; brief: string }[];
  marks: 'marks' | 'new' | 'old';
  printing: boolean;
}>();
const emit = defineEmits<{ 'update:marks': [marks: 'marks' | 'new' | 'old'] }>();

const MARKS = [
  { label: '標記改動', value: 'marks' },
  { label: '只看新版', value: 'new' },
  { label: '只看舊版', value: 'old' },
];

function chooseMarks(marks: 'marks' | 'new' | 'old') {
  trackChoice('compare_marks', marks);
  emit('update:marks', marks);
}

type Block =
  | { kind: 'fold'; key: string; clauses: LegislationContent[] }
  | { kind: 'division'; key: string; content: LegislationContent }
  | { kind: 'change'; key: string; entry: ComparedEntry };

// Unchanged articles are folded into ranges; the chapter headings stay, to say where one is.
const blocks = computed(() => {
  const result: Block[] = [];
  let run: LegislationContent[] = [];
  let runKey = '';
  const flush = () => {
    if (run.length) result.push({ kind: 'fold', key: `fold-${runKey}`, clauses: run });
    run = [];
  };
  for (const entry of props.entries) {
    if (entry.status !== 'unchanged') {
      flush();
      result.push({ kind: 'change', key: entry.key, entry });
    } else if (isClause(entry.after!)) {
      if (!run.length) runKey = entry.key;
      run.push(entry.after!);
    } else {
      flush();
      result.push({ kind: 'division', key: entry.key, content: entry.after! });
    }
  }
  flush();
  return result;
});

const changed = computed(() => props.entries.filter((e) => e.status !== 'unchanged'));
const opened = reactive(new Set<string>());
// -1 until the reader reaches the first change, so that 下一處 leads to it, even when it is the only one.
const current = ref(-1);
watch(
  () => props.entries,
  () => {
    opened.clear();
    current.value = -1;
  },
);

function open(key: string) {
  trackChoice('compare_expand', 'clauses');
  opened.add(key);
}

const titleOf = (entry: ComparedEntry) => (entry.after ?? entry.before)!.title;
const headingBefore = (entry: ComparedEntry) => headingOf((entry.before ?? entry.after)!);
const headingAfter = (entry: ComparedEntry) => headingOf((entry.after ?? entry.before)!);
const anchorOf = (entry: ComparedEntry) => `redline-${entry.key}`;
const summaryOf = (entry: ComparedEntry) => (entry.status === 'noted' ? noteOf(entry) : isRewrite(entry) ? '整條改寫' : STATUS_LABEL[entry.status]);

function step(by: number) {
  trackChoice('compare_jump', by > 0 ? 'next' : 'previous');
  go(current.value + by);
}

function pick(i: number) {
  trackChoice('compare_jump', 'list');
  go(i);
}

function go(i: number) {
  const entry = changed.value[i];
  if (!entry) return;
  current.value = i;
  // Hold the chosen one while the page scrolls to it: the last change of a short law may never reach the top.
  heldUntil = Date.now() + 900;
  scrollToElement(anchorOf(entry));
}

// The count follows the reader: the last change whose top has passed under the header.
let frame = 0;
let heldUntil = 0;
function onScroll() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (Date.now() < heldUntil) return;
    let found = -1;
    changed.value.forEach((entry, i) => {
      const top = document.getElementById(anchorOf(entry))?.getBoundingClientRect().top;
      if (top !== undefined && top <= 140) found = i;
    });
    current.value = found;
  });
}

onMounted(() => window.addEventListener('scroll', onScroll, { passive: true }));
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  cancelAnimationFrame(frame);
});
</script>

<style lang="scss">
.redline {
  &__controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;

    @media (max-width: 599px) {
      .redline__marks {
        display: flex;
        width: 100%;

        > .q-btn {
          flex: 1;
        }
      }
    }
  }

  &__stepper {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 4px;
    border: 1px solid var(--separator);
    border-radius: 12px;
    background: var(--surface);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  &__layout {
    display: flex;
    align-items: flex-start;
    gap: 20px;
  }

  &__side {
    position: sticky;
    top: 68px;
    display: flex;
    flex: 0 0 210px;
    flex-direction: column;
    gap: 4px;
    max-height: calc(100vh - 84px);
    overflow-y: auto;

    h2 {
      margin: 8px 0 2px;
      padding-left: 10px;
      color: var(--label-2);
      font-size: 0.8rem;
      font-weight: 600;
      line-height: 1.6;
    }

    small {
      color: var(--label-2);
      font-size: 0.78rem;
    }
  }

  &__item,
  &__amendment {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 6px 10px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--label);
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.5;
    text-align: left;
  }

  &__item {
    cursor: pointer;

    &[aria-current] {
      background: var(--accent-tint);
      color: var(--accent);
    }
  }

  &__sheet.sheet {
    flex: 1;
    min-width: 0;
    max-width: 860px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 1.0625rem;
    line-height: 1.85;
  }

  &__law {
    margin: 0;
    font-size: 1.4rem;
    font-weight: 700;
    line-height: 1.45;
    text-align: center;
    text-wrap: balance;
  }

  &__basis {
    margin: 0 0 14px;
    color: var(--label-2);
    font-size: 0.875rem;
    text-align: center;
  }

  &__division {
    margin: 14px 0 2px;
    font-size: 1.15rem;
    font-weight: 700;
    line-height: 1.5;
  }

  &__heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 0 0 4px;
    font-size: 1.05rem;
    font-weight: 700;
    line-height: 1.6;
  }

  &__plain {
    padding: 4px 0;
  }

  // A bar beside what changed, so that it can be found while scrolling past.
  &__change {
    position: relative;
    padding: 10px 0 12px 16px;
    scroll-margin-top: 72px;

    &::before {
      content: '';
      position: absolute;
      top: 12px;
      bottom: 14px;
      left: 0;
      width: 4px;
      border-radius: 2px;
      background: var(--accent);
    }

    &--added::before {
      background: var(--ins);
    }

    &--removed::before {
      background: var(--del);
    }

    &--noted::before {
      background: var(--label-2);
    }
  }

  &__note,
  &__skipped {
    margin: 0 0 6px;
    color: var(--label-2);
    font-size: 0.9rem;
  }

  &__dock {
    position: fixed;
    right: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom));
    left: 12px;
    z-index: 2000;
    display: flex;
    align-items: center;
    justify-content: space-between;
    max-width: 520px;
    margin: 0 auto;
    padding: 6px;
    border: 1px solid var(--separator);
    border-radius: 16px;
    background: var(--surface);
    box-shadow: var(--shadow-sheet);
    text-align: center;
    line-height: 1.35;

    // above the phone's tab bar
    @media screen and (max-width: 599px) {
      bottom: calc(var(--tabbar-h) + 8px + env(safe-area-inset-bottom));
    }

    b,
    small {
      display: block;
    }

    small {
      color: var(--label-2);
    }
  }

  // Room for the dock over the end of the page.
  @media screen and (max-width: 1023px) {
    padding-bottom: 72px;
  }
}

@media print {
  .redline__layout {
    display: block;
  }

  .redline__sheet.sheet {
    max-width: none;
    font-size: 12pt;
    line-height: 1.6;
  }

  .redline__change::before {
    background: #000;
  }
}
</style>
