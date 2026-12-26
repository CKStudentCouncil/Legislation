<template>
  <div class="doc-changes">
    <section v-for="group of groups" :key="group.section">
      <h3>{{ group.title }}</h3>
      <dl class="surface rows">
        <template v-for="change of group.changes" :key="change.key">
          <template v-if="change.kind === 'attachments'">
            <div v-for="(item, i) of change.items" :key="`${item.state}-${item.position}-${i}`" class="doc-change">
              <dt>{{ item.state === 'removed' ? '原' : '' }}附件{{ translateNumberToChinese(item.position) }}</dt>
              <dd>
                <p class="doc-change__state">
                  <span :class="['tag', ATTACHMENT_STATES[item.state].class]">{{ ATTACHMENT_STATES[item.state].label }}</span>
                  <span v-if="item.from !== undefined" class="field-note">原為附件{{ translateNumberToChinese(item.from) }}</span>
                </p>
                <p class="doc-change__text">
                  <del v-if="item.state === 'removed'" class="diff-del">{{ item.before!.description || '沒有說明' }}</del>
                  <ins v-else-if="item.state === 'added'" class="diff-ins">{{ item.after!.description || '沒有說明' }}</ins>
                  <DiffText v-else :after="item.after!.description" :before="item.before!.description" />
                </p>
                <ul v-if="item.urls.length" aria-label="檔案與連結" class="doc-change__urls">
                  <li v-for="(url, j) of item.urls" :key="j">
                    <component :is="TAGS[url.state]" :class="{ 'diff-ins': url.state === 'added', 'diff-del': url.state === 'removed' }">
                      <span v-if="url.state !== 'kept'" class="sr-only">{{ url.state === 'added' ? '新增' : '移除' }}</span>
                      <a v-if="linkTo(url.text)" :href="linkTo(url.text)" rel="noopener" target="_blank">{{ url.text }}</a>
                      <template v-else>{{ url.text }}</template>
                    </component>
                  </li>
                </ul>
              </dd>
            </div>
            <div v-if="change.unchanged" class="doc-change doc-change--wide">
              <dd class="field-note">另有 {{ change.unchanged }} 個附件沒有變動。</dd>
            </div>
          </template>

          <div v-else :class="['doc-change', { 'doc-change--wide': change.kind === 'body' }]">
            <dt>{{ change.label }}</dt>
            <dd v-if="change.kind === 'text'" class="doc-change__text">
              <DiffText :after="change.after" :before="change.before" />
            </dd>
            <dd v-else-if="change.kind === 'value'" class="doc-change__text">
              <del v-if="change.before" class="diff-del"><span class="sr-only">原為</span>{{ change.before }}</del>
              <span v-else class="text-label-2">未填</span>
              <q-icon :name="matArrowForward" aria-hidden="true" class="doc-change__arrow" />
              <ins v-if="change.after" class="diff-ins"><span class="sr-only">改為</span>{{ change.after }}</ins>
              <span v-else class="text-label-2">清除</span>
            </dd>
            <dd v-else-if="change.kind === 'list'">
              <ul class="doc-change__chips">
                <li v-for="(entry, i) of change.entries" :key="i">
                  <component :is="TAGS[entry.state]" :class="['tag', CHIPS[entry.state]]">
                    <span v-if="entry.state !== 'kept'" class="sr-only">{{ entry.state === 'added' ? '新增' : '移除' }}</span>
                    {{ entry.text }}
                  </component>
                </li>
              </ul>
              <p v-if="change.reordered" class="field-note">順序有調整。</p>
            </dd>
            <dd v-else-if="change.kind === 'body'">
              <DiffBody v-if="change.before !== change.after" :after="change.after" :before="change.before" prose />
              <p v-else class="field-note">文字相同，只有格式、圖片或連結不同。</p>
              <button :aria-expanded="rendered" class="fold-button doc-change__toggle" type="button" @click="toggleRendered">
                {{ rendered ? '收起排版後的樣子' : '比較排版後的樣子' }}
              </button>
              <div v-if="rendered" class="doc-change__rendered">
                <figure v-for="side of [change.beforeHtml, change.afterHtml]" :key="side === change.beforeHtml ? 'before' : 'after'">
                  <figcaption>{{ side === change.beforeHtml ? beforeName : afterName }}</figcaption>
                  <SafeHtml :content="side" class="doc-body" />
                </figure>
              </div>
            </dd>
          </div>
        </template>
      </dl>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { matArrowForward } from '@quasar/extras/material-icons';
