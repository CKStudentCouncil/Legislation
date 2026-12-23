<template>
  <div ref="root" :class="['timeline', { 'timeline--articles-folded': wide && folded.articles, 'timeline--points-folded': wide && folded.points }]">
    <!-- which article -->
    <section
      v-if="wide"
      :class="['surface timeline__panel timeline__articles no-print', { 'timeline__panel--folded': folded.articles }]"
      aria-label="選擇條文"
      data-flip
    >
      <button
        aria-expanded="false"
        aria-label="展開條文清單"
        class="timeline__rail"
        data-unfold="articles"
        type="button"
        @click="fold('articles', false)"
      >
        <q-icon :name="matChevronRight" size="20px" />
        <span>條文清單</span>
      </button>
      <div class="timeline__body">
        <header class="timeline__panel-head">
          <h2>條文清單</h2>
          <q-btn
            :icon="matChevronLeft"
            aria-expanded="true"
            aria-label="收合條文清單"
            class="timeline__fold"
            data-fold="articles"
            dense
            flat
            round
            @click="fold('articles', true)"
          />
        </header>
        <q-input v-model="query" aria-label="找條次或條名" clearable dense filled placeholder="找條次或條名">
          <template #prepend><q-icon :name="matSearch" size="20px" /></template>
        </q-input>
        <ul ref="list">
          <li v-for="item of listed" :key="item.number + item.subtitle">
            <button :aria-current="item === selected ? 'true' : undefined" class="timeline__article" type="button" @click="pickArticle(item)">
              <span>
                <b>第 {{ item.number }} 條</b>
                <small>{{ item.gone ? '（已刪除）' : item.subtitle }}</small>
              </span>
              <em>改過 {{ item.changes.length }} 次</em>
            </button>
          </li>
        </ul>
        <p v-if="!listed.length" class="timeline__hint">{{ query ? '沒有符合的條文。' : '存下全文的版本之間，沒有條文改過。' }}</p>
        <p v-if="since" class="timeline__hint">次數自 {{ since }} 存下全文起算</p>
      </div>
    </section>
    <q-select
      v-else
      :model-value="selected"
      :option-label="articleLabel"
      :options="options"
      aria-label="選擇條文"
      behavior="menu"
      class="timeline__picker no-print"
      dense
      emit-value
      outlined
      @update:model-value="pickArticle"
    />

    <template v-if="selected">
      <!-- which two points in its life -->
      <section
        :aria-label="`第 ${selected.number} 條的沿革`"
        :class="['surface timeline__panel timeline__points no-print', { 'timeline__panel--folded': wide && folded.points }]"
        data-flip
      >
        <button
          v-if="wide"
          aria-expanded="false"
          aria-label="展開本條沿革"
          class="timeline__rail"
          data-unfold="points"
          type="button"
          @click="fold('points', false)"
        >
          <q-icon :name="matChevronRight" size="20px" />
          <span>本條沿革</span>
        </button>
        <div class="timeline__body">
          <header class="timeline__panel-head">
            <h2>第 {{ selected.number }} 條的沿革</h2>
            <q-btn
              v-if="wide"
              :icon="matChevronLeft"
              aria-expanded="true"
              aria-label="收合本條沿革"
              class="timeline__fold"
              data-fold="points"
              dense
              flat
              round
              @click="fold('points', true)"
            />
          </header>
          <ol>
            <li v-for="point of points" :key="point.id">
              <button
                :aria-current="point.index === toPoint ? 'true' : undefined"
                :class="['timeline__node', { 'timeline__node--from': point.index === fromPoint, 'timeline__node--to': point.index === toPoint }]"
                type="button"
                @click="pickPoint(point.index)"
              >
                <span aria-hidden="true" class="timeline__dot" />
                <span class="timeline__text">
                  <b>{{ point.label }}</b>
                  <small>{{ point.note }}</small>
                </span>
                <span v-if="point.index === toPoint" class="tag tag--accent">終點</span>
                <span v-else-if="point.index === fromPoint" class="tag tag--accent">起點</span>
              </button>
            </li>
            <li v-for="(amendment, i) of unstored" :key="`unstored-${i}`" class="timeline__node timeline__node--unstored">
              <span aria-hidden="true" class="timeline__dot" />
              <span class="timeline__text">
                <b>{{ formatDate(amendment.amendedAt) }}</b>
                <small>{{ amendment.brief }}</small>
              </span>
              <span class="tag">未存全文</span>
            </li>
          </ol>
        </div>
      </section>

      <!-- what changed between them -->
      <article class="sheet timeline__result" data-flip>
        <header class="timeline__head">
          <h3>
            第 {{ selected.number }} 條
            <span v-if="shownSubtitle">【{{ shownSubtitle }}】</span>
            <span v-if="entry && entry.status !== 'unchanged'" :class="['tag', STATUS_TONE[entry.status], 'no-print']">{{
              STATUS_LABEL[entry.status]
            }}</span>
          </h3>
          <q-btn-toggle
            v-if="hasBoth"
            v-model="layout"
            :options="LAYOUTS"
            aria-label="顯示方式"
            class="segmented no-print"
            no-caps
            unelevated
            @update:model-value="trackLayout"
          />
        </header>
        <div class="timeline__span">
          <template v-if="earlier.length">
            <q-select
              :model-value="fromId"
              :options="earlier"
              aria-label="起點版本"
              class="no-print"
              dense
              emit-value
              map-options
              options-dense
              outlined
              @update:model-value="pickFrom"
            />
            <span class="print-only">{{ labelOf(fromIndex) }}</span>
          </template>
          <span><span v-if="earlier.length" aria-label="到" role="img">→ </span>{{ labelOf(toIndex) }}</span>
        </div>

        <p v-if="!after && !before" class="text-label-2">這兩個版本都沒有本條。</p>
        <template v-else-if="!hasBoth">
          <p class="timeline__hint">
            {{ before ? '本條在終點版本已經刪除。' : earlier.length ? '起點版本還沒有本條。' : '這是存下全文的最早版本。' }}
          </p>
          <DiffBody :after="textOf(after ?? before)" :before="textOf(after ?? before)" :fold="false" plain side="new" />
        </template>
        <template v-else>
          <p v-if="entry?.status === 'noted'" class="timeline__hint">條文未改。{{ noteOf(entry) }}</p>
          <p v-else-if="entry?.status === 'unchanged'" class="timeline__hint">這兩個版本的本條相同。</p>
          <SplitPane v-if="layout === 'side'" kind="side">
            <template #start>
              <p class="timeline__side-label">修正前</p>
              <DiffBody :after="textOf(after)" :before="textOf(before)" :fold="false" side="old" />
            </template>
            <template #end>
              <p class="timeline__side-label">修正後</p>
              <DiffBody :after="textOf(after)" :before="textOf(before)" :fold="false" side="new" />
            </template>
          </SplitPane>
          <CompareRewrite v-else-if="entry && isRewrite(entry)" :after="textOf(after)" :before="textOf(before)" />
          <DiffBody v-else :after="textOf(after)" :before="textOf(before)" :fold="!printing" />
        </template>

        <footer class="timeline__actions no-print">
          <q-btn
            v-if="link"
            :href="link"
            :icon="matOpenInNew"
            class="btn-tinted"
            label="開啟公布令"
            no-caps
            target="_blank"
            unelevated
            @click="trackChoice('compare_action', 'open_order')"
          />
          <q-btn color="primary" flat label="看整部法的比較" no-caps @click="whole" />
        </footer>
      </article>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { matChevronLeft, matChevronRight, matOpenInNew, matSearch } from '@quasar/extras/material-icons';
