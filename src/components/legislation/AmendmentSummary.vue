<template>
  <section class="surface amendment-summary">
    <h2>
      <router-link :to="`/legislation/${legislationId}`" target="_blank">{{ name }}</router-link>
    </h2>
    <dl>
      <div v-for="row of rows" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>
          <a v-if="row.href" :href="row.href">{{ row.value }}</a>
          <template v-else>{{ row.value }}</template>
        </dd>
      </div>
    </dl>
    <slot />
  </section>
</template>

<script setup lang="ts">
// What an amendment is about and who sent it: the head of the page that sends one, and of the page that reviews it.
defineProps<{ legislationId: string; name: string; rows: { label: string; value: string; href?: string }[] }>();
</script>

<style lang="scss">
.amendment-summary {
  margin-bottom: 16px;
  padding: 18px 20px;

  h2 {
    margin: 0 0 12px;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.5;
    letter-spacing: 0;

    a {
      color: inherit;
      text-decoration-color: var(--separator);
      text-underline-offset: 4px;
    }
  }

  dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px 20px;
    margin: 0;
  }

  dt {
    color: var(--label-2);
    font-size: 0.8rem;
  }

  dd {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  > p {
    margin: 14px 0 0;
    color: var(--label-2);
    font-size: 0.9rem;
  }
}
</style>
