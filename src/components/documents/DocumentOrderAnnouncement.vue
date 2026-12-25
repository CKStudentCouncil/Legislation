<template>
  <div v-if="!doc">載入中...(或查無此公文)</div>
  <div v-else class="doc-body">
    <div class="text-h4 q-mt-none flex-center text-center">臺北市立建國中學班聯會</div>
    <div class="text-h4 q-mt-none flex-center text-center">{{ doc.fromSpecific.translation }} {{ titleSuffix }}</div>
    <div class="text-h6">發文日期：{{ doc.published ? formatDate(doc.publishedAt) : '尚未發布' }}</div>
    <div class="text-h6">發文字號：{{ doc.getFullId() }}</div>
    <DocumentSeparator />
    <SafeHtml :content="doc.content" />
    <DocumentSeparator />
    <div class="text-h2">
      <span class="text-h6 on-left">{{ doc.fromSpecific.signatureTitle ?? doc.fromSpecific.translation }}</span>
      {{ doc.fromName }}
    </div>
    <div v-if="doc.published" class="text-h4 text-center q-mt-lg doc-signed-on">
      中華民國 {{ rocDate!.year }} 年 {{ rocDate!.month }} 月 {{ rocDate!.day }} 日
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type * as models from 'src/ts/models.ts';
import { formatDate, toRocDate } from 'src/ts/text-utils.ts';
import SafeHtml from 'components/SafeHtml.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';

// 令 (an order) and 公告 (an announcement) are laid out identically; only the word after the issuing body differs.
const props = defineProps<{
  doc: models.Document;
  titleSuffix: '令' | '公告';
}>();

// The signing date, as it falls in Taiwan wherever the page is drawn.
const rocDate = computed(() => (props.doc?.publishedAt ? toRocDate(props.doc.publishedAt) : null));
</script>
