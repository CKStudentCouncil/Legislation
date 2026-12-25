<template>
  <div class="draft-layout">
    <section class="draft-layout__main">
      <div class="draft-tools">
        <q-input
          v-model="query"
          :disable="reorder"
          aria-label="找條次、條名或內容"
          class="draft-tools__search"
          clearable
          dense
          filled
          placeholder="找條次、條名或內容"
        >
          <template #prepend><q-icon :name="matSearch" size="20px" /></template>
        </q-input>
        <q-toggle :model-value="expandAll" label="顯示全部條文" @update:model-value="setExpandAll" />
        <q-toggle :model-value="reorder" label="拖曳排序" @update:model-value="setReorder" />
      </div>

      <div class="surface draft-sheet">
        <p v-if="query && !store.partialContent.some(isShown)" class="draft-sheet__none">沒有符合「{{ query }}」的條文。</p>
        <VueDraggable v-model="store.partialContent" :animation="150" :disabled="!reorder" handle=".draft-item__handle">
          <div v-for="(item, i) of store.partialContent" :id="`draft-${item.id}`" :key="item.id" class="draft-item">
            <button v-if="!reorder && !query && foldLabel.has(item.id)" class="fold-button draft-item__fold" type="button" @click="openFold(item.id)">
              <q-icon :name="matUnfoldMore" size="16px" />{{ foldLabel.get(item.id) }}
            </button>
            <div v-show="isShown(item)" class="draft-item__body">
              <q-icon v-if="reorder" :name="matDragIndicator" aria-label="拖曳以調整順序" class="draft-item__handle" role="img" size="24px" />
              <div class="draft-item__content">
                <DraftClauseEditor v-if="editing === item.id && !phone" v-model:item="store.partialContent[i]!" @done="close" />
                <DraftClauseRow
                  v-else
                  v-model:item="store.partialContent[i]!"
                  :expanded="expandAll || expanded.has(item.id)"
                  :reorder="reorder"
                  @add="add(i + 1)"
                  @delete="markDeleted(item)"
                  @edit="open(item.id)"
                  @expand="toggle(item.id)"
                  @remove="remove(item)"
                  @restore="restore(item)"
                />
              </div>
            </div>
          </div>
        </VueDraggable>
        <q-btn
          :icon="matAdd"
          class="draft-sheet__add"
          color="primary"
          flat
          label="在最後新增條文"
          no-caps
          @click="add(store.partialContent.length)"
        />
      </div>
    </section>

    <aside class="draft-panel surface">
      <h2>本草案的變更（{{ changed.length }}）</h2>
      <p class="draft-panel__saved"><q-icon :name="matCloudDone" size="16px" />已自動儲存在這台裝置</p>
      <p v-if="!changed.length" class="draft-panel__empty">還沒有任何修改。在左邊的條文按「修正」開始。</p>
      <ul v-else>
        <li v-for="item of changed" :key="item.id">
          <button type="button" @click="goTo(item)">
            <b>{{ item.current.title }}</b>
            <span :class="['tag', TONE[item.status as keyof typeof TONE]]">{{ CHANGE_LABELS[item.status as keyof typeof TONE] }}</span>
            <span v-if="lacksReason(item)" class="tag tag--warn draft-panel__state">缺說明</span>
            <span v-else class="draft-panel__state draft-panel__state--done"><q-icon :name="matCheck" size="14px" />已寫說明</span>
          </button>
        </li>
      </ul>
      <q-btn :disable="!changed.length" class="full-width" color="primary" label="預覽對照表並送出" no-caps unelevated @click="emit('review')" />
      <q-btn class="full-width" color="primary" flat label="匯出草案檔（.ckla）" no-caps @click="emit('export')" />
    </aside>

    <q-dialog :model-value="phone && !!editingItem" position="bottom" @update:model-value="(open: boolean) => !open && close()">
      <q-card v-if="editingItem" class="draft-bottom-sheet">
        <DraftClauseEditor v-model:item="store.partialContent[positionOf(editingItem)]!" sheet @done="close" />
      </q-card>
    </q-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { VueDraggable } from 'vue-draggable-plus';
import { matAdd, matCheck, matCloudDone, matDragIndicator, matSearch, matUnfoldMore } from '@quasar/extras/material-icons';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import type { DraftContent } from 'stores/draft-amendment.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { clauseRange, isClause } from 'src/ts/legislation-compare.ts';
import { CHANGE_LABELS, changedItems, foldableRuns, lacksReason, matchesClause } from 'src/ts/draft-changes.ts';
import DraftClauseEditor from 'components/legislation/draft/DraftClauseEditor.vue';
import DraftClauseRow from 'components/legislation/draft/DraftClauseRow.vue';
import { useClauseActions } from 'components/legislation/draft/use-clause-actions.ts';
import { scrollToElement } from 'components/legislation/compare/shared.ts';

// 就地修正: the law itself, changed where it stands.
const props = defineProps<{ /** An item to open on arrival. */ focus?: string | undefined }>();
const emit = defineEmits<{ review: []; export: [] }>();

const store = useDraftAmendmentStore();
const $q = useQuasar();
const actions = useClauseActions();
const { markDeleted, remove, restore, positionOf } = actions;

const TONE = { modified: 'tag--accent', added: 'tag--ins', deleted: 'tag--del' };
const phone = computed(() => $q.screen.lt.md);
const changed = computed(() => changedItems(store.partialContent));

