<template>
  <FormDialog
    :model-value="action != null"
    :submit-disable="!parentValue.name?.trim() || !parentValue.createdAt"
    :submit-label="action == 'edit' ? '儲存' : '建立法令'"
    :title="action == 'edit' ? '編輯法令資訊' : '新建法令'"
    @cancel="$emit('canceled')"
    @submit="$emit('submit')"
  >
    <div class="form-group">
      <q-input v-model="parentValue.name" label="法令名稱" outlined />
      <div class="field-row">
        <q-select
          v-model="parentValue.category"
          :option-label="(o) => o.translation"
          :options="Object.values(LegislationCategory.VALUES)"
          label="法令類別"
          outlined
        />
        <q-input v-model="parentValue.createdAt" label="立法日期" outlined stack-label type="date" />
      </div>
      <q-input v-model="parentValue.preface" autogrow label="序言（選填）" outlined />
      <LegalStatusFields ref="status" v-model:frozen-by="parentValue.frozenBy" v-model:resolution-urls="parentValue.resolutionUrls" />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
import type { ResolutionUrl } from 'src/ts/models.ts';
import { LegislationCategory } from 'src/ts/models.ts';
import { computed, ref } from 'vue';
import FormDialog from 'components/FormDialog.vue';
import LegalStatusFields from 'components/legislation/LegalStatusFields.vue';

const props = defineProps<{
  action: 'edit' | 'add' | null;
  modelValue: {
    name: string;
    category: LegislationCategory;
    createdAt: string;
    preface?: string;
    frozenBy?: string;
    resolutionUrls?: ResolutionUrl[];
  };
}>();
const emits = defineEmits({
  submit: null,
  canceled: null,
  'update:modelValue': null,
});

const parentValue = computed({
  get() {
    return props.modelValue;
  },
  set(val) {
    emits('update:modelValue', val);
  },
});

const status = ref<InstanceType<typeof LegalStatusFields> | null>(null);
defineExpose({ validate: () => status.value?.validate() ?? true });
</script>
