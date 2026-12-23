<template>
  <div v-if="!doc">載入中...(或查無此公文)</div>
  <div v-else class="doc-body">
    <div class="text-h4 q-mt-none flex-center text-center">臺北市立建國中學班聯會</div>
    <div class="text-h4 q-mt-none flex-center text-center">{{ doc.subject }} 會議記錄</div>
    <div class="text-right doc-number">{{ doc.getFullId() }}</div>
    <div class="text-h6">
      <div>會議主席：{{ doc.fromSpecific.signatureTitle ?? doc.fromSpecific.translation }} {{ doc.fromName }}</div>
      <div>會議記錄：{{ doc.secretarySpecific?.signatureTitle ?? doc.secretarySpecific?.translation }} {{ doc.secretaryName }}</div>
      <div v-if="doc.meetingTime">會議時間：{{ formatDateTime(doc.meetingTime) }}</div>
      <div>地點：{{ doc.location }}</div>
    </div>
    <DocumentSeparator />
    <SafeHtml :content="doc.content" />
    <DocumentSeparator />
  </div>
</template>

<script lang="ts" setup>
import type * as models from 'src/ts/models.ts';
import { formatDateTime } from 'src/ts/text-utils.ts';
import SafeHtml from 'components/SafeHtml.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';

defineProps<{
  doc: models.Document;
}>();
</script>
