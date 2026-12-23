<template>
  <q-no-ssr>
    <q-header class="chrome app-header no-print" height-hint="52">
      <q-toolbar>
        <q-btn :icon="matMenu" aria-label="開啟或收合側邊選單" dense flat round @click="toggleLeftDrawer" />

        <q-toolbar-title class="app-header__title q-px-sm">
          <router-link class="app-title" to="/">
            <img alt="" height="32" src="/icon.webp" width="32" />
            <span class="ellipsis">{{ $q.screen.gt.xs ? '建國中學班聯會法律與公文系統' : '建中班聯會法公系統' }}</span>
          </router-link>
        </q-toolbar-title>

        <q-btn :aria-label="themeLabel" :icon="Dark.isActive ? matLightMode : matDarkMode" dense flat round @click="toggleDark">
          <q-tooltip>{{ themeLabel }}</q-tooltip>
        </q-btn>
        <q-btn v-if="$q.screen.gt.xs" :icon="matFullscreen" aria-label="切換全螢幕" class="q-ml-xs" dense flat round @click="toggleFullscreen">
          <q-tooltip>切換全螢幕</q-tooltip>
        </q-btn>
        <q-btn
          v-if="!loggedIn"
          :aria-label="$q.screen.gt.xs ? undefined : '登入'"
          :icon="matLogin"
          :label="$q.screen.gt.xs ? '登入' : undefined"
          :round="!$q.screen.gt.xs"
          class="q-ml-xs"
          dense
          flat
          @click="login()"
        />
        <q-btn v-else aria-label="帳號選單" class="q-ml-xs" dense flat round>
          <q-avatar size="30px">
            <img v-if="loggedInUser?.photoURL" :src="loggedInUser.photoURL" alt="" />
            <q-icon v-else :name="matAccountCircle" size="30px" />
          </q-avatar>
          <q-menu anchor="bottom right" self="top right">
            <div class="account-card">
              <div class="text-weight-bold">{{ loggedInUser?.displayName }}</div>
              <div v-if="roleNames" class="text-label-2">{{ roleNames }}</div>
            </div>
            <q-separator />
            <q-list>
              <q-item v-close-popup clickable @click="logout()">
                <q-item-section avatar><q-icon :name="matLogout" /></q-item-section>
                <q-item-section>登出</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <q-drawer v-model="leftDrawerOpen" :width="256" bordered show-if-above side="left">
      <nav aria-label="網站選單" class="side-nav fit column no-wrap">
        <template v-for="section of sections" :key="section.title">
          <div class="side-nav__heading">{{ section.title }}</div>
          <q-list class="q-px-sm">
            <q-item
              v-for="endpoint of section.endpoints"
              :key="endpoint.name"
              v-ripple
              :aria-current="isActive(endpoint.url) ? 'page' : undefined"
              :class="['side-nav__item', { 'side-nav__item--active': isActive(endpoint.url) }]"
              active-class=""
              clickable
              v-bind="endpointLinkProps(endpoint)"
            >
              <q-item-section avatar>
                <q-icon :name="endpoint.icon" size="20px" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ endpoint.name }}</q-item-label>
              </q-item-section>
              <q-item-section v-if="endpoint.external" side>
                <q-icon :name="matOpenInNew" aria-label="(另開新分頁)" size="16px" />
              </q-item-section>
            </q-item>
          </q-list>
        </template>
        <q-space />
        <q-list class="q-pa-sm">
          <q-item v-if="!loggedIn" v-ripple class="side-nav__item" clickable @click="login()">
            <q-item-section avatar><q-icon :name="matLogin" size="20px" /></q-item-section>
            <q-item-section>登入</q-item-section>
          </q-item>
          <template v-else>
            <q-item>
              <q-item-section v-if="loggedInUser?.photoURL" avatar>
                <q-avatar size="32px"><img :src="loggedInUser.photoURL" alt="" /></q-avatar>
              </q-item-section>
              <q-item-section>
                <q-item-label class="text-weight-bold">{{ loggedInUser?.displayName }}</q-item-label>
                <q-item-label v-if="roleNames" caption class="text-label-2">{{ roleNames }}</q-item-label>
              </q-item-section>
            </q-item>
            <q-item v-ripple class="side-nav__item" clickable @click="logout()">
              <q-item-section avatar><q-icon :name="matLogout" size="20px" /></q-item-section>
              <q-item-section>登出</q-item-section>
            </q-item>
          </template>
        </q-list>
      </nav>
    </q-drawer>

    <!-- Phones: the places a reader goes, within a thumb's reach. Everything else stays in the side menu. -->
    <q-footer v-if="$q.screen.lt.sm" class="chrome tab-bar no-print">
      <nav aria-label="主要分頁" class="tab-bar__items">
        <router-link
          v-for="tab of tabs"
          :key="tab.url"
          :aria-current="isActive(tab.url) ? 'page' : undefined"
          :class="['tab-bar__item', { 'tab-bar__item--active': isActive(tab.url) }]"
          :to="tab.url"
        >
          <q-icon :name="tab.icon" size="24px" />
          <span>{{ tab.name }}</span>
        </router-link>
      </nav>
    </q-footer>

    <template v-slot:placeholder>
      <div aria-hidden="true" class="header-placeholder no-print"></div>
    </template>
  </q-no-ssr>
