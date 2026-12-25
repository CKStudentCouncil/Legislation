<script lang="ts" setup>
import { matDelete, matEdit } from '@quasar/extras/material-icons';
import { formatDate, translateNumberToChinese } from 'src/ts/text-utils.ts';

defineProps({
  addendum: {
    type: Object,
    required: true,
  },
  editable: {
    type: Boolean,
    default: false,
  },
});
defineEmits({
  remove: (addendum: any) => true,
  edit: (addendum: any) => true,
});
</script>

<template>
  <div class="row">
    <div class="col">
      <p class="text-h6 text-bold q-mt-lg">
        {{ formatDate(addendum.createdAt) }} 通過附帶決議{{ translateNumberToChinese(addendum.content.length) }}項：
      </p>
      <p v-for="[index, content] of addendum.content.entries()" :key="content">
        <span class="q-mr-sm text-secondary text-italic">{{ index + 1 }}</span>
        {{ content }}
      </p>
    </div>
    <div v-if="editable" class="self-center">
      <q-btn :icon="matEdit" aria-label="編輯附帶決議" flat round size="sm" @click="$emit('edit', addendum)" />
      <q-btn :icon="matDelete" aria-label="刪除附帶決議" color="negative" flat round size="sm" @click="$emit('remove', addendum)" />
    </div>
  </div>
</template>
