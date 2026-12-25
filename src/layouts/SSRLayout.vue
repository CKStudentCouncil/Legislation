<template>
  <q-layout :class="{ 'is-prehydration': !hydrated }" view="hHh LpR fFf">
    <a class="skip-link no-print" href="#main-content">跳至主要內容</a>
    <!-- Server-rendered primary navigation. The visible header/drawer (HeaderSidebar) is
         wrapped in q-no-ssr, so without this crawlers and answer engines would receive
         no internal links at all. Visually hidden; the interactive chrome is client-side. -->
    <nav class="sr-only" aria-label="主要導覽">
      <router-link to="/" tabindex="-1">首頁</router-link>
      <router-link to="/legislation" tabindex="-1">檢視法令</router-link>
      <router-link to="/document" tabindex="-1">檢視公文</router-link>
      <router-link to="/document/judicial" tabindex="-1">評委文書</router-link>
      <router-link to="/gazette" tabindex="-1">班聯會公報</router-link>
      <router-link to="/about" tabindex="-1">關於與使用條款</router-link>
    </nav>
    <HeaderSidebar />
    <q-page-container id="main-content" tabindex="-1">
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script lang="ts" setup>
import { onMounted, ref } from 'vue';
import HeaderSidebar from 'components/layout/HeaderSidebar.vue';

// The header and sidebar arrive with hydration. Until then app.scss holds their place with `is-prehydration`.
const hydrated = ref(false);
onMounted(() => (hydrated.value = true));
</script>

<style>
#main-content:focus {
  outline: none;
}
</style>