</template>

<script lang="ts" setup>
import {
  matAccountCircle,
  matBalance,
  matDarkMode,
  matDescription,
  matDraw,
  matEditNote,
  matFullscreen,
  matInfo,
  matLightMode,
  matLogin,
  matLogout,
  matManageAccounts,
  matMenu,
  matMenuBook,
  matOpenInNew,
  matPostAdd,
} from '@quasar/extras/material-icons';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { init, loggedInUserClaims, login, logout, useCurrentUser } from 'src/ts/auth.ts';
import { isModuleLoadError, recoverFromModuleLoadError } from 'boot/chunk-recovery.ts';
import { captureError } from 'boot/sentry.ts';
import { Dark, LocalStorage } from 'quasar';
import { DocumentSpecificIdentity } from 'src/ts/models.ts';
import { ROOT_ACCOUNT_UID } from 'src/ts/shared-utils.ts';

type Endpoint = {
  name: string;
  url: string;
  icon: string;
  requireAuth: boolean;
  external?: boolean;
  requireRole?: DocumentSpecificIdentity[];
};

onMounted(() => {
  // firebase/auth is the one lazy import every visitor triggers, on every page, whether or
  // not they ever sign in — and it is one of the few the build leaves as a bare import(),
  // so the vite:preloadError handler in boot/chunk-recovery.ts never sees it. Left floating
  // it abandons the header signed-out and files an unhandled rejection with no stack, which
  // is what Sentry kept receiving. Recover from a lost chunk; report anything else, which is
  // a real failure of initializeAuth() and would not be helped by loading the page again.
  init().catch((error: unknown) => {
    if (isModuleLoadError(error) && recoverFromModuleLoadError()) return;
    captureError(error, '無法載入登入狀態');
  });
});

const leftDrawerOpen = ref(false);
const route = useRoute();
const loggedInUser = useCurrentUser();
const loggedIn = computed(() => !!loggedInUser.value);
const roleNames = computed(() => loggedInUserClaims.roles?.map((r) => DocumentSpecificIdentity.VALUES[r]?.translation).join('、'));
const themeLabel = computed(() => (Dark.isActive ? '切換為淺色模式' : '切換為深色模式'));

const groups: { title: string; endpoints: Endpoint[] }[] = [
  {
    title: '瀏覽',
    endpoints: [
      { name: '檢視法令', url: '/legislation', icon: matMenuBook, requireAuth: false },
      { name: '檢視公文', url: '/document', icon: matDescription, requireAuth: false },
      { name: '評委文書', url: '/document/judicial', icon: matBalance, requireAuth: false },
    ],
  },
  {
    title: '管理',
    endpoints: [
      { name: '編輯法令', url: '/manage/legislation', icon: matEditNote, requireAuth: true },
      { name: '編輯公文', url: '/manage/document', icon: matDraw, requireAuth: true },
      {
        name: '管理帳號',
        url: '/manage/accounts',
        icon: matManageAccounts,
        requireAuth: true,
        requireRole: [DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker, DocumentSpecificIdentity.JudicialCommitteeChairman],
      },
    ],
  },
  {
    title: '其他',
    endpoints: [
      {
        name: '聲請平台',
        url: 'https://script.google.com/macros/s/AKfycbx_cfNnV_ZzRh9hBFnX_2XBlILjnVsIO7dUomrCAF1-fHuCHTq2njYi-b-pQT2yC5G2/exec',
        icon: matPostAdd,
        external: true,
        requireAuth: false,
      },
      { name: '關於與使用條款', url: '/about', icon: matInfo, requireAuth: false },
    ],
  },
];

