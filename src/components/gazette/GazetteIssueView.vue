<template>
  <div class="issue">
    <nav :aria-labelledby="`${prefix}-contents`" class="contents">
      <h2 :id="`${prefix}-contents`" class="contents__title">本期要目</h2>
      <ol class="contents__list">
        <li v-for="section of sections" :key="section.key">
          <a :href="`#${prefix}-${section.key}`" class="contents__row" @click.prevent="jump(section.key)">
            <span class="contents__name">{{ section.ordinal }}{{ section.title }}</span>
            <span aria-hidden="true" class="contents__leader"></span>
            <span class="contents__count">{{ section.laws.length + section.documents.length }} 件</span>
          </a>
        </li>
      </ol>
    </nav>

    <section
      v-for="section of sections"
      :id="`${prefix}-${section.key}`"
      :key="section.key"
      :aria-labelledby="`${prefix}-${section.key}-title`"
      class="part"
      tabindex="-1"
    >
      <!-- The heading and the first entry are one block that a printer may not split, so that no heading is left at the foot of a page. -->
      <div v-for="(run, n) of section.runs" :key="n" :class="{ part__opening: n === 0 }">
        <h2 v-if="n === 0" :id="`${prefix}-${section.key}-title`" class="part__title">{{ section.ordinal }}{{ section.title }}</h2>

        <ul v-if="section.key === 'laws'" class="entries">
          <li v-for="(law, index) of run.laws" :key="`${law.lawId}-${index}`" class="entry">
            <h3 class="entry__title">
              <span class="entry__action">{{ law.action }}</span>
              <router-link :to="`/legislation/${encodeURIComponent(law.lawId)}`" class="entry__link">{{ law.name }}</router-link>
            </h3>
            <p class="entry__body">{{ law.brief }}</p>
            <p class="entry__meta">
              <span>{{ entryDay(law.date) }}</span>
              <a v-if="law.link" :href="law.link" rel="noopener" target="_blank">公布公文</a>
            </p>
          </li>
        </ul>

        <ul v-else-if="section.key === 'others'" class="entries index">
          <li v-for="d of run.documents" :key="d.id" class="index__row">
            <span class="index__date">{{ entryDay(d.date) }}</span>
            <router-link :to="`/document/${encodeURIComponent(d.id)}`" class="index__subject">{{ d.subject }}</router-link>
            <span class="index__type">{{ DocumentType.VALUES[d.type]?.translation }}</span>
          </li>
        </ul>

        <ul v-else class="entries">
          <li v-for="d of run.documents" :key="d.id" class="entry">
            <h3 class="entry__title">
              <router-link :to="`/document/${encodeURIComponent(d.id)}`" class="entry__link">{{ d.subject }}</router-link>
            </h3>
            <p v-if="d.excerpt" class="entry__body">{{ d.excerpt }}</p>
            <p class="entry__meta">
              <span>{{ d.id }}</span>
              <span>{{ d.from }}{{ d.fromName ? ` ${d.fromName}` : '' }}</span>
              <span>{{ entryDay(d.date) }}</span>
            </p>
          </li>
        </ul>
      </div>
    </section>

    <p class="colophon">
      <span>臺北市立建國高級中學班聯會</span>
      <span>{{ issueDate(issue.period) }}發行</span>
    </p>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { entryDay, issueDate, issueSections } from 'src/ts/gazette.ts';
import type { GazetteIssue, GazetteSectionKey } from 'src/ts/gazette.ts';
import { DocumentType } from 'src/ts/models.ts';

const props = withDefaults(
  defineProps<{
    issue: GazetteIssue;
    /** Starts the sections' ids, so that a preview in a dialog does not repeat the page's. */
    prefix?: string;
  }>(),
  { prefix: 'gazette' },
);

// Each section's entries in two runs: the first entry, which stays with the heading on paper, and the rest.
const sections = computed(() =>
  issueSections(props.issue).map((section) => ({
    ...section,
    runs: [
      { laws: section.laws.slice(0, 1), documents: section.documents.slice(0, 1) },
      { laws: section.laws.slice(1), documents: section.documents.slice(1) },
    ].filter((run) => run.laws.length + run.documents.length > 0),
  })),
);

// Scrolled to by hand: the router's scrollBehavior would take a hash link to the top of the page instead.
function jump(key: GazetteSectionKey) {
  const section = document.getElementById(`${props.prefix}-${key}`);
  section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  section?.focus({ preventScroll: true });
}
</script>

<style lang="scss" scoped>
.contents {
  padding: 20px 0 4px;

  &__title {
    margin: 0 0 6px;
    font-size: 1.05rem;
    font-weight: 700;
    line-height: 1.5;
    letter-spacing: 0.3em;
  }

  &__list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  &__row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 5px 0;
    color: var(--label);
    text-decoration: none;

    @media (pointer: coarse) {
      padding: 10px 0;
    }

    @media (hover: hover) {
      &:hover .contents__name {
        text-decoration: underline;
        text-underline-offset: 4px;
      }
    }
  }

  &__leader {
    flex: 1;
    border-bottom: 2px dotted var(--separator);
  }

  &__count {
    color: var(--label-2);
    font-variant-numeric: tabular-nums;
  }
}

.part {
  padding-top: 32px;
  scroll-margin-top: calc(var(--header-h) + 8px);

  &:focus {
    outline: none;
  }

  &__opening {
    break-inside: avoid;
  }

  &__title {
    margin: 0;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--label);
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1.4;
    letter-spacing: 0.15em;
  }
}

.entries {
  margin: 0;
  padding: 0;
  list-style: none;
}

.entry {
  padding: 16px 0;
  border-bottom: 1px solid var(--separator);
  break-inside: avoid;

  &__title {
    margin: 0;
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.6;
    letter-spacing: 0;
  }

  &__action {
    display: inline-block;
    margin-right: 10px;
    padding: 0 7px;
    border: 1px solid currentColor;
    border-radius: 4px;
    font-size: 0.85rem;
    line-height: 1.6;
    vertical-align: 2px;
  }

  &__link {
    color: var(--label);
    text-decoration: none;

    @media (hover: hover) {
      &:hover {
        text-decoration: underline;
      }
    }
  }

  &__body {
    margin: 4px 0 0;
    line-height: 1.8;
    overflow-wrap: anywhere;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 16px;
    margin: 4px 0 0;
    color: var(--label-2);
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
}

// The index at the back: one line each.
.index__row {
  display: grid;
  grid-template-columns: 3.2em minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 4px 12px;
  padding: 9px 0;
  border-bottom: 1px solid var(--separator);
  break-inside: avoid;

  @media (max-width: 599px) {
    grid-template-columns: 3.2em minmax(0, 1fr);
  }
}

.index__date,
.index__type {
  color: var(--label-2);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}

.index__subject {
  color: var(--label);
  line-height: 1.6;
  text-decoration: none;
  overflow-wrap: anywhere;

  @media (hover: hover) {
    &:hover {
      text-decoration: underline;
    }
  }
}

// On a phone the type goes under the subject.
.index__type {
  @media (max-width: 599px) {
    grid-column: 2;
  }
}

.colophon {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px 20px;
  margin: 32px 0 0;
  padding-top: 12px;
  border-top: 3px solid var(--label);
}
</style>
