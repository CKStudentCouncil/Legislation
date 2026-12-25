<template>
  <div>
    <div v-if="$props.content.type.firebase == ContentType.Clause.firebase">
      <LegislationContentClause :content="$props.content" />
    </div>
    <div v-if="$props.content.type.firebase == ContentType.SpecialClause.firebase">
      <q-expansion-item
        v-if="!printing"
        :model-value="expanded"
        class="clause-special"
        default-opened
        dense
        dense-toggle
        header-class="q-pa-none"
        @update:model-value="(v) => $emit('update:expanded', v)"
      >
        <template v-slot:header>
          <LegislationContentClause :content="$props.content" :count-lines="false" :show-content="false" />
        </template>
        <p v-if="!$props.content.deleted" class="clause-special__body" style="white-space: break-spaces">{{ $props.content.content }}</p>
      </q-expansion-item>
      <div v-else>
        <LegislationContentClause :content="$props.content" :count-lines="false" />
      </div>
    </div>
    <div v-if="$props.content.type.firebase == ContentType.Volume.firebase">
      <legislation-content-generic
        :content="content"
        class="text-h4 text-bold law-heading law-heading--volume"
        heading-tag="h2"
        style="line-height: 65px"
      />
      <div v-if="$props.content.content?.length ?? 0 > 0" class="text-h6 text-bold">{{ $props.content.content }}</div>
    </div>
    <div v-if="$props.content.type.firebase == ContentType.Chapter.firebase">
      <legislation-content-generic
        :content="content"
        class="text-h5 text-bold law-heading law-heading--chapter"
        heading-tag="h3"
        style="line-height: 65px"
      />
    </div>
    <div v-if="$props.content.type.firebase == ContentType.Section.firebase">
      <legislation-content-generic
        :content="content"
        class="text-h6 text-bold law-heading law-heading--section"
        heading-tag="h4"
        style="line-height: 45px"
      />
    </div>
    <div v-if="$props.content.type.firebase == ContentType.Subsection.firebase">
      <legislation-content-generic
        :content="content"
        class="text-h6 text-bold law-heading law-heading--subsection"
        heading-tag="h5"
        style="line-height: 30px"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { LegislationContent } from 'src/ts/models.ts';
import { ContentType } from 'src/ts/models.ts';
import type { PropType } from 'vue';
import LegislationContentClause from 'components/legislation/LegislationContentClause.vue';
import LegislationContentGeneric from 'components/legislation/LegislationContentGeneric.vue';

const props = defineProps({
  content: {
    type: Object as PropType<LegislationContent>,
    required: true,
  },
  printing: {
    type: Boolean,
    default: false,
  },
  expanded: {
    type: Boolean,
    default: true,
  },
});
defineEmits({
  'update:expanded': (value: boolean) => true,
});
</script>

<style lang="scss">
/* The divisions of a law in the reading view. Screen only: paper keeps the sizes of the classes above. */
@media screen {
  .law--reading .law-heading {
    line-height: 1.5 !important;
    letter-spacing: 0.02em;
    padding: 20px 0 6px;
  }

  .law--reading .law-heading--volume {
    font-size: 1.6rem;
    padding-top: 36px;
    text-align: center;
  }

  .law--reading .law-heading--chapter {
    font-size: 1.35rem;
    padding-top: 28px;
    border-bottom: 1px solid var(--separator);
    margin-bottom: 8px !important;
  }

  .law--reading .law-heading--section,
  .law--reading .law-heading--subsection {
    font-size: 1.15rem;
    padding-top: 16px;
  }
}
</style>
