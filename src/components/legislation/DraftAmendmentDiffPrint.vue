<template>
  <div class="print-container">
    <div class="print-title text-bold q-mb-md">
      <div class="title-line">{{ titleLines.line1 }}</div>
      <div class="title-line">{{ titleLines.line2 }}</div>
    </div>
    <div v-if="amendmentType === 'partial'">
      <table class="print-table full-width">
        <thead>
          <tr>
            <th style="width: 35%">修正條文</th>
            <th style="width: 35%">現行條文</th>
            <th style="width: 30%">說明</th>
          </tr>
        </thead>
        <tbody>
          <!-- Iterate over partial changes -->
          <tr v-for="change in comparisonRows" :key="change.id">
            <td class="text-left" data-label="修正條文" style="vertical-align: top">
              <!-- After (修正條文): what the amendment adds is underlined; what it removes is not shown here -->
              <div v-if="change.status === 'deleted'" class="text-bold" style="white-space: break-spaces">（刪除）</div>
              <template v-else>
                <div class="text-bold"><InlineDiffRenderer :old-string="change.oldHeading" :new-string="change.newHeading" side="new" /></div>
                <InlineDiffRenderer v-if="change.newText" :old-string="change.oldText" :new-string="change.newText" side="new" render-lines />
              </template>
            </td>
            <td class="text-left" data-label="現行條文" style="vertical-align: top">
              <!-- Before (現行條文): what the amendment removes is struck through; what it adds is not shown here -->
              <div v-if="change.status === 'added'" class="text-bold" style="white-space: break-spaces">（新增）</div>
              <template v-else>
                <div class="text-bold"><InlineDiffRenderer :old-string="change.oldHeading" :new-string="change.newHeading" side="old" /></div>
                <InlineDiffRenderer v-if="change.oldText" :old-string="change.oldText" :new-string="change.newText" side="old" render-lines />
              </template>
            </td>
            <td class="text-left" data-label="說明" style="vertical-align: top; white-space: break-spaces">{{ change.comment }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3" class="page-footer-border"></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div v-else-if="amendmentType === 'full'">
      <h3 class="text-h5">全文修正</h3>
      <table class="print-table full-width">
        <thead>
          <tr>
            <th>修正後全文</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="text-left" data-label="修正後全文" style="vertical-align: top">
              <div v-for="content in fullContent" :key="content.index" class="q-mb-md">
                <div v-if="content.type.firebase === ContentType.Clause.firebase || content.type.firebase === ContentType.SpecialClause.firebase">
                  <div class="text-bold">
                    {{ content.title }}<template v-if="content.subtitle"> 【{{ content.subtitle }}】</template>
                  </div>
                  <div>
                    <InlineDiffRenderer :old-string="content.content || ''" :new-string="content.content || ''" render-lines />
                  </div>
                </div>
                <div v-else>
                  <div class="text-bold">{{ content.title }} {{ content.subtitle }}</div>
                  <div v-if="content.content" style="white-space: break-spaces">{{ content.content }}</div>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td class="page-footer-border"></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div v-if="markerChanges.length > 0" class="q-mt-lg">
      <h3 class="text-h6">其他異動</h3>
      <p>以下條文的刪除標示、凍結或失效依據、相關決議文與現行條文不同，上表未逐項列出，公布後將一併生效。</p>
      <table class="print-table full-width">
        <thead>
          <tr>
            <th style="width: 30%">條文</th>
            <th style="width: 35%">現行</th>
            <th style="width: 35%">修正後</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in markerChanges" :key="row.key">
            <td class="text-left" data-label="條文" style="vertical-align: top; white-space: break-spaces">{{ row.title }}</td>
            <td class="text-left" data-label="現行" style="vertical-align: top; white-space: break-spaces">{{ row.before || '（無）' }}</td>
            <td class="text-left" data-label="修正後" style="vertical-align: top; white-space: break-spaces">{{ row.after || '（無）' }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3" class="page-footer-border"></td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Legislation, LegislationContent, ResolutionUrl } from 'src/ts/models';
import { ContentType } from 'src/ts/models';
import type { DraftContent } from 'src/stores/draft-amendment';
import InlineDiffRenderer from 'components/legislation/InlineDiffRenderer.vue';

const props = defineProps<{
  legislation: Legislation | undefined;
  amendmentType: 'partial' | 'full' | null;
  partialContent: DraftContent[];
  fullContent: LegislationContent[];
}>();

const titleLines = computed(() => {
  if (!props.legislation?.name) return { line1: '', line2: '修正草案' };
  const name = props.legislation.name;
  const splitIndex = name.indexOf('學');

  if (splitIndex !== -1) {
    return {
      line1: name.substring(0, splitIndex + 1),
      line2: name.substring(splitIndex + 1) + '修正草案',
    };
  }

  return {
    line1: name,
    line2: '修正草案',
  };
});

const printablePartialChanges = computed(() => {
  return props.partialContent.filter((c) => c.status !== 'unchanged');
});

function clauseHeading(clause: LegislationContent | undefined): string {
  if (!clause) return '';
  const isClause = clause.type.firebase === ContentType.Clause.firebase || clause.type.firebase === ContentType.SpecialClause.firebase;
  if (!clause.subtitle) return clause.title;
  return isClause ? `${clause.title} 【${clause.subtitle}】` : `${clause.title} ${clause.subtitle}`;
}

// The two sides of each row. A clause that is added or deleted whole has nothing on the other side, so all of it is marked.
const comparisonRows = computed(() =>
  printablePartialChanges.value.map((change) => {
    const before = change.status === 'added' ? undefined : change.originalContent;
    const after = change.status === 'deleted' ? undefined : change.current;
    return {
      id: change.id,
      status: change.status,
      comment: change.comment,
      oldHeading: clauseHeading(before),
      newHeading: clauseHeading(after),
      oldText: before?.content || '',
      newText: after?.content || '',
    };
  }),
);

// The tables above show only title, subtitle and content, but a clause is published with its deleted flag, freeze link (frozenBy) and resolution
// links as well. These rows make the ones that differ from the live law visible; everything is rendered as plain text and nothing is linked.
interface MarkerSource {
  title?: string;
  content?: string;
  type?: unknown;
  deleted?: boolean;
  frozenBy?: string;
  resolutionUrls?: ResolutionUrl[];
}

interface MarkerChange {
  key: string;
  title: string;
  before: string;
  after: string;
}

// `type` is a ContentType for some callers and the plain key (raw Firestore data) for others.
function typeKey(type: unknown): string {
  return typeof type === 'string' ? type : ((type as { firebase?: string } | null | undefined)?.firebase ?? '');
}

function markerText(clause: MarkerSource | undefined, withDeleted = true): string {
  const lines: string[] = [];
  if (withDeleted && clause?.deleted === true) lines.push('狀態：已刪除');
  if (typeof clause?.frozenBy === 'string' && clause.frozenBy) lines.push(`凍結依據：${clause.frozenBy}`);
  const urls = clause?.resolutionUrls;
  if (Array.isArray(urls) && urls.length > 0) lines.push('相關決議：', ...urls.map((r) => `${r.title}: ${r.url}`));
  return lines.join('\n');
}

// Pairs each submitted clause with the live clause it most likely replaces: by identical (type, content), then by (type, title), then whatever is
// left by position. The pairing only decides what to show, never what is stored or published. Returns the live position paired with each submitted clause.
function pairWithLive(submitted: MarkerSource[], live: MarkerSource[]): (number | undefined)[] {
  const pairs: (number | undefined)[] = submitted.map(() => undefined);
  const taken = new Set<number>();
  const pairUp = (matches: (c: MarkerSource, l: MarkerSource, i: number, j: number) => boolean) => {
    submitted.forEach((c, i) => {
      if (pairs[i] !== undefined) return;
      const found = live.findIndex((l, j) => !taken.has(j) && matches(c, l, i, j));
      if (found === -1) return;
      pairs[i] = found;
      taken.add(found);
    });
  };
  pairUp((c, l) => typeKey(c.type) === typeKey(l.type) && !!c.content && c.content === l.content);
  pairUp((c, l) => typeKey(c.type) === typeKey(l.type) && c.title === l.title);
  pairUp((_c, _l, i, j) => i === j);
  return pairs;
}

const markerChanges = computed<MarkerChange[]>(() => {
  const legislation = props.legislation;
  if (!legislation) return [];
  const rows: MarkerChange[] = [];

  if (props.amendmentType === 'partial') {
    // Only the deleted flag of a partial change is applied; its status already says so when the whole clause is deleted.
    for (const change of printablePartialChanges.value) {
      if (change.status === 'deleted') continue;
      const before = markerText({ deleted: change.originalContent?.deleted });
      const after = markerText({ deleted: change.current.deleted });
      if (before !== after) rows.push({ key: change.id, title: change.current.title, before, after });
    }
  } else if (props.amendmentType === 'full') {
    const live: MarkerSource[] = legislation.content ?? [];
    const pairs = pairWithLive(props.fullContent, live);
    props.fullContent.forEach((content, i) => {
      const paired = pairs[i];
      const before = markerText(paired === undefined ? undefined : live[paired]);
      const after = markerText(content);
      if (before !== after) rows.push({ key: `full-${i}`, title: content.title, before, after });
    });
    live.forEach((clause, j) => {
      const before = markerText(clause, false);
      if (before === '' || pairs.includes(j)) return;
      rows.push({ key: `live-${j}`, title: `${clause.title}（現行條文，修正後已無對應條文）`, before, after: '' });
    });
  }

  return rows;
});
</script>

<style lang="scss" scoped>
.print-table {
  border-collapse: collapse;
  width: 100%;
}
.print-table th,
.print-table td {
  border: 0.3px solid rgba(0, 0, 0, 0.28);
  padding: 4px 8px;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.page-footer-border {
  padding: 0 !important;
  border: none !important;
  border-top: 0.3px solid rgba(0, 0, 0, 0.28) !important;
  height: 0 !important;
}

.print-table th {
  text-align: center;
  font-weight: bold;
  font-size: 14pt;
}
.print-table td {
  font-size: 12pt;
}
.print-title {
  font-size: 18pt;
}
.title-line {
  text-align: justify;
  text-align-last: justify;
  width: 100%;
}

// Everything above is the printed form. On screen the same table is read like the drafter's review step.
@media screen {
  // The printed heading is spread to the page's width, which on screen only pulls its characters apart.
  .print-title {
    font-size: 1.15rem;
    line-height: 1.6;
  }

  .title-line {
    text-align: center;
    text-align-last: center;
  }

  .print-container .print-table {
    table-layout: fixed;
    border: 1px solid var(--separator);
    border-radius: 16px;
    border-collapse: separate;
    border-spacing: 0;
    background: var(--surface);
    line-height: 1.75;

    th,
    td {
      border: 0;
      padding: 12px 18px;
      font-size: 1rem;
    }

    th {
      color: var(--label-2);
      font-size: 0.875rem;
      text-align: left;
    }

    th + th,
    td + td {
      border-left: 1px solid var(--separator);
    }

    td {
      border-top: 1px solid var(--separator);
    }

    // closes the table at the foot of every printed page
    tfoot {
      display: none;
    }
  }
}

@media screen and (max-width: 767px) {
  .print-container .print-table {
    display: block;
    border: 0;
    background: none;

    thead {
      display: none;
    }

    tbody,
    tr,
    td {
      display: block;
    }

    tr {
      margin-bottom: 10px;
      border: 1px solid var(--separator);
      border-radius: 14px;
      background: var(--surface);
    }

    td {
      border-top: 0;
    }

    td + td {
      border-left: 0;
      border-top: 1px solid var(--separator);
    }

    td::before {
      content: attr(data-label);
      display: block;
      color: var(--label-2);
      font-size: 0.8rem;
      font-weight: 700;
    }
  }
}
</style>

<style>
/* Unscoped global styles to match Quasar body--dark which resides outside component scope */
.body--dark .print-table th,
.body--dark .print-table td {
  border: 0.3px solid rgba(255, 255, 255, 0.28);
}
.body--dark .page-footer-border {
  border-top: 0.3px solid rgba(255, 255, 255, 0.28) !important;
}

@media print {
  .print-container {
    width: 100%;
    margin: 0;
    padding: 0;
  }
  .print-table th,
  .print-table td {
    border: 0.3px solid #000 !important;
  }
  .page-footer-border {
    border-top: 0.3px solid #000 !important;
  }
  .body--dark .print-table th,
  .body--dark .print-table td {
    border: 0.3px solid #000 !important;
  }
  .body--dark .page-footer-border {
    border-top: 0.3px solid #000 !important;
  }
}
</style>
