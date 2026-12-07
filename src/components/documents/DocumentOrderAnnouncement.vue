<template>
  <div v-if="!doc">載入中...(或查無此公文)</div>
  <div v-else>
    <div class="text-h4 q-mt-none flex-center text-center" style="font-size: 32px">臺北市立建國中學班聯會</div>
    <div class="text-h4 q-mt-none flex-center text-center" style="font-size: 32px">{{ doc.fromSpecific.translation }} {{ titleSuffix }}</div>
    <div class="text-h6">發文日期：{{ doc.published ? doc.publishedAt!.toLocaleDateString() : '尚未發布' }}</div>
    <div class="text-h6">發文字號：{{ doc.getFullId() }}</div>
    <DocumentSeparator />
    <SafeHtml :content="doc.content" />
    <DocumentSeparator />
    <div class="text-h2">
      <span class="text-h6 on-left">{{ doc.fromSpecific.signatureTitle ?? doc.fromSpecific.translation }}</span>
      {{ doc.fromName }}
    </div>
    <div v-if="doc.published" class="text-h4 text-center q-mt-lg">
      中華民國 {{ doc.publishedAt!.getFullYear() - 1911 }} 年 {{ doc.publishedAt!.getMonth() + 1 }} 月 {{ doc.publishedAt!.getDate() }} 日
    </div>
  </div>
</template>

<script lang="ts" setup>
import type * as models from 'src/ts/models.ts';
import SafeHtml from 'components/SafeHtml.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';

// 令 (an order) and 公告 (an announcement) are laid out identically; only the word after the issuing body differs.
defineProps<{
  doc: models.Document;
  titleSuffix: '令' | '公告';
}>();
</script>
