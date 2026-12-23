<template>
  <div class="compare-table-view">
    <section class="surface compare-summary no-print">
      <div class="compare-summary__head">
        <div>
          <p v-if="brief" class="compare-summary__brief">{{ brief }}</p>
          <p class="compare-summary__count">{{ countLabel }}</p>
        </div>
        <q-btn-toggle
          :model-value="scope"
          :options="SCOPES"
          aria-label="顯示範圍"
          class="segmented"
          no-caps
          unelevated
          @update:model-value="chooseScope"
        />
      </div>
      <nav v-if="changed.length > 1" aria-label="跳到修正條文" class="compare-jumps">
        <button v-for="entry of changed" :key="entry.key" class="compare-jump" type="button" @click="jump(entry)">
          {{ titleOf(entry) }}
        </button>
      </nav>
    </section>

    <div ref="host" class="split-host">
      <SplitHandle
        v-if="!$q.screen.xs && shown.length"
        :container="host"
        :split="split"
        :style="{ left: `${split.share * 100}%` }"
        class="no-print"
      />
      <table class="compare-table">
        <colgroup>
          <col :style="{ width: `${split.share * 100}%` }" />
          <col />
        </colgroup>
        <caption class="sr-only">
          條文對照表
        </caption>
        <thead>
          <tr>
            <th scope="col">
              修正後 <span class="compare-table__version">{{ toLabel }}</span>
            </th>
            <th scope="col">
              修正前 <span class="compare-table__version">{{ fromLabel }}</span>
            </th>
          </tr>
        </thead>
        <tbody v-if="!shown.length">
          <tr>
            <td class="compare-table__none" colspan="2">兩個版本的條文相同。</td>
          </tr>
        </tbody>
        <tbody v-for="entry of shown" :id="anchorOf(entry)" :key="entry.key" class="compare-entry">
          <tr v-if="entry.status === 'unchanged'">
            <td class="compare-entry__same" colspan="2">
              <p :class="['compare-entry__heading', { 'compare-entry__heading--division': !isClause(entry.after!) }]">
                {{ headingOf(entry.after!) }}
              </p>
              <p v-if="entry.after!.deleted" class="text-label-2">（刪除）</p>
              <DiffBody v-else :after="textOf(entry.after)" :before="textOf(entry.after)" :fold="false" plain side="new" />
            </td>
          </tr>
          <template v-else>
            <tr class="compare-entry__head">
              <th colspan="2" scope="rowgroup">
                <span class="compare-entry__heading">
                  <DiffText
                    :after="entry.after && headingOf(entry.after)"
                    :before="entry.before ? headingOf(entry.before) : entry.after && headingOf(entry.after)"
                  />
                </span>
                <span :class="['tag', STATUS_TONE[entry.status], 'no-print']">{{ STATUS_LABEL[entry.status] }}</span>
              </th>
            </tr>
            <tr v-if="entry.status === 'noted'">
              <td class="compare-entry__note" colspan="2">條文未改。{{ noteOf(entry) }}</td>
            </tr>
            <tr v-else class="compare-entry__cols">
              <td>
                <span aria-hidden="true" class="compare-entry__side no-print">修正後</span>
                <p v-if="entry.status === 'removed'" class="compare-entry__gone">（刪除）</p>
                <DiffBody v-else :after="textOf(entry.after)" :before="textOf(entry.before)" :fold="!printing" side="new" />
              </td>
              <td :class="{ 'compare-entry__before--closed': !isOpen(entry) }" class="compare-entry__before">
                <button v-if="!isOpen(entry)" class="fold-button compare-entry__reveal no-print" type="button" @click="reveal(entry)">
                  看修正前條文
                </button>
                <div class="compare-entry__before-body">
                  <span aria-hidden="true" class="compare-entry__side no-print">修正前</span>
                  <p v-if="entry.status === 'added'" class="compare-entry__gone">（新增）</p>
                  <DiffBody v-else :after="textOf(entry.after)" :before="textOf(entry.before)" :fold="!printing" side="old" />
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { trackChoice } from 'src/ts/analytics.ts';
import { diffSegments, headingOf, isClause, noteOf, textOf } from 'src/ts/legislation-compare.ts';
import type { ComparedEntry } from 'src/ts/legislation-compare.ts';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DiffText from 'components/legislation/compare/DiffText.vue';
import { scrollToElement, STATUS_LABEL, STATUS_TONE } from 'components/legislation/compare/shared.ts';
import { useSplit } from 'components/legislation/compare/split.ts';
import SplitHandle from 'components/legislation/compare/SplitHandle.vue';

// 對照表: the council's own format, 修正後 beside 修正前.
const props = defineProps<{
  entries: ComparedEntry[];
  fromLabel: string;
  toLabel: string;
  /** What the newer version's amendment was, as the law's history puts it. */
  brief: string;
  scope: 'changed' | 'all';
  printing: boolean;
}>();
const emit = defineEmits<{ 'update:scope': [scope: 'changed' | 'all'] }>();

const split = useSplit('table');
const host = ref<HTMLElement | null>(null);

const SCOPES = [
  { label: '只看修正條文', value: 'changed' },
  { label: '全文', value: 'all' },
];

