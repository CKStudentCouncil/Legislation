<template>
  <q-page class="page-container">
    <JudicialNav />
    <q-no-ssr>
      <div :ref="revealSelected" aria-label="按文書類型篩選" class="type-chips" role="group">
        <button :aria-pressed="!selected" class="type-chip" type="button" @click="selectType('')">所有公文</button>
        <button
          v-for="category of Object.values(DocumentType.VALUES).filter((c) => c.icon)"
          :key="category.firebase"
          :aria-pressed="selected === category.firebase"
          class="type-chip"
          type="button"
          @click="selectType(selected == category.firebase ? '' : category.firebase)"
        >
          <q-icon :name="icon(category.icon)" size="18px" />
          {{ category.translation }}
        </button>
      </div>
    </q-no-ssr>
    <DocumentsPage :filter-type="selected" :filters="false" :meta="false" embedded />
  </q-page>
</template>

<script lang="ts" setup>
import { icon } from 'src/ts/icons.ts';
import { DocumentType } from 'src/ts/models.ts';
import { ref } from 'vue';
import DocumentsPage from 'pages/documents/DocumentsPage.vue';
import JudicialNav from 'components/documents/JudicialNav.vue';
import { getMeta } from 'src/ts/text-utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { useMeta } from 'quasar';

const selected = ref(DocumentType.JudicialCommitteeExplanation.firebase);

function selectType(type: string) {
  selected.value = type;
  trackChoice('judicial_type', type || 'all');
}

// On a phone the chips are one scrolling row, and the one chosen to begin with is off its edge. Bring it in once, when the row appears.
let revealed = false;
function revealSelected(row: unknown) {
  if (revealed || !(row instanceof HTMLElement)) return;
  revealed = true;
  requestAnimationFrame(() => {
    const chip = row.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chip) row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  });
}
useMeta({ title: '評委文書', meta: getMeta('評委文書') });
</script>

<style scoped lang="scss">
.type-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;

  @media (max-width: 599px) {
    flex-wrap: nowrap;
    overflow-x: auto;
    margin: 0 -14px 16px;
    padding: 2px 14px;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }
}

.type-chip {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid var(--separator);
  border-radius: 999px;
  background: var(--surface);
  color: var(--label);
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
  transition:
    background-color 0.2s var(--ease-out),
    color 0.2s ease,
    transform 0.15s var(--ease-out);

  &:active {
    transform: scale(0.96);
  }

  &[aria-pressed='true'] {
    background: var(--accent-tint);
    border-color: var(--accent);
    color: var(--accent);
    font-weight: 600;
  }

  @media (pointer: coarse) {
    min-height: 44px;
  }
}
</style>
