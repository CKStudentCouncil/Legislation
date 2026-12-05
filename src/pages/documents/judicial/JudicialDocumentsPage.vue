<template>
  <q-tabs align="left">
    <q-route-tab label="文書查詢" to="/document/judicial" />
    <q-route-tab label="訴訟查詢" to="/document/judicial/lawsuit" />
    <q-route-tab label="決議文" to="/document/judicial/resolution" />
  </q-tabs>
  <q-page padding>
    <div class="row q-pr-none">
      <q-no-ssr class="col-2" style="min-width: 200px">
        <q-list bordered class="rounded-borders" padding>
          <q-item
            v-for="category of Object.values(DocumentType.VALUES).filter((c) => c.icon)"
            :key="category.firebase"
            :active="selected == category.firebase"
            clickable
            @click="selected = selected == category.firebase ? '' : category.firebase"
          >
            <q-item-section avatar>
              <q-icon :name="icon(category.icon)" />
            </q-item-section>
            <q-item-section>
              <q-item-label>
                {{ category.translation }}
              </q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </q-no-ssr>
      <DocumentsPage :dense="false" :filter-type="selected" :filters="false" class="col-12 col-sm" :meta="false" />
    </div>
  </q-page>
</template>

<script lang="ts" setup>
import { icon } from 'src/ts/icons.ts';
import { DocumentType } from 'src/ts/models.ts';
import { ref } from 'vue';
import DocumentsPage from 'pages/documents/DocumentsPage.vue';
import { getMeta } from 'src/ts/text-utils.ts';
import { useMeta } from 'quasar';

const selected = ref(DocumentType.JudicialCommitteeExplanation.firebase);
useMeta({ title: '評委文書', meta: getMeta('評委文書') });
</script>