import { trackChoice } from 'src/ts/analytics.ts';
import { formatDate } from 'src/ts/text-utils.ts';
import { articleHistories, CURRENT, isRewrite, noteOf, statusOf, textOf } from 'src/ts/legislation-compare.ts';
import type { ArticleHistory, ComparedEntry, LawVersion } from 'src/ts/legislation-compare.ts';
import type { LegislationContent, LegislationHistory } from 'src/ts/models.ts';
import CompareRewrite from 'components/legislation/compare/CompareRewrite.vue';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import SplitPane from 'components/legislation/compare/SplitPane.vue';
import { STATUS_LABEL, STATUS_TONE } from 'components/legislation/compare/shared.ts';

// 條文年表: one article through every version whose text was stored.
const props = defineProps<{
  /** Oldest first, the law as it stands last. */
  versions: LawVersion[];
  /** The text of each version, in the same order. */
  contents: LegislationContent[][];
  history: LegislationHistory[];
  article?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  printing: boolean;
}>();
const emit = defineEmits<{
  select: [choice: { article: string; from?: string | undefined; to?: string | undefined }];
  whole: [choice: { from?: string | undefined; to?: string | undefined }];
}>();

const $q = useQuasar();
const LAYOUTS = [
  { label: '標記改動', value: 'marks' },
  { label: '並排', value: 'side' },
];
const layout = ref<'marks' | 'side'>('marks');
const trackLayout = (value: 'marks' | 'side') => trackChoice('compare_layout', value);

