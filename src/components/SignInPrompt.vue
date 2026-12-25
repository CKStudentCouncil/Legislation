<template>
  <div class="sheet empty-state">
    <q-icon :name="matAccountCircle" size="40px" />
    <h2>請先登入</h2>
    <p>{{ reason }}</p>
    <q-btn class="q-mt-sm" color="primary" label="以 Google 帳號登入" no-caps unelevated @click="login()" />
  </div>
</template>

<script setup lang="ts">
// What a page that needs an account shows a visitor who is signed out. Client-only, as the sign-in is.
import { matAccountCircle } from '@quasar/extras/material-icons';
import { login } from 'src/ts/auth.ts';

withDefaults(defineProps<{ reason?: string }>(), { reason: '這個頁面只有獲授權的帳號能使用。' });
</script>
