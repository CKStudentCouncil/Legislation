<template>
  <q-dialog v-model="open" @before-show="reset">
    <q-card class="new-draft">
      <q-form @submit="create">
        <q-card-section class="new-draft__body">
          <h2 class="new-draft__title">新增草案</h2>
          <q-input v-model="name" :rules="[(v: string) => !!v?.trim() || '請輸入草案名稱']" autofocus dense label="草案名稱" lazy-rules outlined />

          <fieldset>
            <legend>修正方式</legend>
            <label v-for="option of TYPES" :key="option.value" :class="{ 'new-draft__chosen': type === option.value }" class="new-draft__option">
              <q-radio v-model="type" :val="option.value" />
              <span
                ><b>{{ option.label }}</b
                ><small>{{ option.description }}</small></span
              >
            </label>
          </fieldset>

          <fieldset v-if="type === 'partial'">
            <legend>怎麼編輯</legend>
            <label v-for="option of EDITORS" :key="option.value" :class="{ 'new-draft__chosen': editor === option.value }" class="new-draft__option">
              <q-radio v-model="editor" :val="option.value" />
              <span
                ><b>{{ option.label }}</b
                ><small>{{ option.description }}</small></span
              >
            </label>
            <p class="new-draft__hint">之後可以隨時切換，草案內容相同。</p>
          </fieldset>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup color="primary" flat label="取消" no-caps />
          <q-btn color="primary" label="建立草案" no-caps type="submit" unelevated />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { AmendmentType } from 'stores/draft-amendment.ts';
import type { DraftEditor } from 'components/legislation/draft/editor-choice.ts';

// The start of a draft: its name, what kind of amendment, and which of the two ways to edit it.
const emit = defineEmits<{ create: [draft: { name: string; type: AmendmentType; editor: DraftEditor }] }>();
const open = defineModel<boolean>({ required: true });

const TYPES: { value: AmendmentType; label: string; description: string }[] = [
  { value: 'partial', label: '部分修正', description: '修改、新增、刪除特定條文，並附上修正理由。' },
  { value: 'full', label: '全文修正', description: '重寫整部法規的結構與內容。' },
];
const EDITORS: { value: DraftEditor; label: string; description: string }[] = [
  { value: 'inplace', label: '就地修正', description: '在整部法的版面上直接改，適合熟悉這部法的人。' },
  { value: 'guided', label: '分步引導', description: '先選條文，再一條一條改並寫理由，適合第一次起草。' },
];

const name = ref('');
const type = ref<AmendmentType>('partial');
const editor = ref<DraftEditor>('inplace');

function reset() {
  name.value = `${new Date().toLocaleDateString('sv-SE')} 修正草案`;
  type.value = 'partial';
  editor.value = 'inplace';
}

function create() {
  open.value = false;
  emit('create', { name: name.value.trim(), type: type.value, editor: type.value === 'partial' ? editor.value : 'inplace' });
}
</script>

<style lang="scss">
.new-draft {
  width: 480px;
  max-width: 100%;

  &__body {
    display: flex;
    flex-direction: column;
    gap: 14px;

    fieldset {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      border: 0;
    }

    legend {
      margin-bottom: 6px;
      font-weight: 700;
    }
  }

  &__title {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.5;
  }

  &__option {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px 8px 4px;
    border: 1px solid var(--separator);
    border-radius: 12px;
    cursor: pointer;

    b,
    small {
      display: block;
    }

    small {
      color: var(--label-2);
      font-size: 0.85rem;
    }
  }

  &__chosen {
    border-color: var(--accent);
    background: var(--accent-tint);
  }

  &__hint {
    margin: 0;
    color: var(--label-2);
    font-size: 0.8rem;
  }
}
</style>
