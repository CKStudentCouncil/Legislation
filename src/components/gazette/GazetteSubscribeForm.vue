<template>
  <section aria-labelledby="gazette-subscribe" class="subscribe surface no-print">
    <h2 id="gazette-subscribe" class="subscribe__title">訂閱公報</h2>
    <p v-if="sentTo" class="subscribe__done" role="status">如果 {{ sentTo }} 還沒有訂閱，確認信幾分鐘內會寄到。按下信中的「確認訂閱」就完成了。</p>
    <template v-else>
      <p class="subscribe__lead">每月一號把上個月的公報寄到您的信箱。不必登入，隨時可以取消。</p>
      <q-form class="subscribe__form" @submit="submit">
        <q-input
          v-model="email"
          :error="!!error"
          :error-message="error"
          autocomplete="email"
          class="subscribe__input"
          hide-bottom-space
          inputmode="email"
          label="電子郵件"
          outlined
          type="email"
        />
        <!-- People never see this; robots that fill in every field give themselves away. -->
        <input v-model="website" aria-hidden="true" autocomplete="off" class="subscribe__trap" name="website" tabindex="-1" type="text" />
        <q-btn :loading="busy" class="subscribe__button btn-ink" label="訂閱" type="submit" unelevated />
      </q-form>
      <p class="field-note">電子郵件只用來寄公報，取消訂閱後立即刪除。</p>
    </template>
  </section>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { captureError } from 'boot/sentry.ts';
import { trackChoice } from 'src/ts/analytics.ts';
import { explainGazetteError } from 'src/ts/gazette-errors.ts';

const email = ref('');
const website = ref('');
const sentTo = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  const address = email.value.trim();
  if (!/^\S+@\S+\.\S+$/.test(address)) {
    error.value = '請輸入完整的電子郵件，例如 name@example.com。';
    return;
  }
  error.value = '';
  busy.value = true;
  trackChoice('gazette_action', 'subscribe');
  try {
    const subscribe = await useFunctionAsync('subscribeGazette');
    await subscribe({ email: address, website: website.value });
    sentTo.value = address;
  } catch (e) {
    const { message, report } = explainGazetteError(e, '訂閱沒有成功，請稍後再試一次。');
    error.value = message;
    console.error(e);
    if (report) captureError(e, message);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.subscribe {
  padding: 20px;
}

.subscribe__title {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
  line-height: 1.5;
  letter-spacing: 0.1em;
}

.subscribe__lead,
.subscribe__done {
  margin: 4px 0 14px;
  line-height: 1.8;
}

.subscribe__done {
  margin-bottom: 0;
}

.subscribe__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 10px;
}

.subscribe__input {
  flex: 1 1 240px;
}

/* The server does not know the reader's theme, so until hydration the field has Quasar's light colors. Ours follow the page. */
.subscribe__input :deep(.q-field__label) {
  color: var(--label-2);
}

.subscribe__input :deep(.q-field__native) {
  color: var(--label);
}

.subscribe__button {
  min-width: 96px;
  min-height: 56px;
}

@media (max-width: 599px) {
  .subscribe__button {
    width: 100%;
    min-height: 48px;
  }
}

/* Off the page rather than hidden, which some robots skip. */
.subscribe__trap {
  position: absolute;
  left: -10000px;
  width: 1px;
  height: 1px;
}
</style>