const histories = computed(() => articleHistories(props.contents));
const lastChange = (item: ArticleHistory) => item.changes[item.changes.length - 1] ?? 0;
// the most often changed first, then the law's own order
const changedArticles = computed(() => histories.value.filter((h) => h.changes.length).sort((a, b) => b.changes.length - a.changes.length));

const query = ref<string | null>('');
const listed = computed(() => {
  const needle = (query.value ?? '').replace(/\s+/g, '');
  if (!needle) return changedArticles.value;
  return histories.value.filter((h) => `第${h.number}條${h.subtitle}`.replace(/\s+/g, '').includes(needle));
});

const selected = computed(() => {
  const asked = histories.value.find((h) => h.number === props.article);
  if (asked) return asked;
  return [...changedArticles.value].sort((a, b) => lastChange(b) - lastChange(a))[0] ?? histories.value[0];
});
const articleLabel = (item: ArticleHistory) => `第 ${item.number} 條${item.subtitle ? `【${item.subtitle}】` : ''}（改過 ${item.changes.length} 次）`;
const options = computed(() => {
  const list = changedArticles.value.length ? changedArticles.value : histories.value;
  return selected.value && !list.includes(selected.value) ? [selected.value, ...list] : list;
});

const last = computed(() => props.versions.length - 1);
const indexOf = (id: string | undefined) => props.versions.findIndex((v) => v.id === id);

/** The versions that mean something for this article: the first that has it, and each that changed it. */
const pointIndexes = computed(() => {
  const item = selected.value;
  if (!item) return [];
  const first = item.states.findIndex((s) => s !== undefined);
  return [...new Set([first, ...item.changes])].sort((a, b) => a - b);
});

const toIndex = computed(() => {
  const asked = indexOf(props.to);
  return asked >= 0 ? asked : (pointIndexes.value[pointIndexes.value.length - 1] ?? last.value);
});
// The point the chosen version falls in: a version that left the article alone reads as the point before it.
const pointAt = (index: number) => [...pointIndexes.value].reverse().find((p) => p <= index);
const toPoint = computed(() => pointAt(toIndex.value));
const fromIndex = computed(() => {
  const asked = indexOf(props.from);
  if (asked >= 0 && asked < toIndex.value) return asked;
  const previous = [...pointIndexes.value].reverse().find((p) => p < (toPoint.value ?? 0));
  if (previous !== undefined) return previous;
  // an article with no earlier state is set against the version before it arrived (-1: there is none)
  const arrived = pointIndexes.value[0] ?? 0;
  return (arrived > 0 ? arrived : toIndex.value) - 1;
});
const fromPoint = computed(() => (fromIndex.value >= 0 ? pointAt(fromIndex.value) : undefined));

