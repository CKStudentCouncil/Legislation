<template>
  <header class="judicial-head">
    <h1 class="page-title">評委文書</h1>
    <nav aria-label="評委文書分頁" class="judicial-head__nav">
      <q-tabs class="segmented-nav" dense inline-label no-caps>
        <q-route-tab exact label="文書查詢" to="/document/judicial" />
        <q-route-tab label="訴訟查詢" to="/document/judicial/lawsuit" />
        <q-route-tab label="決議文" to="/document/judicial/resolution" />
      </q-tabs>
    </nav>
  </header>
</template>

<style scoped>
.judicial-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.judicial-head__nav {
  max-width: 100%;
}

@media (max-width: 599px) {
  .judicial-head__nav {
    width: 100%;
  }
}
</style>
