<template>
  <div class="people-tools">
    <q-input v-model="search" :aria-label="`搜尋${noun}`" class="people-tools__search" hide-bottom-space outlined :placeholder="searchHint">
      <template v-slot:prepend>
        <q-icon :name="matSearch" />
      </template>
      <template v-slot:append>
        <q-btn v-if="search" :icon="matClose" aria-label="清除搜尋文字" dense flat round @click="search = ''" />
      </template>
    </q-input>
    <div class="people-tools__actions">
      <q-btn :icon="matAdd" :label="addLabel" class="people-tools__add" color="primary" unelevated @click="$emit('add')" />
      <q-btn v-if="$slots.more" :icon="matMoreHoriz" aria-label="更多操作" class="btn-tinted people-tools__more" unelevated>
        <q-menu anchor="bottom right" self="top right">
          <q-list style="min-width: 180px">
            <slot name="more" />
          </q-list>
        </q-menu>
      </q-btn>
    </div>
  </div>

  <div v-if="loading" class="empty-state" role="status"><q-spinner aria-label="載入中" color="primary" size="32px" /></div>
  <template v-else>
    <p aria-live="polite" class="people-count">{{ search.trim() ? `找到 ${shown.length} ${unit}` : `共 ${people.length} ${unit}` }}</p>
    <ul v-if="shown.length" class="surface rows">
      <li v-for="(person, index) of shown" :key="`${person.id}:${index}`" class="person hover-row">
        <!-- The whole row edits; the menu beside it has the same and 刪除. -->
        <button
          :aria-label="`編輯 ${person.title} ${person.subtitle}`.trim()"
          class="person__who row-link"
          type="button"
          @click="$emit('edit', person.id)"
        >
          <span class="person__name">{{ person.title }}</span>
          <span v-if="person.subtitle" class="person__email">{{ person.subtitle }}</span>
        </button>
        <div class="person__roles">
          <span v-for="role of person.roles" :key="role.key" class="tag">{{ role.label }}</span>
          <span v-if="!person.roles.length" class="person__none">沒有身分</span>
        </div>
        <q-btn :aria-label="`更多操作：${person.title}`" :icon="matMoreHoriz" class="person__menu row-actions" flat round>
          <q-menu anchor="bottom right" self="top right">
            <q-list style="min-width: 160px">
              <q-item v-close-popup clickable @click="$emit('edit', person.id)">
                <q-item-section avatar><q-icon :name="matEdit" /></q-item-section>
                <q-item-section>編輯</q-item-section>
              </q-item>
              <q-item v-close-popup class="text-negative" clickable @click="$emit('remove', person.id)">
                <q-item-section avatar><q-icon :name="matDelete" /></q-item-section>
                <q-item-section>刪除</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </li>
    </ul>
    <div v-else class="surface empty-state" role="status">
      <q-icon :name="matSearchOff" size="40px" />
      <h2>{{ search.trim() ? '找不到符合的結果' : `還沒有${noun}` }}</h2>
      <p v-if="search.trim()">換一個關鍵字再試一次。</p>
    </div>
  </template>
</template>

<script lang="ts" setup>
// The list of people behind 帳號管理's two tabs: search and the page's actions above, then one row each, their identities as tags that wrap.
import { matAdd, matClose, matDelete, matEdit, matMoreHoriz, matSearch, matSearchOff } from '@quasar/extras/material-icons';
import { computed, ref } from 'vue';
import { listPeople, type Person } from 'src/ts/people-list.ts';

const props = defineProps<{
  people: Person[];
  /** What one entry is called, and the same with its measure word, for the count. */
  noun: string;
  unit: string;
  addLabel: string;
  searchHint: string;
  loading?: boolean;
}>();
defineEmits<{ add: []; edit: [id: string]; remove: [id: string] }>();

// No debounce: the filtering is local, and QInput's breaks IME typing (see src/boot/ime-composition.ts).
const search = ref('');
const shown = computed(() => listPeople(props.people, search.value));
</script>

<style scoped lang="scss">
.people-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  &__search {
    flex: 1 1 260px;
  }

  &__actions {
    display: flex;
    gap: 8px;

    @media (max-width: 599px) {
      flex-basis: 100%;
    }
  }

  // As tall as the search field beside them.
  &__add,
  &__more {
    height: 56px;
    border-radius: 12px;
  }

  &__add {
    padding: 0 18px;

    @media (max-width: 599px) {
      flex: 1;
    }
  }

  &__more {
    min-width: 56px;
  }
}

.people-count {
  margin: 8px 4px;
  color: var(--label-2);
  font-size: 0.9rem;
}

// Name and address, identities, menu. The identities start at one edge on every row.
.person {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 6fr) auto;
  grid-template-areas: 'who roles menu';
  align-items: center;
  gap: 8px 16px;
  padding: 12px 8px 12px 16px;

  @media (max-width: 599px) {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto 1fr;
    grid-template-areas:
      'who menu'
      'roles menu';
    align-items: start;
  }

  &__who {
    grid-area: who;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;
  }

  &__name {
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.5;
  }

  &__email,
  &__none {
    color: var(--label-2);
    font-size: 0.9rem;
  }

  &__roles {
    grid-area: roles;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__menu {
    grid-area: menu;
  }
}
</style>