const fromId = computed(() => props.versions[fromIndex.value]?.id);
const toId = computed(() => props.versions[toIndex.value]?.id);

const isLatestPoint = (index: number) => index === pointIndexes.value[pointIndexes.value.length - 1];
function labelOf(index: number) {
  const version = props.versions[index];
  if (!version || version.id === CURRENT) return '現行條文';
  return `${formatDate(version.date)} 版${isLatestPoint(index) ? '（現行）' : ''}`;
}

const points = computed(() =>
  [...pointIndexes.value].reverse().map((index) => ({
    index,
    id: props.versions[index]!.id,
    label: labelOf(index),
    note: props.versions[index]!.id === CURRENT ? '與最後存下全文的版本不同' : props.versions[index]!.brief,
  })),
);
const earlier = computed(() =>
  props.versions
    .slice(0, toIndex.value)
    .map((v, i) => ({ value: v.id, label: labelOf(i) }))
    .reverse(),
);

const unstored = computed(() => props.history.filter((h) => !h.contentId).sort((a, b) => b.amendedAt.valueOf() - a.amendedAt.valueOf()));
const since = computed(() => formatDate(props.versions[0]?.date));

const before = computed(() => selected.value?.states[fromIndex.value]);
const after = computed(() => selected.value?.states[toIndex.value]);
const entry = computed<ComparedEntry | undefined>(() => {
  if (!before.value && !after.value) return undefined;
  return {
    key: 'article',
    status: statusOf(before.value, after.value),
    ...(before.value && { before: before.value }),
    ...(after.value && { after: after.value }),
  };
});
const hasBoth = computed(() => !!before.value && !!after.value && !after.value.deleted && !before.value.deleted);
const shownSubtitle = computed(() => (after.value ?? before.value)?.subtitle);
const link = computed(() => props.versions[toIndex.value]?.link);

watch(
  () => selected.value?.number,
  () => (layout.value = 'marks'),
);

// The article opened on may be far down the list: bring it into the list's view, leaving the page where it is.
const list = ref<HTMLElement | null>(null);
watch(
  list,
  () => {
    const current = list.value?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list.value || !current) return;
    const offset = current.getBoundingClientRect().top - list.value.getBoundingClientRect().top;
    list.value.scrollTop += offset - (list.value.clientHeight - current.clientHeight) / 2;
  },
  { flush: 'post' },
);

// Where the two panels stand beside the text, either can be folded to a rail to give the text the room; with both folded the rails share
// one column. Remembered for next time.
type Panel = 'articles' | 'points';
const PANELS_KEY = 'compare-folded-panels';
const wide = computed(() => !$q.screen.lt.md);
const folded = reactive({ articles: false, points: false, ...rememberedFolds() });
const root = ref<HTMLElement | null>(null);

function rememberedFolds(): Partial<Record<Panel, boolean>> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PANELS_KEY) ?? '{}') as Partial<Record<Panel, unknown>> | null;
    return { articles: stored?.articles === true, points: stored?.points === true };
  } catch {
    return {};
  }
}

const MOVE = { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' };

async function fold(panel: Panel, away: boolean) {
  const all = (selector: string) => [...root.value!.querySelectorAll<HTMLElement>(selector)];
  const boxes = all('[data-flip]');
  const bodies = all('.timeline__body');
  // where each box is seen now, part way through an earlier move included
  const from = boxes.map((box) => box.getBoundingClientRect());
  // a closing panel keeps its width inside, so that its text does not wrap again as it narrows
  for (const body of bodies) body.style.width = `${body.offsetWidth}px`;
  for (const box of boxes) box.getAnimations().forEach((animation) => animation.cancel());

  folded[panel] = away;
  trackChoice('compare_panel', `${panel}_${away ? 'closed' : 'open'}`);
  try {
    window.localStorage.setItem(PANELS_KEY, JSON.stringify(folded));
  } catch {
    // remembered for this visit only
  }
  await nextTick();

  // an open panel takes its new width at once, and is uncovered as it widens
  for (const body of bodies) {
    if (body.closest('.timeline__panel--folded')) continue;
    body.style.width = '';
    body.style.width = `${body.offsetWidth}px`;
  }
  const release = () => bodies.forEach((body) => (body.style.width = ''));
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) release();
  else slide(boxes, from, release);
  // the button that was pressed is hidden now: hand the focus to the one that undoes it
  root.value?.querySelector<HTMLElement>(`[data-${away ? 'unfold' : 'fold'}="${panel}"]`)?.focus({ preventScroll: true });
}

