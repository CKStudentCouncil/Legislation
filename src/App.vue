<template>
  <div id="mainframe">
    <router-view />
  </div>
</template>

<script lang="ts" setup>
import { Dark, LocalStorage, useMeta } from 'quasar';
import { onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getMeta } from 'src/ts/text-utils.ts';
import { SITE } from 'src/ts/structured-data.ts';

defineOptions({
  name: 'App',
});
// The page is already in the right colours (the script in index.html); this tells Quasar, so that its components follow. After mounting,
// not before: the server rendered them light, and hydration has to start from there.
onMounted(() => {
  Dark.set(LocalStorage.has('dark') ? LocalStorage.getItem<boolean>('dark') === true : 'auto');
});
const route = useRoute();
// Pages fade in when the reader moves between them (app.scss), but not on arrival: what the server drew is already on screen.
// The first navigation is the arrival, and is told apart by having nowhere it came from.
useRouter().afterEach((to, from) => {
  if (!import.meta.env.QUASAR_SERVER && from.matched.length > 0 && to.path !== from.path) document.documentElement.classList.add('has-navigated');
});
useMeta(() => {
  // Self-referencing canonical + og:url, built from an absolute hard-coded base.
  // Never use window.location (undefined in SSR) or the request host (Cloud Run sees
  // an internal host behind Firebase Hosting). route.path excludes ?c= / #hash, so
  // clause-targeted legislation canonicalizes to its base URL.
  const canonical = SITE + route.path;
  return {
    title: 'null',
    titleTemplate: (title) => `${title !== 'null' ? title + ' - ' : ''}建國中學班聯會法律與公文系統`,
    htmlAttr: { lang: 'zh-Hant-TW' },
    meta: {
      ...getMeta(undefined, undefined),
      ogType: { property: 'og:type', content: 'website' },
      ogLocale: { property: 'og:locale', content: 'zh_TW' },
      ogUrl: { property: 'og:url', content: canonical },
    },
    link: {
      canonical: { rel: 'canonical', href: canonical },
    },
  };
});
</script>
