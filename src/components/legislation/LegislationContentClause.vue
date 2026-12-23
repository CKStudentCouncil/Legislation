<template>
  <div v-if="$props.content.deleted" class="clause clause--deleted text-bold text-strike">
    {{ $props.content.title }}<span style="font-weight: normal"> (刪除)</span>
  </div>
  <div v-else :class="['clause', { 'clause--frozen': $props.content.frozenBy }]">
    <div v-if="$props.content.frozenBy" class="clause__notice">
      <q-icon class="q-mr-xs" :name="matWarning" size="18px" />
      本條文部分或全文已遭凍結或失效，詳見
      <a :href="safeUrl($props.content.frozenBy)" class="no-print" rel="noopener" target="_blank">相關決議或公文</a>
    </div>
    <div class="clause__head">
      <span class="clause__number text-bold">{{ $props.content.title }}</span>
      <span v-if="$props.content.subtitle.length > 0" class="clause__subtitle text-bold"> 【{{ $props.content.subtitle }}】</span>
      <span class="clause__tools no-print">
        <q-no-ssr>
          <q-btn
            :aria-label="`複製${$props.content.title}的連結`"
            :icon="matLink"
            class="clause__link"
            dense
            flat
            round
            size="sm"
            @click.stop="copyClauseLink"
          >
            <q-tooltip>複製連結</q-tooltip>
          </q-btn>
        </q-no-ssr>
        <q-no-ssr>
          <q-btn v-if="$props.content.resolutionUrls?.length" :icon="matGavel" color="primary" dense flat label="決議文" size="sm" @click.stop>
            <q-menu>
              <q-list style="min-width: 150px">
                <q-item
                  v-for="(resolution, i) in $props.content.resolutionUrls"
                  :key="i"
                  clickable
                  v-close-popup
                  @click="openResolutionUrl(resolution.url)"
                >
                  <q-item-section>{{ resolution.title }}</q-item-section>
                  <q-item-section side>
                    <q-icon :name="matOpenInNew" size="14px" />
                  </q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </q-no-ssr>
      </span>
      <!-- SSR-crawlable mirror of the resolution links (the dropdown above is client-only). -->
      <span v-if="$props.content.resolutionUrls?.length" class="sr-only">
        <a v-for="(resolution, i) in $props.content.resolutionUrls" :key="i" :href="safeUrl(resolution.url)" rel="noopener">{{ resolution.title }}</a>
      </span>
    </div>
    <div v-if="showContent" class="clause__body">
      <template v-if="countLines">
        <div v-for="[index, line] of lines.entries()" :key="index" class="clause__line row no-wrap">
          <span :style="isItem(line) || cleanLines.length <= 1 ? 'visibility: hidden' : ''" class="clause__no q-mr-sm text-italic">
            {{ cleanLines.indexOf(line) + 1 }}
          </span>
          <p :class="['q-mb-sm col', itemClass(line)]">{{ line }}</p>
        </div>
      </template>
      <p v-else-if="$props.content.type.firebase == ContentType.SpecialClause.firebase" style="white-space: break-spaces">
        {{ $props.content.content }}
      </p>
      <div v-else>
        {{ $props.content.content }}
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { matGavel, matLink, matOpenInNew, matWarning } from '@quasar/extras/material-icons';
import type { PropType } from 'vue';
import { computed } from 'vue';
import type { LegislationContent } from 'src/ts/models.ts';
import { ContentType } from 'src/ts/models.ts';
import { copyLink } from 'src/ts/utils.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { safeUrl } from 'src/ts/safe-url.ts';

const props = defineProps({
  content: {
    type: Object as PropType<LegislationContent>,
    required: true,
  },
  showContent: {
    type: Boolean,
    default: true,
  },
  countLines: {
    type: Boolean,
    default: true,
  },
});

// A numbered item (款, 目) rather than a paragraph (項) of its own.
const ITEM = /^[(]?（?[一二三四五六七八九十]*([）)、])/;
const isItem = (line: string) => ITEM.test(line);

// Items hang from their number, so that a wrapped line starts under the text and not under the numeral.
function itemClass(line: string) {
  if (/^[(（][一二三四五六七八九十]+[）)]/.test(line)) return 'clause__item clause__item--sub';
  return /^[一二三四五六七八九十]+、/.test(line) ? 'clause__item' : '';
}

const lines = computed(() => props.content.content!.split('\n'));
const cleanLines = computed(() => props.content.content!.split('\n').filter((line) => !isItem(line)));

function copyClauseLink() {
  trackChoice('law_action', 'copy_clause_link');
  copyLink(props.content.index);
}

function openResolutionUrl(url: string) {
  if (safeUrl(url) === undefined) return;
  trackChoice('law_action', 'open_resolution');
  window.open(url, '_blank');
}
</script>

<style scoped lang="scss">
.clause {
  position: relative;
  padding: 8px 0;

  &--frozen {
    margin: 4px -10px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--warn-tint);
  }

  &__notice {
    margin-bottom: 4px;
    color: var(--warn);
    font-size: 0.9em;
  }

  &__tools {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: 4px;
    vertical-align: middle;
  }

  &__no {
    min-width: 1.2em;
    color: var(--label-2);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  &__line p {
    min-width: 0;
  }

  &__item {
    padding-left: 2em;
    text-indent: -2em;

    &--sub {
      margin-left: 2em;
      padding-left: 3em;
      text-indent: -3em;
    }
  }
}

// With a pointer, the link button shows when the clause is pointed at or tabbed into; forty-odd of them at rest is noise.
@media screen and (hover: hover) {
  .clause__link {
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .clause:hover .clause__link,
  .clause__link:focus-visible {
    opacity: 1;
  }
}

@media screen and (pointer: coarse) {
  .clause__link {
    color: var(--label-2);
  }
}

// On paper articles follow one another as closely as they always have; the air around them is for reading on screen.
@media print {
  .clause,
  .clause--frozen {
    margin: 0;
    padding: 0;
    background: none;
  }
}
</style>

<style lang="scss">
/* The reading view hangs the article numbers in a margin of their own, as a printed statute book does. */
@media screen and (min-width: 600px) {
  .law--reading .clause:not(.clause--deleted) {
    display: grid;
    grid-template-columns: var(--clause-number-width, 5em) minmax(0, 1fr);
    column-gap: 4px;

    > .clause__notice {
      grid-column: 1 / -1;
    }

    > .clause__head {
      display: contents;
    }

    .clause__number {
      grid-column: 1;
      white-space: nowrap;
    }

    .clause__subtitle {
      grid-column: 2;
      padding-right: 72px;
    }

    .clause__tools {
      position: absolute;
      top: 6px;
      right: 0;
    }

    > .clause__body {
      grid-column: 2;
    }
  }

  // The header of a special clause is the clause itself; let it take the row, so the toggle sits at the far end.
  .law--reading .clause-special .q-item > .clause {
    flex: 1;
  }

  // A special clause's text is outside the clause box, under the toggle.
  .law--reading .clause-special__body {
    padding-left: calc(var(--clause-number-width, 5em) + 4px);
  }
}
</style>