// The grid jumps to its new shape; each box is then drawn from where it was to where it now is.
function slide(boxes: HTMLElement[], from: DOMRect[], done: () => void) {
  const moves = boxes.map((box, i) => {
    const was = from[i]!;
    const is = box.getBoundingClientRect();
    const start: Keyframe = { transform: `translate(${was.left - is.left}px, ${was.top - is.top}px)`, width: `${was.width}px` };
    const end: Keyframe = { transform: 'translate(0, 0)', width: `${is.width}px` };
    // A panel's height moves too. The margin holds the room it takes at its final size, so that nothing below it moves twice.
    if (box.classList.contains('timeline__panel')) {
      Object.assign(start, { height: `${was.height}px`, marginBottom: `${is.height - was.height}px` });
      Object.assign(end, { height: `${is.height}px`, marginBottom: '0px' });
    }
    return box.animate([start, end], MOVE);
  });
  moves[0]!.onfinish = done;
}

function pickArticle(item: ArticleHistory) {
  trackChoice('compare_article', item.number);
  emit('select', { article: item.number });
}

function pickPoint(index: number) {
  trackChoice('compare_jump', 'timeline');
  emit('select', { article: selected.value!.number, to: props.versions[index]!.id });
}

function whole() {
  trackChoice('compare_action', 'whole_law');
  emit('whole', { from: fromId.value, to: toId.value });
}

function pickFrom(id: string) {
  trackChoice('compare_from', id);
  emit('select', { article: selected.value!.number, from: id, to: toId.value });
}
</script>

