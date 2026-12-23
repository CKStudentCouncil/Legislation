<template>
  <div class="draft-guided">
    <DraftSteps :current="step === 'pick' ? 0 : 1" :reachable="queue.length ? 2 : 0" @pick="pickStep" />

    <!-- 1: which clauses -->
    <section v-if="step === 'pick'" class="surface draft-guided__card">
      <h2>你想改哪幾條？</h2>
      <q-input v-model="query" aria-label="找條次、條名或內容" clearable dense filled placeholder="找條次、條名或內容">
        <template #prepend><q-icon :name="matSearch" size="20px" /></template>
      </q-input>
      <ul class="draft-guided__list">
        <li v-for="item of choices" :key="item.id">
          <button :aria-pressed="inQueue(item)" type="button" @click="togglePick(item)">
            <span class="draft-guided__what">
              <b>{{ headingOf(item.current) }}</b>
              <small>{{ textOf(item.current) || (item.status === 'deleted' ? '（刪除）' : '') }}</small>
            </span>
            <span v-if="item.status !== 'unchanged'" :class="['tag', TONE[item.status]]">{{ CHANGE_LABELS[item.status] }}</span>
            <q-icon :name="inQueue(item) ? matCheckCircle : matAddCircleOutline" :class="{ 'draft-guided__on': inQueue(item) }" size="24px" />
          </button>
        </li>
      </ul>
      <p v-if="!choices.length" class="draft-guided__none">沒有符合「{{ query }}」的條文。</p>
      <div class="draft-guided__nav">
        <q-btn :icon="matAdd" color="primary" flat label="新增一條全新條文" no-caps @click="addNew" />
        <q-btn
          :disable="!queue.length"
          :label="queue.length ? `開始修改（${queue.length} 條）` : '先選要改的條文'"
          color="primary"
          no-caps
          unelevated
          @click="startEditing(0)"
        />
      </div>
    </section>

    <!-- 2: one at a time -->
    <section v-else-if="current" :key="current.id" class="surface draft-guided__card">
      <header class="draft-guided__head">
        <h2>{{ headingOf(current.current) }}</h2>
        <span>第 {{ index + 1 }} 條，共 {{ queue.length }} 條</span>
      </header>

      <q-expansion-item
        v-if="current.originalContent"
        v-model="showOriginal"
        class="draft-guided__original"
        dense
        label="現行條文"
        @after-hide="trackChoice('draft_panel', 'original_closed')"
        @after-show="trackChoice('draft_panel', 'original')"
      >
        <DiffBody :after="textOf(current.originalContent)" :before="textOf(current.originalContent)" :fold="false" plain side="new" />
      </q-expansion-item>
      <p v-else class="draft-guided__hint">這是新增的條文。核定公布後會排在全文最後。</p>

      <template v-if="current.status === 'deleted'">
        <p class="notice">本條在草案中刪除。</p>
      </template>
      <template v-else>
        <DraftClauseFields
          v-model:content="queue[index]!.current"
          :label="current.originalContent ? '改成' : '條文內容'"
          :original="current.originalContent"
          :suggest="suggest(current)"
          :titles="current.status === 'added'"
        />
        <template v-if="current.originalContent && current.status === 'modified'">
          <p class="draft-guided__label">你改了什麼</p>
          <DiffBody :after="textOf(current.current)" :before="textOf(current.originalContent)" />
        </template>
      </template>

      <DraftReasonField v-model="queue[index]!.comment" label="為什麼這樣改（會寫進說明欄）" />

      <div class="draft-guided__remove">
        <q-btn v-if="current.status === 'added'" :icon="matDelete" color="negative" flat label="移除這一條" no-caps @click="remove(current)" />
        <q-btn v-else-if="current.status === 'deleted'" :icon="matUndo" color="primary" flat label="取消刪除" no-caps @click="restore(current)" />
        <template v-else>
          <q-btn v-if="current.status === 'modified'" :icon="matUndo" color="primary" flat label="還原現行條文" no-caps @click="restore(current)" />
          <q-btn :icon="matDelete" color="negative" flat label="刪除本條" no-caps @click="markDeleted(current)" />
        </template>
      </div>

      <div class="draft-guided__nav draft-guided__nav--steps">
        <q-btn :icon="matArrowBack" :label="index ? '上一條' : '回到選條文'" color="primary" flat no-caps @click="previous" />
        <q-btn :icon-right="matArrowForward" :label="nextLabel" color="primary" no-caps unelevated @click="next" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import {
  matAdd,
  matAddCircleOutline,
  matArrowBack,
  matArrowForward,
  matCheckCircle,
  matDelete,
  matSearch,
  matUndo,
} from '@quasar/extras/material-icons';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import type { DraftContent } from 'stores/draft-amendment.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { headingOf, textOf } from 'src/ts/legislation-compare.ts';
import { CHANGE_LABELS, matchesClause, refreshStatus } from 'src/ts/draft-changes.ts';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DraftClauseFields from 'components/legislation/draft/DraftClauseFields.vue';
import DraftReasonField from 'components/legislation/draft/DraftReasonField.vue';
import DraftSteps from 'components/legislation/draft/DraftSteps.vue';
import { useClauseActions } from 'components/legislation/draft/use-clause-actions.ts';

