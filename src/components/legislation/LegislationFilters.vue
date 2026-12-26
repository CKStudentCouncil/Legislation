<template>
  <div class="law-filter">
    <q-btn-toggle
      :model-value="filter.level"
      :options="LEVELS"
      aria-label="按位階篩選"
      class="segmented law-filter__levels"
      no-caps
      role="group"
      unelevated
      @update:model-value="selectLevel"
    />

    <!-- 憲章 belongs to no department, so its row of them folds away. -->
    <div :class="['expander', { 'expander--open': departments.length }]">
      <div>
        <div aria-label="按部門篩選" class="department-chips" role="group">
          <button :aria-pressed="filter.department === ''" class="department-chip" type="button" @click="selectDepartment('')">所有部門</button>
          <button
            v-for="department of Object.values(LegislationDepartment.VALUES)"
            :key="department.firebase"
            :aria-pressed="filter.department === department.firebase"
            :class="['department-chip', { 'department-chip--none': isEmpty(department.firebase) }]"
            :disabled="!departments.includes(department)"
            type="button"
            @click="selectDepartment(department.firebase)"
          >
            {{ department.translation }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { LegislationDepartment, LegislationType } from 'src/ts/models.ts';
import { lawCategoriesFor, lawDepartmentsAt, withLawLevel, type LawFilter } from 'src/ts/legislation-filters.ts';
import { trackChoice } from 'src/ts/analytics.ts';

// The two-tier filter. Drawn from the enums, so it can be rendered on the server before the search widgets exist. A page the server
// searched for is not searched again until the reader does something, so `counts` is empty at first; once a search has answered,
// departments with nothing in them are dimmed. No numbers are shown: they would appear only after the first interaction.
const props = defineProps<{
  filter: LawFilter;
  counts?: { value: string; count: number }[];
}>();
const emit = defineEmits<{ change: [filter: LawFilter] }>();

const LEVELS = [{ label: '全部', value: '' }, ...Object.values(LegislationType.VALUES).map((t) => ({ label: t.translation, value: t.firebase }))];

const departments = computed(() => lawDepartmentsAt(props.filter.level));

function selectLevel(level: string) {
  if (level === props.filter.level) return;
  trackChoice('law_level', level || 'all');
  emit('change', withLawLevel(props.filter, level));
}

// Choosing the chosen department again clears it.
function selectDepartment(department: string) {
  const next = props.filter.department === department ? '' : department;
  if (next === props.filter.department) return;
  trackChoice('law_department', next || 'all');
  emit('change', { ...props.filter, department: next });
}

function isEmpty(department: string) {
  if (!props.counts?.length) return false;
  const categories = lawCategoriesFor({ level: props.filter.level, department });
  return !props.counts.some((item) => item.count > 0 && categories.includes(item.value));
}
</script>

<style scoped lang="scss">
.law-filter__levels {
  // As wide as the search box above it on a phone, its parts equal.
  @media (max-width: 599px) {
    display: flex;

    :deep(> .q-btn) {
      flex: 1;
    }
  }

  @media (min-width: 600px) {
    :deep(> .q-btn) {
      min-width: 76px;
    }
  }

  @media (pointer: coarse) {
    :deep(> .q-btn) {
      min-height: 44px;
    }
  }
}

.department-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 0 2px;

  // On a phone all six are in view, in columns of one width, rather than a row with its end off screen.
  @media (max-width: 599px) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.department-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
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
    border-color 0.2s ease,
    color 0.2s ease,
    opacity 0.2s ease,
    transform 0.15s var(--ease-out);

  &:active:not(:disabled) {
    transform: scale(0.96);
  }

  &[aria-pressed='true'] {
    background: var(--accent-tint);
    border-color: var(--accent);
    color: var(--accent);
    font-weight: 600;
  }

  &--none:not([aria-pressed='true']) {
    color: var(--label-2);
  }

  // Not there at this level at all.
  &:disabled {
    opacity: 0.4;
    cursor: default;
  }

  @media (max-width: 599px) {
    padding: 0 4px;
  }

  // Six characters in a third of the narrowest phones.
  @media (max-width: 359px) {
    font-size: 0.8rem;
  }

  @media (pointer: coarse) {
    min-height: 44px;
  }
}
</style>
