<template>
  <main class="not-found">
    <!-- A deleted article is how this site writes "there is nothing here any more". -->
    <p aria-hidden="true" class="not-found__code">第 404 條<span>（刪除）</span></p>
    <h1>找不到這個頁面</h1>
    <p class="text-label-2">網址可能打錯了，或頁面已經移走。</p>
    <div class="not-found__actions">
      <q-btn color="primary" label="查詢法令" to="/" unelevated />
      <q-btn class="btn-tinted" label="查詢公文" to="/document" unelevated />
    </div>
  </main>
</template>

<script setup lang="ts">
defineOptions({
  name: 'ErrorNotFound',
});
</script>

<style scoped>
.not-found {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 100vh;
  padding: 24px;
  text-align: center;
  background: var(--bg);
  color: var(--label);
}

.not-found__code {
  margin: 0 0 12px;
  font-size: clamp(2rem, 9vw, 3.5rem);
  font-weight: 700;
  line-height: 1.3;
  text-decoration: line-through;
  text-decoration-thickness: 2px;
  color: var(--label-2);
}

.not-found__code span {
  display: inline-block;
  font-size: 0.6em;
}

.not-found h1 {
  margin: 0;
  font-size: 1.4rem;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: 0;
}

.not-found p {
  margin: 0;
}

.not-found__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 16px;
}
</style>
