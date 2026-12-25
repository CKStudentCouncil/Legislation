<template>
  <div class="draft-fields">
    <button :aria-expanded="showTitles" class="fold-button" type="button" @click="toggleTitles">
      <q-icon :name="showTitles ? matExpandLess : matExpandMore" size="18px" />
      類型、條次與條名
    </button>
    <div v-if="showTitles" class="draft-fields__titles">
      <q-select
        v-model="content.type"
        :option-label="typeLabel"
        :options="TYPES"
        class="draft-fields__type"
        dense
        label="類型"
        outlined
        @update:model-value="retitle"
      />
      <q-input v-model="content.title" class="draft-fields__title" dense label="條次" outlined />
      <q-input v-model="content.subtitle" :disable="content.deleted" class="draft-fields__subtitle" dense label="條名（不用加【】）" outlined />
    </div>
    <q-input
      v-if="content.type.firebase !== ContentType.Chapter.firebase"
      v-model="content.content"
      :autofocus="autofocus"
      :disable="content.deleted"
      :label="label"
      autogrow
      class="draft-fields__content"
      outlined
      type="textarea"
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { matExpandLess, matExpandMore } from '@quasar/extras/material-icons';
import { ContentType } from 'src/ts/models.ts';
import type { LegislationContent } from 'src/ts/models.ts';
import { tidyContent } from 'src/ts/draft-changes.ts';
import { trackChoice } from 'src/ts/analytics.ts';

// What can be written about one item of a law: its type, number, name and text.
const props = withDefaults(
  defineProps<{
    /** The law's own version, so that only what was changed is tidied. */
    original?: LegislationContent | undefined;
    /** Start with the number and name open: a new item needs them. */
    titles?: boolean;
    label?: string;
    autofocus?: boolean;
    /** The number to give the item when its type changes. */
    suggest: (type: ContentType) => string;
  }>(),
  { original: undefined, titles: false, label: '條文內容', autofocus: false },
);
const content = defineModel<LegislationContent>('content', { required: true });

const TYPES = Object.values(ContentType.VALUES);
const typeLabel = (type: ContentType) => type.translation + (type.firebase === ContentType.SpecialClause.firebase ? '（訴訟典）' : '');
const showTitles = ref(props.titles || content.value.type.firebase === ContentType.Chapter.firebase);

function toggleTitles() {
  showTitles.value = !showTitles.value;
  trackChoice('draft_panel', showTitles.value ? 'titles_open' : 'titles_closed');
}

function retitle(type: ContentType) {
  trackChoice('draft_clause', `type_${type.firebase}`);
  content.value.title = props.suggest(type);
}

// Half-width punctuation is widened when the reader is done with the item, not while they type.
onBeforeUnmount(() => tidyContent(content.value, props.original));
</script>

<style lang="scss">
.draft-fields {
  display: flex;
  flex-direction: column;
  gap: 10px;

  &__titles {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  &__type {
    flex: 1 1 130px;
  }

  &__title {
    flex: 1 1 130px;
  }

  &__subtitle {
    flex: 3 1 220px;
  }

  &__content textarea {
    line-height: 1.7;
  }
}
</style>