<style lang="scss">
.timeline {
  --articles-width: 230px;
  --points-width: 270px;
  display: grid;
  grid-template-columns: var(--articles-width) var(--points-width) minmax(0, 1fr);
  align-items: start;
  gap: 16px;

  &.timeline--articles-folded {
    --articles-width: 44px;
  }

  &.timeline--points-folded {
    --points-width: 44px;
  }

  // both folded: one rail above the other, in one column
  &.timeline--articles-folded.timeline--points-folded {
    grid-template-columns: 44px minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    row-gap: 10px;

    .timeline__articles {
      grid-area: 1 / 1;
    }

    .timeline__points {
      grid-area: 2 / 1;
    }

    .timeline__result {
      grid-area: 1 / 2 / span 2;
    }
  }

  ul,
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  &__panel {
    position: relative;
    overflow: hidden;
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
  }

  &__articles ul {
    max-height: 62vh;
    overflow-y: auto;
  }

  &__panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;

    h2 {
      margin: 0 4px;
      font-size: 0.95rem;
      font-weight: 700;
      line-height: 1.5;
    }
  }

  &__fold {
    color: var(--label-2);

    @media (pointer: coarse) {
      min-width: 44px;
      min-height: 44px;
    }
  }

  // a folded panel: a strip that names it and brings it back
  &__rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    gap: 8px;
    padding: 12px 0;
    border: 0;
    border-radius: 15px;
    background: none;
    color: var(--label);
    font: inherit;
    font-size: 0.9rem;
    font-weight: 700;
    cursor: pointer;

    &:hover {
      background: var(--surface-hover);
    }

    // the panel clips what reaches outside it
    &:focus-visible {
      border-radius: 15px;
      outline-offset: -3px;
    }

    span {
      writing-mode: vertical-rl;
      letter-spacing: 0.15em;
      white-space: nowrap;
    }
  }

  // A panel has two faces, its contents and its rail. The one not in use fades out over the other and leaves the tab order.
  &__body,
  &__rail {
    transition: opacity 0.25s ease;
  }

  .timeline__panel--folded > .timeline__body,
  .timeline__panel:not(.timeline__panel--folded) > .timeline__rail {
    position: absolute;
    top: 0;
    left: 0;
    visibility: hidden;
    opacity: 0;
    transition:
      opacity 0.15s ease,
      visibility 0s linear 0.15s;
  }

  @media (prefers-reduced-motion: reduce) {
    .timeline__panel > * {
      transition: none;
    }
  }

  &__article,
  &__node {
    display: flex;
    width: 100%;
    gap: 10px;
    padding: 8px 10px;
    border: 0;
    border-radius: 10px;
    background: none;
    color: var(--label);
    font: inherit;
    font-size: 0.9rem;
    line-height: 1.5;
    text-align: left;
  }

  button.timeline__article,
  button.timeline__node {
    cursor: pointer;

    &:hover {
      background: var(--surface-hover);
    }

    &[aria-current] {
      background: var(--accent-tint);
    }
  }

  &__article {
    align-items: center;
    justify-content: space-between;

    span {
      min-width: 0;
    }

    small,
    em {
      display: block;
      color: var(--label-2);
      font-size: 0.8rem;
      font-style: normal;
    }

    em {
      white-space: nowrap;
      font-weight: 700;
    }
  }

  &__node {
    align-items: flex-start;

    &--unstored {
      color: var(--label-2);
    }
  }

  &__dot {
    flex: none;
    width: 14px;
    height: 14px;
    margin-top: 4px;
    border: 3px solid var(--label-2);
    border-radius: 50%;
  }

  &__node--from &__dot,
  &__node--to &__dot {
    border-color: var(--accent);
    background: var(--accent);
  }

  &__text {
    flex: 1;
    min-width: 0;

    b,
    small {
      display: block;
    }

    small {
      color: var(--label-2);
      font-size: 0.8rem;
    }
  }

  &__hint {
    margin: 0 4px;
    color: var(--label-2);
    font-size: 0.8rem;
  }

  &__result.sheet {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
    max-width: none;
    line-height: 1.85;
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
      font-size: 1.2rem;
      font-weight: 700;
      line-height: 1.5;
    }
  }

  &__span {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    color: var(--label-2);
    font-size: 0.9rem;

    .q-select {
      min-width: 180px;
    }
  }

  &__side-label {
    margin: 0 0 4px;
    color: var(--label-2);
    font-size: 0.85rem;
    font-weight: 700;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
    padding-top: 14px;
    border-top: 1px solid var(--separator);
  }

  // Not wide enough for three columns: the text goes below the panels, unless folding one has made room beside them.
  @media screen and (min-width: 1024px) and (max-width: 1199px) {
    --articles-width: 200px;
    --points-width: 230px;

    &:not(.timeline--articles-folded, .timeline--points-folded) {
      grid-template-columns: 210px minmax(0, 1fr);

      .timeline__result {
        grid-column: 1 / -1;
      }
    }
  }

  @media screen and (max-width: 1023px) {
    grid-template-columns: minmax(0, 1fr);

    // the points in a row, to be swept along
    .timeline__points {
      .timeline__body {
        padding: 6px;
      }

      .timeline__panel-head {
        display: contents;
      }

      h2 {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }

      ol {
        display: flex;
        // newest at the right, and the row opens scrolled to that end
        flex-direction: row-reverse;
        overflow-x: auto;
      }

      li {
        flex: 1 0 104px;
      }

      .timeline__node {
        flex-direction: column;
        align-items: center;
        min-height: 56px;
        gap: 4px;
        text-align: center;
      }

      small,
      .tag {
        display: none;
      }
    }
  }
}

@media print {
  .timeline {
    display: block;

    .timeline__result.sheet {
      font-size: 12pt;
    }
  }
}
</style>
