<template>
  <q-editor
    :dense="$q.screen.lt.md"
    :fonts="{
      arial: 'Arial',
      arial_black: 'Arial Black',
      comic_sans: 'Comic Sans MS',
      courier_new: 'Courier New',
      impact: 'Impact',
      lucida_grande: 'Lucida Grande',
      times_new_roman: 'Times New Roman',
      verdana: 'Verdana',
    }"
    :model-value="parentValue"
    max-height="55dvh"
    min-height="14rem"
    :toolbar="[
      ['bold', 'italic', 'underline', 'strike'],
      ['unordered', 'ordered', 'outdent', 'indent'],
      [
        {
          label: $q.lang.editor.align,
          icon: $q.iconSet.editor.align,
          fixedLabel: true,
          options: ['left', 'center', 'right', 'justify'],
        },
        {
          label: $q.lang.editor.formatting,
          icon: $q.iconSet.editor.formatting,
          list: 'no-icons',
          options: ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'code'],
        },
        {
          label: $q.lang.editor.fontSize,
          icon: $q.iconSet.editor.fontSize,
          fixedLabel: true,
          fixedIcon: true,
          list: 'no-icons',
          options: ['size-1', 'size-2', 'size-3', 'size-4', 'size-5', 'size-6', 'size-7'],
        },
        {
          label: $q.lang.editor.defaultFont,
          icon: $q.iconSet.editor.font,
          fixedIcon: true,
          list: 'no-icons',
          options: ['default_font', 'arial', 'arial_black', 'comic_sans', 'courier_new', 'impact', 'lucida_grande', 'times_new_roman', 'verdana'],
        },
      ],
      ['link', 'hr', 'quote', 'subscript', 'superscript', 'removeFormat'],
      ['undo', 'redo'],
      ['viewsource', 'fullscreen'],
    ]"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>

<script lang="ts" setup>
import { computed } from 'vue';

const emit = defineEmits(['update:modelValue']);
const props = defineProps(['modelValue']);
const parentValue = computed({
  get() {
    return props.modelValue;
  },
  set(val) {
    emit('update:modelValue', val);
  },
});
</script>

<style scoped lang="scss">
// The editor shows text as readers will get it (sanitize.ts drops every colour): otherwise text just pasted off a dark screen is invisible
// here, or black text reads fine here and not in the other theme. !important because what it overrides is inline on the pasted elements.
:deep(.q-editor__content *) {
  color: inherit !important;
  -webkit-text-fill-color: currentcolor !important;
  background: transparent !important;
  opacity: 1 !important;
}

:deep(.q-editor__content a) {
  color: var(--accent) !important;
}
</style>