// What is folded is decided as the draft is opened, so that nothing folds away under the drafter's hands.
const runs = ref(foldableRuns(store.partialContent));
const openedRuns = reactive(new Set<string>());
watch(
  () => store.activeDraftId,
  () => {
    runs.value = foldableRuns(store.partialContent);
    openedRuns.clear();
  },
);
const folded = computed(() => new Set(runs.value.filter((run) => !openedRuns.has(run.ids[0]!)).flatMap((run) => run.ids)));
const foldLabel = computed(() => {
  const byId = new Map(store.partialContent.map((item) => [item.id, item]));
  return new Map(
    runs.value
      .filter((run) => !openedRuns.has(run.ids[0]!))
      .map((run) => {
        const clauses = run.ids.flatMap((id) => {
          const content = byId.get(id)?.current;
          return content && isClause(content) ? [content] : [];
        });
        return [run.ids[0]!, clauses.length ? `${clauseRange(clauses)}未修正` : `${run.ids.length} 項未修正`];
      }),
  );
});

function openFold(id: string) {
  trackChoice('draft_clause', 'fold_open');
  openedRuns.add(id);
}

const query = ref<string | null>('');
const reorder = ref(false);
const isShown = (item: DraftContent) => {
  if (reorder.value) return true;
  const needle = query.value ?? '';
  if (needle) return matchesClause(item.current, needle) || (!!item.originalContent && matchesClause(item.originalContent, needle));
  return !folded.value.has(item.id);
};

const expandAll = ref(false);
const expanded = reactive(new Set<string>());
function toggle(id: string) {
  if (!expanded.delete(id)) expanded.add(id);
  trackChoice('draft_clauses_shown', expanded.has(id) ? 'one_open' : 'one_closed');
}
function setExpandAll(value: boolean) {
  trackChoice('draft_clauses_shown', value ? 'full' : 'compact');
  expandAll.value = value;
}

function setReorder(value: boolean) {
  trackChoice('draft_reorder', value ? 'on' : 'off');
  close();
  query.value = '';
  reorder.value = value;
}

const editing = ref<string | null>(null);
const editingItem = computed(() => store.partialContent.find((item) => item.id === editing.value));

function close() {
  const item = editingItem.value;
  editing.value = null;
  if (item) actions.dropIfBlank(item);
}
// leaving for the review or the other editor drops an article that was added and left empty
onBeforeUnmount(close);

function open(id: string) {
  if (editing.value !== id) close();
  trackChoice('draft_clause', 'open');
  editing.value = id;
}

function add(position: number) {
  close();
  const item = actions.add(position);
  editing.value = item.id;
  query.value = '';
}

async function reveal(id: string) {
  const run = runs.value.find((r) => r.ids.includes(id));
  if (run) openedRuns.add(run.ids[0]!);
  query.value = '';
  await nextTick();
  scrollToElement(`draft-${id}`);
}

function goTo(item: DraftContent) {
  trackChoice('draft_panel', 'change');
  if (item.status !== 'deleted') open(item.id);
  void reveal(item.id);
}

watch(
  () => props.focus,
  (id) => {
    if (!id) return;
    const item = store.partialContent.find((other) => other.id === id);
    if (item && item.status !== 'deleted') editing.value = id;
    void reveal(id);
  },
  { immediate: true },
);
</script>

<style lang="scss">
.draft-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  align-items: start;
  gap: 20px;

  @media screen and (max-width: 1023px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.draft-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-bottom: 12px;

  &__search {
    flex: 1 1 240px;
  }
}

.draft-sheet {
  padding: 8px 24px 16px;
  line-height: 1.75;

  @media screen and (max-width: 599px) {
    padding: 8px 14px 14px;
  }

  &__none {
    padding: 24px 0;
    color: var(--label-2);
    text-align: center;
  }

  &__add {
    margin-top: 8px;
  }
}

.draft-item {
  scroll-margin-top: 72px;

  & + & > .draft-item__body {
    border-top: 1px solid var(--separator);
  }

  &__fold {
    margin: 8px 0;
  }

  &__body {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  &__handle {
    margin-top: 12px;
    color: var(--label-2);
    cursor: grab;
    touch-action: none;
  }

  &__content {
    flex: 1;
    min-width: 0;

    > .clause-editor {
      margin: 8px -12px;
    }
  }
}

.draft-panel {
  position: sticky;
  top: 68px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: calc(100vh - 84px);
  overflow-y: auto;
  padding: 16px;

  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.5;
  }

  p {
    margin: 0;
  }

  &__saved,
  &__empty {
    color: var(--label-2);
    font-size: 0.8rem;
  }

  &__saved {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li button {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 40px;
    padding: 6px 0;
    border: 0;
    border-top: 1px solid var(--separator);
    background: none;
    color: var(--label);
    font: inherit;
    font-size: 0.9rem;
    text-align: left;
    cursor: pointer;
  }

  &__state {
    margin-left: auto;

    &--done {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: var(--accent);
      font-size: 0.8rem;
      font-weight: 700;
    }
  }

  @media screen and (max-width: 1023px) {
    position: static;
    max-height: none;
  }
}

.draft-bottom-sheet {
  width: 100%;
  max-height: 88vh;
  overflow-y: auto;
  border-radius: 20px 20px 0 0 !important;
}
</style>
