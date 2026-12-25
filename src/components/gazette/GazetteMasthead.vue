<template>
  <header class="masthead">
    <div class="masthead__top">
      <h1 class="masthead__name">
        <span class="masthead__school">臺北市立建國高級中學</span>
        <span class="masthead__title">班聯會公報</span>
        <span v-if="period" class="sr-only">{{ rocMonth(period) }}號</span>
      </h1>
      <img alt="" class="masthead__crest" height="128" src="/icon.webp" width="128" />
    </div>
    <div aria-hidden="true" class="masthead__rule"></div>
    <p v-if="period" class="masthead__issue">
      <span>{{ issueLabel(period) }}</span>
      <span class="text-label-2">{{ rocMonth(period) }}號</span>
    </p>
  </header>
</template>

<script lang="ts" setup>
import { issueLabel, rocMonth } from 'src/ts/gazette.ts';

// `period` names the issue; without it this is the publication's own masthead, as the archive shows it.
defineProps<{ period?: string }>();
</script>

<style scoped>
.masthead__top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}

.masthead__name {
  margin: 0;
  color: var(--label);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0;
}

.masthead__school,
.masthead__title {
  display: block;
}

.masthead__school {
  font-size: clamp(0.95rem, 0.8rem + 0.7vw, 1.15rem);
  font-weight: 400;
  letter-spacing: 0.2em;
}

.masthead__title {
  font-size: clamp(2.4rem, 1.4rem + 5vw, 3.75rem);
  letter-spacing: 0.08em;
}

.masthead__crest {
  flex: none;
  width: clamp(3.5rem, 2.25rem + 5vw, 5rem);
  height: auto;
  margin-bottom: 0.35rem;
}

/* The double rule of a gazette's head: heavy over thin. */
.masthead__rule {
  height: 7px;
  margin-top: 10px;
  border-top: 3px solid var(--label);
  border-bottom: 1px solid var(--label);
}

.masthead__issue {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 16px;
  margin: 0;
  padding: 10px 0;
  border-bottom: 1px solid var(--separator);
  font-size: 0.95rem;
  font-variant-numeric: tabular-nums;
}
</style>