// 分步引導: choose the clauses, then take them one at a time, each with its reason.
const props = defineProps<{ /** An item to open on arrival. */ focus?: string | undefined }>();
const emit = defineEmits<{ review: [] }>();

const store = useDraftAmendmentStore();
const $q = useQuasar();
const actions = useClauseActions();
const { restore, markDeleted, suggest } = actions;

const TONE = { modified: 'tag--accent', added: 'tag--ins', deleted: 'tag--del' };

// What was chosen but not yet changed is only remembered while the page is open: the draft keeps changes.
const picked = reactive(new Set<string>());
const inQueue = (item: DraftContent) => item.status !== 'unchanged' || picked.has(item.id);
const queue = computed(() => store.partialContent.filter(inQueue));

const step = ref<'pick' | 'edit'>('pick');
const index = ref(0);
const current = computed(() => (step.value === 'edit' ? queue.value[index.value] : undefined));
const showOriginal = ref($q.screen.gt.sm);

watch(
  () => current.value?.current,
  () => current.value && refreshStatus(current.value),
  { deep: true },
);

const query = ref<string | null>('');
const choices = computed(() => {
  const needle = query.value ?? '';
  return store.partialContent.filter((item) => matchesClause(item.current, needle));
});

function togglePick(item: DraftContent) {
  if (!inQueue(item)) {
    trackChoice('draft_clause', 'pick');
    picked.add(item.id);
  } else if (item.status === 'unchanged') {
    trackChoice('draft_clause', 'unpick');
    picked.delete(item.id);
  } else if (item.status === 'added') {
    actions.remove(item);
  } else {
    picked.delete(item.id);
    restore(item);
  }
}

// an article that was added and left empty was never wanted
function dropBlank() {
  for (const item of [...store.partialContent]) actions.dropIfBlank(item);
}
onBeforeUnmount(dropBlank);

// a clause restored while walking through would otherwise drop out of the queue under the drafter
function holdQueue() {
  for (const item of queue.value) picked.add(item.id);
}

function go(to: 'pick' | 'edit', position = 0) {
  if (to === 'pick') dropBlank();
  step.value = to;
  index.value = position;
  window.scrollTo({ top: 0 });
}

function startEditing(position: number) {
  trackChoice('draft_guided_step', 'edit');
  holdQueue();
  go('edit', position);
}

function addNew() {
  const item = actions.add(store.partialContent.length);
  picked.add(item.id);
  startEditing(queue.value.findIndex((other) => other.id === item.id));
}

function remove(item: DraftContent) {
  actions.remove(item);
}

// removing the one being edited leaves the position to the next, or to the choosing when there is none
watch(
  () => queue.value.length,
  (length) => {
    if (step.value !== 'edit') return;
    if (!length) go('pick');
    else if (index.value >= length) index.value = length - 1;
  },
);

const nextLabel = computed(() => {
  const following = queue.value[index.value + 1];
  return following ? `下一條：${following.current.title}` : '檢查送出';
});

function review() {
  trackChoice('draft_guided_step', 'review');
  dropBlank();
  emit('review');
}

function next() {
  trackChoice('draft_guided_step', 'next');
  if (index.value + 1 < queue.value.length) go('edit', index.value + 1);
  else review();
}

function previous() {
  trackChoice('draft_guided_step', 'previous');
  if (index.value) go('edit', index.value - 1);
  else go('pick');
}

function pickStep(to: number) {
  if (to === 2) review();
  else if (to === 1) startEditing(0);
  else {
    trackChoice('draft_guided_step', 'pick');
    go('pick');
  }
}

watch(
  () => props.focus,
  (id) => {
    if (!id) return;
    const position = queue.value.findIndex((item) => item.id === id);
    if (position < 0) return;
    holdQueue();
    go('edit', position);
  },
  { immediate: true },
);
</script>

<style lang="scss">
.draft-guided {
  max-width: 760px;
  margin: 0 auto;

  &__card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 24px 32px;
    line-height: 1.75;

    h2 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 700;
      line-height: 1.5;
    }

    p {
      margin: 0;
    }
  }

  &__list {
    margin: 0;
    padding: 0;
    list-style: none;

    button {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 56px;
      padding: 6px 0;
      border: 0;
      border-top: 1px solid var(--separator);
      background: none;
      color: var(--label);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
  }

  &__what {
    flex: 1;
    min-width: 0;

    b,
    small {
      display: block;
    }

    small {
      overflow: hidden;
      color: var(--label-2);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  &__on {
    color: var(--accent);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;

    span {
      color: var(--label-2);
      font-size: 0.85rem;
    }
  }

  &__original {
    border-radius: 12px;
    background: var(--fill);
    overflow: hidden;

    .q-expansion-item__content {
      padding: 4px 16px 12px;
    }
  }

  &__label {
    color: var(--label-2);
    font-size: 0.8rem;
    font-weight: 700;
  }

  &__hint,
  &__none {
    color: var(--label-2);
    font-size: 0.9rem;
  }

  &__remove {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  &__nav {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    padding-top: 8px;
  }

  @media screen and (max-width: 599px) {
    &__card {
      padding: 16px 14px;
    }

    // the way on stays under the thumb
    &__nav--steps {
      position: sticky;
      bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom));
      z-index: 1;
      margin: 0 -14px -16px;
      padding: 10px 14px 12px;
      border-top: 1px solid var(--separator);
      background: var(--surface);
    }
  }
}
</style>
