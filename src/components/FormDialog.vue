<template>
  <q-dialog
    :maximized="$q.screen.lt.sm"
    :model-value="modelValue"
    :persistent="persistent"
    @update:model-value="(open: boolean) => emit('update:modelValue', open)"
  >
    <q-card :class="['form-dialog', size === 'lg' ? 'dialog-lg' : 'dialog-md']">
      <header class="form-dialog__head">
        <h2>{{ title }}</h2>
        <p v-if="description">{{ description }}</p>
      </header>
      <div class="form-dialog__body">
        <slot />
      </div>
      <footer class="form-dialog__foot">
        <q-btn flat label="取消" no-caps @click="cancel" />
        <!-- the click is passed on for the keys held with it (立法沿革 skips its check with Ctrl+Shift) -->
        <q-btn :disable="submitDisable" :label="submitLabel" color="primary" no-caps unelevated @click="(event: Event) => submit(event)" />
      </footer>
    </q-card>
  </q-dialog>
</template>

<script lang="ts" setup>
// The one shape of a dialog that asks for something: a title, the fields, and 取消 beside the button that does what the title says. It only
// reports what was pressed; the page decides when the dialog closes, so that a write that fails does not lose what was typed.
withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    description?: string;
    size?: 'md' | 'lg';
    /** What the button does, in the words the action has everywhere else. */
    submitLabel?: string;
    submitDisable?: boolean;
    /** Whether a click outside leaves the dialog open; on unless the form is trivial. */
    persistent?: boolean;
  }>(),
  { description: '', size: 'md', submitLabel: '儲存', submitDisable: false, persistent: true },
);
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; submit: [event: MouseEvent]; cancel: [] }>();

function submit(event: Event) {
  emit('submit', event as MouseEvent);
}

function cancel() {
  emit('cancel');
  emit('update:modelValue', false);
}
</script>
