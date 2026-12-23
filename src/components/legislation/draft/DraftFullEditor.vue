<template>
  <div class="draft-layout">
    <section class="draft-layout__main">
      <div class="draft-tools">
        <q-toggle :model-value="reorder" label="拖曳排序" @update:model-value="setReorder" />
      </div>

      <div class="surface draft-sheet">
        <VueDraggable v-model="store.fullContent" :animation="150" :disabled="!reorder" handle=".draft-item__handle" @update="renumber">
          <div v-for="(content, i) of store.fullContent" :id="`draft-${content.index}`" :key="content.index" class="draft-item">
            <div class="draft-item__body">
              <q-icon v-if="reorder" :name="matDragIndicator" aria-label="拖曳以調整順序" class="draft-item__handle" role="img" size="24px" />
              <div class="draft-item__content">
                <div v-if="editing === i" class="clause-editor">
                  <header class="clause-editor__head">
                    <h3>{{ headingOf(content) }} <span class="tag tag--accent">編輯中</span></h3>
                    <q-btn :icon="matCheck" color="primary" label="完成" no-caps unelevated @click="close" />
                  </header>
                  <DraftClauseFields
                    v-model:content="store.fullContent[i]!"
                    :original="opened"
                    :suggest="(type) => suggest(i, type)"
                    :titles="true"
                    autofocus
                  />
                  <q-checkbox v-model="content.deleted" label="標示為刪除（保留條次）" />
                </div>
                <div v-else class="draft-full-row">
                  <LegislationContent :content="content" class="draft-full-row__text" />
                  <div v-if="!reorder" class="clause-row__actions">
                    <q-btn :icon="matEdit" color="primary" dense flat label="修改" no-caps @click="open(i)" />
                    <q-btn :icon="matDelete" color="negative" dense flat label="移除" no-caps @click="remove(i)" />
                    <q-btn :aria-label="`在${content.title}下方新增條文`" :icon="matPlaylistAdd" color="primary" dense flat round @click="add(i + 1)">
                      <q-tooltip>在下方新增條文</q-tooltip>
                    </q-btn>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </VueDraggable>
        <q-btn :icon="matAdd" class="draft-sheet__add" color="primary" flat label="在最後新增條文" no-caps @click="add(store.fullContent.length)" />
      </div>
    </section>

    <aside class="draft-panel surface">
      <h2>全文修正</h2>
      <p class="draft-panel__saved"><q-icon :name="matCloudDone" size="16px" />已自動儲存在這台裝置</p>
      <p class="draft-panel__empty">共 {{ store.fullContent.length }} 項，送出時以這份全文取代現行條文。</p>
      <q-btn
        :disable="!store.fullContent.length"
        class="full-width"
        color="primary"
        label="預覽全文並送出"
        no-caps
        unelevated
        @click="emit('review')"
      />
      <q-btn class="full-width" color="primary" flat label="匯出草案檔（.ckla）" no-caps @click="emit('export')" />
    </aside>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { VueDraggable } from 'vue-draggable-plus';
import { matAdd, matCheck, matCloudDone, matDelete, matDragIndicator, matEdit, matPlaylistAdd } from '@quasar/extras/material-icons';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import { ContentType } from 'src/ts/models.ts';
import type { LegislationContent as Content } from 'src/ts/models.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { headingOf } from 'src/ts/legislation-compare.ts';
import { suggestTitle } from 'src/ts/draft-changes.ts';
import { insertingContent } from 'src/ts/legislation-editing.ts';
import LegislationContent from 'components/legislation/LegislationContent.vue';
import DraftClauseFields from 'components/legislation/draft/DraftClauseFields.vue';
import { confirm } from 'components/legislation/draft/use-clause-actions.ts';

// 全文修正: the whole law, rewritten.
const emit = defineEmits<{ review: []; export: [] }>();
const store = useDraftAmendmentStore();

const reorder = ref(false);
const editing = ref<number | null>(null);

const renumber = () => store.fullContent.forEach((content, i) => (content.index = i));
const suggest = (position: number, type: ContentType) => suggestTitle(store.fullContent, position - 1, type);

const isBlank = (i: number) => !store.fullContent[i]?.content?.trim() && !store.fullContent[i]?.subtitle?.trim();
// an item added and left empty was never wanted
let added: number | null = null;
// The item as it read when it was opened, so that only what is typed now gets tidied.
const opened = ref<Content | undefined>(undefined);

function close(): number | null {
  const position = editing.value;
  const dropped = position !== null && position === added && isBlank(position) ? position : null;
  editing.value = null;
  added = null;
  if (dropped !== null) store.removeFullContent(dropped);
  return dropped;
}
onBeforeUnmount(close);

/** Closes what is open and says where `position` is afterwards: dropping a blank item moves the ones below it up. */
function closeBefore(position: number): number {
  const dropped = close();
  return dropped !== null && dropped < position ? position - 1 : position;
}

function open(i: number) {
  const position = closeBefore(i);
  trackChoice('draft_clause', 'open');
  opened.value = { ...store.fullContent[position]! };
  editing.value = position;
}

function add(at: number) {
  const position = closeBefore(at);
  trackChoice('draft_clause', 'add');
  const type = JSON.parse(JSON.stringify(ContentType.Clause)) as ContentType;
  const title = suggestTitle(store.fullContent, position - 1, ContentType.Clause);
  store.fullContent = insertingContent(store.fullContent, position, { type, title, subtitle: '', content: '', deleted: false, index: position });
  opened.value = undefined;
  editing.value = position;
  added = position;
}

function remove(i: number) {
  const position = closeBefore(i);
  trackChoice('draft_clause', 'remove');
  confirm('移除條文', `要把${store.fullContent[position]!.title}從草案全文中移除嗎？`, '移除', () => store.removeFullContent(position));
}

function setReorder(value: boolean) {
  trackChoice('draft_reorder', value ? 'on' : 'off');
  close();
  reorder.value = value;
}
</script>

<style lang="scss">
.draft-full-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 4px 8px;
  padding: 4px 0;

  &__text {
    flex: 1 1 320px;
    min-width: 0;
  }
}
</style>
