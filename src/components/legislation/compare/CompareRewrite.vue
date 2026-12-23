<template>
  <div class="compare-rewrite">
    <div class="compare-rewrite__version compare-rewrite__version--new">
      <p class="compare-rewrite__label">改寫後</p>
      <DiffBody :after="after" :before="after" :fold="false" plain side="new" />
    </div>
    <div class="compare-rewrite__version compare-rewrite__version--old">
      <p class="compare-rewrite__label">刪去的原條文</p>
      <DiffBody :after="before" :before="before" :fold="false" plain side="old" />
    </div>
  </div>
</template>

<script setup lang="ts">
import DiffBody from 'components/legislation/compare/DiffBody.vue';

// A clause written anew: its two texts whole, each as it reads.
defineProps<{ before: string; after: string }>();
</script>

<style lang="scss">
.compare-rewrite {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  gap: 10px;
  font-size: 0.95em;

  &__version {
    padding: 10px 14px;
    border: 1px solid var(--separator);
    border-radius: 12px;

    &--new {
      border-color: var(--ins);
    }

    &--old {
      border-color: var(--del);
      color: var(--label-2);
    }
  }

  &__label {
    margin: 0 0 4px;
    font-size: 0.85rem;
    font-weight: 700;
  }

  &__version--new &__label {
    color: var(--ins);
  }

  &__version--old &__label {
    color: var(--del);
  }
}

@media print {
  .compare-rewrite__version {
    border-color: #000;
  }
}
</style>
