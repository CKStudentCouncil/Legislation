<template>
  <div v-if="!doc">載入中...(或查無此公文)</div>
  <div v-else class="doc-body">
    <div class="text-h4 q-mt-none flex-center text-center">
      <div>臺北市立建國中學班聯會</div>
      <div v-if="subheading">{{ subheading }}</div>
    </div>
    <div class="text-right doc-number">{{ doc.getFullId() }}</div>
    <DocumentSeparator />
    <SafeHtml :content="doc.content" />
    <DocumentSeparator />
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type * as models from 'src/ts/models.ts';
import { DocumentType } from 'src/ts/models.ts';
import SafeHtml from 'components/SafeHtml.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';

// The documents of the judicial side: a court's (a type starting with 'Court', but not the review reports, which DocumentRenderer sends to
// DocumentCourtReviewReport before this) and the judicial committee's (a type starting with 'JudicialCommittee'). They share a layout and differ in the
// line under the council's name: a decision says what it is, and a court document or an explanation says who issued it.
const props = defineProps<{
  doc: models.Document;
}>();

const subheading = computed(() => {
  const type = props.doc?.type.firebase ?? '';
  if (type === DocumentType.JudicialCommitteeDecision.firebase) return '評議委員會 決議文';
  if (type === DocumentType.JudicialCommitteeExplanation.firebase || type.startsWith('Court')) return props.doc.fromSpecific.translation;
  return '';
});
</script>
