<template>
  <component :is="headingTag">
    {{ $props.content.title }} {{ $props.content.subtitle }}
    <q-no-ssr>
      <q-btn
        :aria-label="`複製${$props.content.title}的連結`"
        :icon="matLink"
        class="no-print heading-link"
        dense
        flat
        round
        size="sm"
        @click="copyLink($props.content.index)"
      />
    </q-no-ssr>
  </component>
</template>

<script lang="ts" setup>
import { matLink } from '@quasar/extras/material-icons';
import { copyLink } from 'src/ts/utils.ts';
import type { PropType } from 'vue';
import type { LegislationContent } from 'src/ts/models.ts';

defineProps({
  content: {
    type: Object as PropType<LegislationContent>,
    required: true,
  },
  // Semantic heading element for the document outline (Volume→h2 … Subsection→h5).
  // Styling comes from the text-h* class passed by the parent, so this is visually identical.
  headingTag: {
    type: String,
    default: 'div',
  },
});
</script>

<style scoped>
h1,
h2,
h3,
h4,
h5,
h6 {
  margin: 0;
}

@media screen and (hover: hover) {
  .heading-link {
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  :is(h1, h2, h3, h4, h5, h6, div):hover > .heading-link,
  :is(h1, h2, h3, h4, h5, h6, div):hover > div > .heading-link,
  .heading-link:focus-visible {
    opacity: 1;
  }
}
</style>