import DiffBody from 'components/legislation/compare/DiffBody.vue';
import DiffText from 'components/legislation/compare/DiffText.vue';
import SafeHtml from 'components/SafeHtml.vue';
import { CHANGE_SECTIONS } from 'src/ts/document-history.ts';
import type { AttachmentChange, FieldChange, ListEntry } from 'src/ts/document-history.ts';
import { translateNumberToChinese } from 'src/ts/text-utils.ts';
import { isUrl } from 'src/ts/checks.ts';
import { safeUrl } from 'src/ts/safe-url.ts';
import { trackChoice } from 'src/ts/analytics.ts';

// Everything that differs between two versions of a 公文, under the headings a document is read by. Removals are struck through and additions
// underlined, as in a comparison of laws, so neither is told by colour alone.
const props = withDefaults(defineProps<{ changes: FieldChange[]; beforeName?: string; afterName?: string }>(), {
  beforeName: '原本',
  afterName: '改後',
});

const groups = computed(() =>
  CHANGE_SECTIONS.map((s) => ({ ...s, changes: props.changes.filter((c) => c.section === s.section) })).filter((s) => s.changes.length),
);

const TAGS: Record<ListEntry['state'], string> = { kept: 'span', added: 'ins', removed: 'del' };
const CHIPS: Record<ListEntry['state'], string> = { kept: '', added: 'tag--ins', removed: 'tag--del' };
const ATTACHMENT_STATES: Record<AttachmentChange['state'], { label: string; class: string }> = {
  added: { label: '新增', class: 'tag--ins' },
  removed: { label: '移除', class: 'tag--del' },
  changed: { label: '修改', class: 'tag--accent' },
  moved: { label: '移動', class: '' },
};

// A link is only one if it looks like one and cannot run anything.
const linkTo = (url: string) => (isUrl(url) === true ? safeUrl(url) : undefined);

const rendered = ref(false);
watch(
  () => props.changes,
  () => (rendered.value = false),
);
function toggleRendered() {
  rendered.value = !rendered.value;
  if (rendered.value) trackChoice('manage_history_view', 'rendered');
}
</script>

<style lang="scss">
.doc-changes {
  display: flex;
  flex-direction: column;
  gap: 18px;

  h3 {
    margin: 0 0 6px 4px;
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.5;
    letter-spacing: 0;
  }

  dl {
    margin: 0;
  }
}

// The field on the left and what became of it beside it, as a 公文 sets out 受文者 and 主旨.
.doc-change {
  display: grid;
  grid-template-columns: 7.5em minmax(0, 1fr);
  gap: 4px 14px;
  padding: 12px 16px;

  dt {
    color: var(--label-2);
    overflow-wrap: anywhere;
  }

  dd {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
  }

  &--wide {
    grid-template-columns: minmax(0, 1fr);
  }

  @media screen and (max-width: 599px) {
    grid-template-columns: minmax(0, 1fr);
  }

  &__state {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  &__text {
    white-space: break-spaces;
  }

  &__arrow {
    margin: 0 6px;
    color: var(--label-2);
    vertical-align: -0.15em;
  }

  &__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;

    .tag {
      white-space: normal;
      overflow-wrap: anywhere;
    }

    ins {
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    // A struck line through two or three Chinese characters falls on their own horizontal strokes, so it is drawn across the whole chip.
    del {
      position: relative;
      text-decoration: none;

      &::after {
        content: '';
        position: absolute;
        top: 50%;
        right: 3px;
        left: 3px;
        border-top: 1.5px solid currentColor;
      }
    }
  }

  &__urls {
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
    font-size: 0.875rem;

    a {
      color: inherit;
    }
  }

  &__toggle {
    margin-top: 8px;
  }

  &__rendered {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 12px;
    margin-top: 8px;

    figure {
      min-width: 0;
      margin: 0;
      padding: 10px 12px;
      border: 1px solid var(--separator);
      border-radius: 10px;
    }

    figcaption {
      color: var(--label-2);
      font-size: 0.85rem;
    }
  }
}
</style>
