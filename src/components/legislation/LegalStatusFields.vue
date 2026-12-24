<template>
  <q-checkbox
    v-if="freezable"
    :model-value="!!frozenBy"
    label="凍結或失效"
    @update:model-value="(on: boolean) => emit('update:frozenBy', on ? ' ' : undefined)"
  />
  <q-input
    v-if="frozenBy"
    ref="frozenByInput"
    :model-value="frozenBy"
    :rules="[isUrl]"
    label="凍結或失效之依據公文連結"
    outlined
    type="url"
    @update:model-value="(value: string | number | null) => emit('update:frozenBy', String(value ?? ''))"
  />
  <q-checkbox
    :model-value="!!resolutionUrls"
    label="相關決議文"
    @update:model-value="(on: boolean) => emit('update:resolutionUrls', on ? [] : undefined)"
  />
  <template v-if="resolutionUrls">
    <ul v-if="resolutionUrls.length" class="surface rows legal-status__list">
      <li v-for="(resolution, index) in resolutionUrls" :key="index">
        <span>
          <b>{{ resolution.title }}</b>
          <small>{{ resolution.url }}</small>
        </span>
        <q-btn :aria-label="`編輯決議文「${resolution.title}」`" :icon="matEdit" dense flat round @click="edit(index)" />
        <q-btn :aria-label="`移除決議文「${resolution.title}」`" :icon="matClose" dense flat round @click="remove(index)" />
      </li>
    </ul>
    <q-btn :icon="matAdd" class="self-start" color="primary" flat label="新增決議文" no-caps @click="add" />
  </template>
</template>

<script lang="ts" setup>
// Whether a law, or one of its articles, is frozen or void and by which 公文, and the resolutions that bear on it.
import { matAdd, matClose, matEdit } from '@quasar/extras/material-icons';
import { ref } from 'vue';
import type { ResolutionUrl } from 'src/ts/models.ts';
import { promptResolution, replacingResolution, withoutResolution, withResolution } from 'src/ts/resolution-prompts.ts';
import { isUrl } from 'src/ts/checks.ts';

const props = withDefaults(
  defineProps<{
    frozenBy: string | undefined;
    resolutionUrls: ResolutionUrl[] | undefined;
    /** A chapter or section cannot be frozen. */
    freezable?: boolean;
  }>(),
  { freezable: true },
);
const emit = defineEmits<{ 'update:frozenBy': [url: string | undefined]; 'update:resolutionUrls': [urls: ResolutionUrl[] | undefined] }>();

const frozenByInput = ref<{ validate: () => boolean | Promise<boolean> } | null>(null);

function add() {
  promptResolution('新增決議文', { title: '', url: '' }, (resolution) => {
    emit('update:resolutionUrls', withResolution(props.resolutionUrls, resolution));
  });
}

function edit(index: number) {
  promptResolution('編輯決議文', props.resolutionUrls![index]!, (resolution) => {
    emit('update:resolutionUrls', replacingResolution(props.resolutionUrls!, index, resolution));
  });
}

function remove(index: number) {
  emit('update:resolutionUrls', withoutResolution(props.resolutionUrls!, index));
}

defineExpose({ validate: () => frozenByInput.value?.validate() ?? true });
</script>

<style lang="scss">
.legal-status__list {
  li {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 8px 8px 8px 14px;
  }

  span {
    flex: 1;
    min-width: 0;
  }

  b,
  small {
    display: block;
    overflow-wrap: anywhere;
  }

  b {
    font-weight: 600;
  }

  small {
    color: var(--label-2);
  }
}
</style>