const sections = computed(() =>
  groups
    .map((group) => ({
      title: group.title,
      endpoints: group.endpoints.filter(
        (endpoint) => (!endpoint.requireAuth || loggedIn.value) && (endpoint.requireRole === undefined || hasRole(endpoint.requireRole)),
      ),
    }))
    .filter((group) => group.endpoints.length > 0),
);

const tabs = [
  { name: '法令', url: '/legislation', icon: matMenuBook },
  { name: '公文', url: '/document', icon: matDescription },
  { name: '評委文書', url: '/document/judicial', icon: matBalance },
  { name: '關於', url: '/about', icon: matInfo },
];

// Read from the address, not remembered from the last click: a page opened from a link must show where it is too.
function isActive(url: string) {
  const path = route.path;
  if (url === '/legislation') return path === '/' || path === url || path.startsWith(`${url}/`);
  if (url === '/document') return (path === url || path.startsWith(`${url}/`)) && !path.startsWith('/document/judicial');
  return path === url || path.startsWith(`${url}/`);
}

function toggleLeftDrawer() {
  leftDrawerOpen.value = !leftDrawerOpen.value;
}

function toggleDark() {
  Dark.toggle();
  LocalStorage.set('dark', Dark.isActive);
  if (!Dark.isActive) {
    document.querySelector('#mainframe')?.classList.remove('auto-dark');
  }
}

function endpointLinkProps(endpoint: { url: string; external?: boolean }) {
  if (endpoint.external) {
    return {
      href: endpoint.url,
      target: '_blank',
      rel: 'noopener noreferrer',
    };
  }

  return {
    to: endpoint.url,
  };
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
  } else {
    void document.documentElement.requestFullscreen();
  }
}

function hasRole(role: DocumentSpecificIdentity | DocumentSpecificIdentity[]) {
  if (loggedInUser.value?.uid === ROOT_ACCOUNT_UID) return true;
  if (Array.isArray(role)) {
    return role.some((r) => loggedInUserClaims.roles?.includes(r.firebase));
  }
  return loggedInUserClaims.roles?.includes(role.firebase);
}
</script>

<style lang="scss">
.app-header {
  border-bottom: 1px solid var(--separator);
}

// A flex box, not an inline one in the title's line: that sat the logo and name below the buttons' centre.
.app-header__title {
  display: flex;
  align-items: center;
}

.app-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  color: inherit;
  text-decoration: none;
  font-size: 1.05rem;
  font-weight: 600;

  img {
    flex-shrink: 0;
  }
}

// Phones: the buttons are 44px wide there, so the bar's own spacing gives way to keep the whole name visible.
@media (max-width: 599px) {
  .app-header .q-toolbar {
    padding: 0 8px;
  }

  .app-header .app-header__title {
    padding: 0 4px;
  }
}

// The narrowest (320px) also need slightly narrower buttons and a smaller logo.
@media (max-width: 359px) {
  .app-header .q-toolbar .q-btn {
    min-width: 36px;
  }

  .app-title {
    gap: 6px;
    font-size: 1rem;

    img {
      width: 28px;
      height: 28px;
    }
  }
}

.account-card {
  padding: 12px 16px;
  min-width: 200px;
  max-width: 280px;
}

.q-drawer--left {
  background: var(--bg) !important;
  border-color: var(--separator) !important;
}

.side-nav {
  overflow-y: auto;

  &__heading {
    padding: 16px 20px 4px;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--label-2);
  }

  &__item {
    min-height: 40px;
    margin-bottom: 2px;
    padding: 6px 12px;
    border-radius: 10px;
    color: var(--label);
    transition:
      background-color 0.2s var(--ease-out),
      color 0.2s ease;

    .q-item__section--avatar {
      min-width: 32px;
      padding-right: 0;
      color: var(--label-2);
    }

    &--active {
      background: var(--accent-tint);
      color: var(--accent);
      font-weight: 600;

      .q-item__section--avatar {
        color: var(--accent);
      }
    }

    @media (pointer: coarse) {
      min-height: 44px;
    }
  }
}

.tab-bar {
  border-top: 1px solid var(--separator);
  padding-bottom: env(safe-area-inset-bottom);

  &__items {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    height: var(--tabbar-h);
  }

  &__item {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    color: var(--label-2);
    text-decoration: none;
    font-size: 0.72rem;
    font-weight: 500;
    transition: color 0.2s ease;
    -webkit-tap-highlight-color: transparent;

    .q-icon {
      transition: transform 0.25s var(--ease-out);
    }

    &:active .q-icon {
      transform: scale(0.88);
    }

    &--active {
      color: var(--accent);
      font-weight: 600;
    }
  }
}
</style>
