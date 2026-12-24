<template>
  <div>
    <div v-if="addLabel || (list && list.length > 0)">
      <q-btn v-if="addLabel" color="positive" flat :icon="matAdd" :label="addLabel" @click="add()" />
      <q-toggle
        v-if="list && list.length > 0"
        v-model="draggable"
        label="拖曳排序"
        @update:model-value="(on) => trackChoice('manage_reorder', on ? 'attachments_on' : 'attachments_off')"
      />
    </div>
    <VueDraggable
      v-if="list && list.length > 0"
      v-model="list"
      :disabled="!draggable"
      :style="draggable ? 'cursor: move' : ''"
      class="q-gutter-md"
      @update="emit('reorder')"
    >
      <div v-for="(attachment, index) of list" :key="attachment.description + attachment.urls.toString()" class="row">
        <q-icon v-if="draggable" class="col self-center q-mr-sm" :name="matDragIndicator" style="max-width: 10px">
          <q-tooltip>拖曳以重新排序</q-tooltip>
        </q-icon>
        <AttachmentDisplay :attachment="attachment" :order="index + 1" class="col" />
        <q-btn :aria-label="`編輯附件 ${index + 1}`" :icon="matEdit" class="self-start no-print" dense flat round size="sm" @click="edit(index)" />
        <q-btn
          :aria-label="`刪除附件 ${index + 1}`"
          :icon="matDelete"
          class="self-start no-print"
          color="negative"
          dense
          flat
          round
          size="sm"
          @click="emit('remove', attachment)"
        />
      </div>
    </VueDraggable>
    <FormDialog
      :model-value="action !== null"
      :submit-label="action === 'edit' ? '儲存' : '加入附件'"
      :title="action === 'edit' ? '編輯附件' : '新增附件'"
      @cancel="close()"
      @submit="submit()"
    >
      <div class="form-group">
        <q-input v-model="draft.description" autogrow label="說明" outlined type="textarea" />
      </div>
      <div class="form-group">
        <p class="attachment-form__heading">檔案與連結</p>
        <AttachmentUploader ref="uploader" :filename-prefix="filenamePrefix" @uploaded="(urls) => draft.urls.push(...urls)" />
        <ListEditor v-model="draft.urls" item-label="連結" />
      </div>
    </FormDialog>
  </div>
</template>

<script lang="ts" setup>
// The attachment list of a manage page (a law's or a 公文's): the draggable list, and the dialog that adds one or edits one. It owns no
// persistence — the two pages write to different documents, and with different stamps and toasts — so it reports what the person did
// (`add`, `replace`, `remove`, `reorder`) and the page writes it. The dialog stays open until the page calls `close()` on success, so a
// failed write does not lose what was typed.
//
// Editing works on a copy: the list changes only once the page has stored the new value, so cancelling never leaves it half-edited.
import { matAdd, matDelete, matDragIndicator, matEdit } from '@quasar/extras/material-icons';
import { reactive, ref } from 'vue';
import { VueDraggable } from 'vue-draggable-plus';
import type { Attachment } from 'src/ts/models.ts';
import AttachmentDisplay from 'components/AttachmentDisplay.vue';
import AttachmentUploader from 'components/AttachmentUploader.vue';
import ListEditor from 'components/ListEditor.vue';
import FormDialog from 'components/FormDialog.vue';
import { trackChoice } from 'src/ts/analytics.ts';

const props = defineProps<{
  /** What the uploaded files' names begin with. */
  filenamePrefix: string;
  /** Whether dragging to reorder is on when the page opens; phones start with it off, so a scroll does not move an item. */
  defaultDraggable: boolean;
  /** Shows an add button above the list with this label; leave it out when the page has its own. */
  addLabel?: string;
}>();

/** The list; `undefined` for a law that never had attachments. Reordering by dragging assigns it, then `reorder` is emitted. */
const list = defineModel<Attachment[] | undefined>({ required: true });

const emit = defineEmits<{
  add: [attachment: Attachment];
  replace: [index: number, attachment: Attachment];
  remove: [attachment: Attachment];
  reorder: [];
}>();

const action = ref<'add' | 'edit' | null>(null);
const draft = reactive({ description: '', urls: [] as string[] });
const uploader = ref<InstanceType<typeof AttachmentUploader> | null>(null);
const draggable = ref(props.defaultDraggable);
let editingIndex = -1;

function add() {
  draft.description = '';
  draft.urls = [];
  editingIndex = -1;
  action.value = 'add';
}

function edit(index: number) {
  const attachment = list.value![index]!;
  draft.description = attachment.description;
  draft.urls = attachment.urls.slice();
  editingIndex = index;
  action.value = 'edit';
}

function close() {
  action.value = null;
}

function submit() {
  if (!uploader.value?.check()) {
    return;
  }
  // Only the two persisted fields: the dialog's own state (which item is being edited) must not end up in Firestore.
  const attachment: Attachment = { description: draft.description, urls: draft.urls.slice() };
  if (action.value === 'edit') {
    emit('replace', editingIndex, attachment);
  } else {
    emit('add', attachment);
  }
}

defineExpose({ add, close });
</script>

<style lang="scss">
.attachment-form__heading {
  margin: 0;
  font-weight: 700;
}
</style>
