<template>
  <div v-if="!doc">載入中...(或查無此公文)</div>
  <div v-else class="doc-body">
    <div class="text-h4 q-mt-none flex-center text-center">臺北市立建國中學班聯會</div>
    <!-- 作為／法規範／裁判憲章審查審查報告: the three types differ only in this heading, which is the type's own label. -->
    <div class="text-h4 q-mt-none flex-center text-center">{{ doc.type.translation }}</div>
    <div class="text-h6">發文日期：{{ doc.published ? formatDate(doc.publishedAt) : '尚未發布' }}</div>
    <div class="text-h6">發文字號：{{ doc.getFullId() }}</div>
    <DocumentSeparator />
    <SafeHtml :content="doc.content" />
    <DocumentSeparator />
  </div>
</template>

<script lang="ts" setup>
import type * as models from 'src/ts/models.ts';
import { formatDate } from 'src/ts/text-utils.ts';
import SafeHtml from 'components/SafeHtml.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';

defineProps<{
  doc: models.Document;
}>();
</script>
