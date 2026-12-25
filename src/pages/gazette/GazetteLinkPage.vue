<template>
  <q-page class="page-container-narrow gazette-mono">
    <div class="surface card">
      <img alt="" height="64" src="/icon.webp" width="64" />
      <h1 class="card__title">{{ copy.title }}</h1>

      <p v-if="!token" role="alert">這個連結不完整，請從信中重新點選。</p>
      <p v-else-if="token === 'test'">這是測試信的連結，不會變更任何訂閱。</p>
      <p v-else-if="done" role="status">{{ done }}</p>
      <template v-else>
        <p>{{ copy.ask }}</p>
        <p v-if="error" class="text-negative" role="alert">{{ error }}</p>
        <q-btn :label="copy.button" :loading="busy" class="card__button btn-ink" unelevated @click="run" />
      </template>

      <router-link class="card__back" to="/gazette">看各期公報</router-link>
    </div>
  </q-page>
</template>

<script lang="ts" setup>
// Where the links in the gazette's letters land: 確認訂閱 and 取消訂閱. Each asks for a click before it does anything, because mail
// scanners open every link they see.
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useMeta } from 'quasar';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { captureError } from 'boot/sentry.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { explainGazetteError } from 'src/ts/gazette-errors.ts';

const route = useRoute();
const router = useRouter();
const confirming = route.meta.gazetteAction === 'confirm';

const copy = computed(() =>
  confirming
    ? {
        title: '確認訂閱公報',
        ask: '按下按鈕完成訂閱。之後每月一號，公報會寄到您的信箱。',
        button: '確認訂閱',
        fallback: '訂閱沒有完成，請稍後再試一次。',
      }
    : {
        title: '取消訂閱公報',
        ask: '按下按鈕後，您的電子郵件會從名單上刪除，不會再收到公報。',
        button: '取消訂閱',
        fallback: '取消訂閱沒有完成，請稍後再試一次。',
      },
);

// Read once, then taken out of the address bar: the token should not travel on into analytics or a copied link.
const token = typeof route.query.t === 'string' ? route.query.t : '';
const done = ref('');
const error = ref('');
const busy = ref(false);

onMounted(() => {
  if (token) void router.replace({ path: route.path });
});

async function run() {
  busy.value = true;
  error.value = '';
  trackChoice('gazette_action', confirming ? 'confirm' : 'unsubscribe');
  try {
    const call = await useFunctionAsync(confirming ? 'confirmGazetteSubscription' : 'unsubscribeGazette');
    const result = await call({ token });
    done.value = confirming ? `訂閱完成。下一期公報會寄到 ${(result.data as { email: string }).email}。` : '已取消訂閱，您的電子郵件已經刪除。';
  } catch (e) {
    const { message, report } = explainGazetteError(e, copy.value.fallback);
    error.value = message;
    console.error(e);
    if (report) captureError(e, message);
  } finally {
    busy.value = false;
  }
}

useMeta(() => ({ title: copy.value.title }));
</script>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 460px;
  margin: 24px auto 0;
  padding: 36px 24px 28px;
  text-align: center;
}

.card__title {
  margin: 4px 0 0;
  font-size: 1.6rem;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: 0.08em;
}

.card p {
  margin: 0;
  line-height: 1.8;
}

.card__button {
  min-width: 200px;
  min-height: 48px;
}

.card__back {
  margin-top: 8px;
  padding: 10px;
}
</style>