const changed = computed(() => props.entries.filter((e) => e.status !== 'unchanged'));
const shown = computed(() => (props.scope === 'all' ? props.entries : changed.value));
const countLabel = computed(() => {
  const counts = (['modified', 'added', 'removed', 'noted'] as const)
    .map((status) => [status, changed.value.filter((e) => e.status === status).length] as const)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${STATUS_LABEL[status]} ${count} 項`);
  return counts.length ? counts.join('、') : '沒有變動';
});

function chooseScope(scope: 'changed' | 'all') {
  trackChoice('compare_scope', scope);
  emit('update:scope', scope);
}

const titleOf = (entry: ComparedEntry) => (entry.after ?? entry.before)!.title;
const anchorOf = (entry: ComparedEntry) => `compare-${entry.key}`;

function jump(entry: ComparedEntry) {
  trackChoice('compare_jump', 'list');
  scrollToElement(anchorOf(entry));
}

// On a phone the two sides stack, and the old text waits behind a button: except where the amendment only takes words away, which
// the new text alone would not show at all.
const revealed = reactive(new Set<string>());
const onlyRemoves = (entry: ComparedEntry) => !diffSegments(textOf(entry.before), textOf(entry.after)).some((s) => s.kind === 'added');
const isOpen = (entry: ComparedEntry) => revealed.has(entry.key) || entry.status === 'removed' || (entry.status === 'modified' && onlyRemoves(entry));

function reveal(entry: ComparedEntry) {
  trackChoice('compare_expand', 'before');
  revealed.add(entry.key);
}
</script>

<style lang="scss">
.compare-summary {
  padding: 14px 20px;
  margin-bottom: 16px;

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  &__brief {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
  }

  &__count {
    margin: 0;
    color: var(--label-2);
    font-size: 0.875rem;
  }
}

.compare-jumps {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.compare-jump {
  min-height: 30px;
  padding: 0 12px;
  border: 1px solid var(--separator);
  border-radius: 999px;
  background: var(--surface);
  color: var(--label);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;

  @media (pointer: coarse) {
    min-height: 40px;
  }
}

.compare-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: 16px;
  box-shadow: var(--shadow-sheet);
  text-align: left;
  line-height: 1.75;

  th,
  td {
    padding: 8px 22px;
    text-align: left;
    vertical-align: top;
  }

  .compare-table__version {
    margin-left: 0.5em;
    font-weight: 400;
  }

  thead th {
    padding-top: 14px;
    padding-bottom: 12px;
    color: var(--label-2);
    font-size: 0.875rem;
  }

  thead th + th,
  .compare-entry__cols td + td {
    border-left: 1px solid var(--separator);
  }

  tbody tr:first-child > * {
    border-top: 1px solid var(--separator);
  }

  .compare-entry {
    scroll-margin-top: 72px;
  }

  p {
    margin: 0;
  }

  .compare-entry__head th {
    padding-top: 14px;
    padding-bottom: 2px;
  }

  .compare-entry__heading {
    margin-right: 10px;
    font-weight: 700;

    &--division {
      font-size: 1.1rem;
      text-align: center;
    }
  }

  .compare-entry__cols td {
    padding-bottom: 18px;
  }

  .compare-entry__same,
  .compare-entry__note,
  .compare-table__none {
    padding-top: 14px;
    padding-bottom: 14px;
  }

  .compare-entry__gone {
    color: var(--label-2);
    font-weight: 600;
  }

  // Which side is which is said by the column headings, until the two stack.
  .compare-entry__side {
    display: none;
    color: var(--label-2);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .compare-entry__reveal {
    display: none;
  }
}

@media screen and (max-width: 599px) {
  .compare-table {
    display: block;
    background: none;
    border: 0;
    box-shadow: none;

    caption,
    thead {
      display: none;
    }

    tbody,
    tr,
    th,
    td {
      display: block;
    }

    th,
    td {
      padding: 6px 16px;
    }

    tbody {
      margin-bottom: 10px;
      background: var(--surface);
      border: 1px solid var(--separator);
      border-radius: 14px;
      padding: 6px 0;
    }

    tbody tr:first-child > * {
      border-top: 0;
    }

    .compare-entry__cols td + td {
      border-left: 0;
      border-top: 1px solid var(--separator);
    }

    .compare-entry__side {
      display: block;
    }

    .compare-entry__before--closed {
      .compare-entry__before-body {
        display: none;
      }

      .compare-entry__reveal {
        display: inline-flex;
      }
    }
  }
}

@media print {
  .compare-table {
    border: 0;
    border-radius: 0;
    box-shadow: none;
    border-collapse: collapse;
    font-size: 12pt;
    line-height: 1.5;

    th,
    td {
      border: 0.3px solid #000;
      padding: 4px 8px;
    }

    thead th {
      color: #000;
      text-align: center;
    }

    .compare-entry__head th {
      border-bottom: 0;
    }

    .compare-entry {
      break-inside: avoid;
    }

    // the printed table keeps the council's two equal columns, wherever the line was dragged
    col {
      width: 50% !important;
    }
  }
}
</style>
