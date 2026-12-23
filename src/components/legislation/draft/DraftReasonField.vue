<template>
  <div class="draft-reason">
    <q-input ref="input" v-model="reason" :aria-label="label" :label="label" :placeholder="placeholder" autogrow dense outlined type="textarea" />
    <div aria-label="常見理由" class="draft-reason__prompts" role="group">
      <button v-for="prompt of PROMPTS" :key="prompt" class="draft-reason__prompt" type="button" @click="add(prompt)">{{ prompt }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { QInput } from 'quasar';
import { trackChoice } from 'src/ts/analytics.ts';

// Why a clause changes, as it will stand in the 說明 column, with the usual reasons to start from.
withDefaults(defineProps<{ label?: string; placeholder?: string }>(), {
  label: '修正說明（會寫進說明欄）',
  placeholder: '現行條文在什麼情況下行不通？',
});
const reason = defineModel<string>({ required: true });

const PROMPTS = ['配合其他法規', '執行上有困難', '文字更正'] as const;
const input = ref<QInput | null>(null);

function add(prompt: (typeof PROMPTS)[number]) {
  trackChoice('draft_reason_prompt', prompt);
  reason.value = reason.value?.trim() ? `${reason.value.trim()}；${prompt}` : prompt;
  input.value?.focus();
}
</script>

<style lang="scss">
.draft-reason {
  display: flex;
  flex-direction: column;
  gap: 6px;

  &__prompts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__prompt {
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid var(--separator);
    border-radius: 999px;
    background: var(--surface);
    color: var(--label-2);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;

    @media (pointer: coarse) {
      min-height: 40px;
    }
  }
}
</style>
