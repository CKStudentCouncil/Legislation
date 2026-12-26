<template>
  <div class="version-preview">
    <dl aria-label="當時的狀態" class="surface rows version-preview__settings">
      <div v-for="row of settings" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}</dd>
      </div>
    </dl>
    <article class="surface version-preview__sheet">
      <DocumentRenderer :doc="doc" />
      <DocumentSeparator v-if="doc.attachments.length > 0" />
      <!-- Links, not embedded files: a version is read for what it listed, and every embed is a whole viewer of its own. -->
      <AttachmentDisplay v-for="(attachment, index) of doc.attachments" :key="index" :attachment="attachment" :order="index + 1" no-embed />
    </article>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AttachmentDisplay from 'components/AttachmentDisplay.vue';
import DocumentSeparator from 'components/DocumentSeparator.vue';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import { documentSettings } from 'src/ts/document-history.ts';
import type { StoredDocument } from 'src/ts/document-history.ts';
import { hydrateDocument } from 'src/ts/model-converters.ts';

// A version of a 公文 as it read then, with what the sheet itself does not say: its status, secrecy and collaborators.
const props = defineProps<{ snapshot: StoredDocument }>();

// A snapshot has been through JSON on its way here, so a date is a Timestamp-like object, an ISO string or a number: any of them is read.
const readDate = (t: any): Date | null => (t && typeof t.toMillis === 'function' ? new Date(t.toMillis()) : t ? new Date(t) : null);

// The same conversion the model converter makes of a document it reads. It mutates what it is given, hence the copy.
const doc = computed(() => {
  const hydrated = hydrateDocument({ ...props.snapshot }, readDate);
  hydrated.attachments = (props.snapshot.attachments as typeof hydrated.attachments | undefined) ?? [];
  return hydrated;
});
const settings = computed(() => documentSettings(props.snapshot));
</script>

<style lang="scss">
.version-preview {
  display: flex;
  flex-direction: column;
  gap: 12px;

  &__settings {
    margin: 0;

    > div {
      display: grid;
      grid-template-columns: 6.5em minmax(0, 1fr);
      gap: 14px;
      padding: 8px 16px;
    }

    dt {
      color: var(--label-2);
    }

    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
  }

  &__sheet {
    padding: 20px clamp(14px, 3vw, 32px);
  }
}
</style>
