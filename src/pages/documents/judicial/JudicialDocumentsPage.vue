<template>
  <q-page class="page-container">
    <JudicialNav />
    <q-no-ssr>
      <div :ref="revealSelected" aria-label="按文書類型篩選" class="type-chips" role="group">
        <div class="type-chips__row">
          <button :aria-pressed="!selected" class="type-chip" type="button" @click="selectType('')">所有公文</button>
        </div>
        <div v-for="family of FAMILIES" :key="family.label" :aria-label="family.label" class="type-chips__row" role="group">
          <span aria-hidden="true" class="type-chips__label">{{ family.label }}</span>
          <button
            v-for="type of family.types"
            :key="type.firebase"
            :aria-label="type.translation"
            :aria-pressed="selected === type.firebase"
            class="type-chip"
            type="button"
            @click="selectType(selected == type.firebase ? '' : type.firebase)"
          >
            <q-icon :name="icon(type.icon)" size="18px" />
            <span class="type-chip__full">{{ type.translation }}</span>
            <span class="type-chip__short">{{ type.translation.replace(family.omit, '') }}</span>
          </button>
        </div>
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

// The types in families, so that the chips read as a short table and not as a dozen long names run together. A chip leaves out
// (`omit`) the part of its name that its family's label already says.
const FAMILIES = [
  { label: '評議委員會', omit: '評議委員會', types: [DocumentType.JudicialCommitteeDecision, DocumentType.JudicialCommitteeExplanation] },
  { label: '訴訟書類', omit: '', types: [DocumentType.CourtIndictment, DocumentType.CourtVerdict] },
  {
    label: '審查報告',
    omit: '審查報告',
    types: [DocumentType.CourtReviewReport1, DocumentType.CourtReviewReport2, DocumentType.CourtReviewReport3],
  },
  {
    label: '法庭文書',
    omit: '法庭文書-',
    types: [
      DocumentType.CourtNotification,
      DocumentType.CourtDocuments,
      DocumentType.CourtScrolls,
      DocumentType.CourtAppeals,
      DocumentType.CourtProsecutions,
    ],
  },
];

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
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;

  // A phone has no room for the labels: one scrolling row of full names.
  @media (max-width: 599px) {
    flex-direction: row;
    flex-wrap: nowrap;
    overflow-x: auto;
    margin: 0 calc(-1 * var(--gutter)) 16px;
    padding: 2px var(--gutter);
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }
}

.type-chips__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  @media (max-width: 599px) {
    display: contents;
  }
}

.type-chips__label {
  width: 6em;
  color: var(--label-2);
  font-size: 0.85rem;

  @media (max-width: 599px) {
    display: none;
  }
}

.type-chip__full {
  @media (min-width: 600px) {
    display: none;
  }
}

.type-chip__short {
  @media (max-width: 599px) {
    display: none;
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
