<template>
  <div class="list-editor">
    <VueDraggable v-if="rows.length" v-model="rows" class="list-editor__rows" handle=".list-editor__handle">
      <div v-for="(item, index) in rows" :key="index" class="list-editor__row">
        <q-icon :name="matDragIndicator" aria-hidden="true" class="list-editor__handle" size="20px" />
        <q-input
          :aria-label="`${itemLabel} ${index + 1}`"
          :autogrow="multiline"
          :model-value="item"
          class="col"
          dense
          outlined
          @blur="dropIfEmpty(index)"
          @update:model-value="(value: string | number | null) => set(index, String(value ?? ''))"
        />
        <!-- mousedown is held back so that the field keeps the focus: a row emptied and then removed must not take the next one with it. -->
        <q-btn :aria-label="`移除${itemLabel} ${index + 1}`" :icon="matClose" dense flat round @click="remove(index)" @mousedown.prevent />
      </div>
    </VueDraggable>
    <!-- What is typed here is in the list from the first character, so saving at any moment keeps it; Enter or the button moves it up into a
         row of its own and clears the field for the next one. -->
    <div class="list-editor__row list-editor__row--new">
      <q-input
        :autogrow="multiline"
        :label="`新增${itemLabel}`"
        :model-value="pending"
        class="col"
        dense
        outlined
        @keydown.enter="onEnter"
        @update:model-value="type"
      />
      <q-btn :aria-label="`加入${itemLabel}`" :disable="!pending.trim()" :icon="matAdd" color="primary" dense flat round @click="add" />
    </div>
  </div>
</template>

<script lang="ts" setup>
// A short list of texts edited where it stands: the other recipients of a 公文, the items of a 附帶決議, the links of an attachment.
import { matAdd, matClose, matDragIndicator } from '@quasar/extras/material-icons';
import { VueDraggable } from 'vue-draggable-plus';
import { computed, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: string[] | undefined;
    /** What one item is called, for the labels: 連結, 決議. */
    itemLabel?: string;
    /** For items that run to several lines, where Enter starts a new line. */
    multiline?: boolean;
  }>(),
  { itemLabel: '項目', multiline: false },
);
const emit = defineEmits<{ 'update:modelValue': [items: string[]] }>();

const list = computed(() => props.modelValue ?? []);
const pending = ref('');
const pendingAt = ref<number | null>(null);
// Where in the list the entry still being typed is, if there is one. The comparison drops the claim when the list is replaced from outside.
const typing = computed(() => (pendingAt.value !== null && list.value[pendingAt.value] === pending.value.trim() ? pendingAt.value : null));

// The entries with rows of their own: all but the one being typed.
const rows = computed({
  get: () => list.value.filter((_, i) => i !== typing.value),
  set: (value) => commit(value),
});

/** Stores the rows, with what is being typed kept after them. */
function commit(next: string[]) {
  if (typing.value === null) {
    emit('update:modelValue', next);
  } else {
    pendingAt.value = next.length;
    emit('update:modelValue', [...next, pending.value.trim()]);
  }
}

function type(value: string | number | null) {
  const at = typing.value;
  pending.value = String(value ?? '');
  const text = pending.value.trim();
  const next = [...list.value];
  if (at === null) {
    if (!text) return;
    pendingAt.value = next.push(text) - 1;
  } else if (text) {
    next[at] = text;
  } else {
    next.splice(at, 1);
    pendingAt.value = null;
  }
  emit('update:modelValue', next);
}

function set(index: number, value: string) {
  commit(rows.value.map((item, i) => (i === index ? value : item)));
}

function remove(index: number) {
  commit(rows.value.filter((_, i) => i !== index));
}

function dropIfEmpty(index: number) {
  if (rows.value[index] !== undefined && !rows.value[index].trim()) remove(index);
}

/** The entry is already in the list; this only gives it its row and frees the field. */
function add() {
  pending.value = '';
  pendingAt.value = null;
}

function onEnter(event: KeyboardEvent) {
  // Enter also picks a word while Chinese is being typed; 229 is how Safari reports that one.
  if (props.multiline || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  add();
}
</script>

<style lang="scss">
.list-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;

  &__rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  &__row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  &__row--new {
    padding-left: 26px;
  }

  &__handle {
    color: var(--label-2);
    cursor: grab;
    touch-action: none;
  }
}
</style>
