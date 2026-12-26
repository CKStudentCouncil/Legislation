<template>
  <q-page class="page-container-narrow">
    <header class="page-head">
      <h1 class="page-title">從模板起草公文</h1>
    </header>

    <div v-if="drafting" class="sheet empty-state" role="status">
      <q-spinner color="primary" size="32px" />
      <p>正在起草公文</p>
    </div>
    <section v-else class="surface from-template">
      <p>先在產生模板的系統（例如議事系統的自動生成議事錄）按複製，再按下面的按鈕。</p>
      <p class="notice">
        <q-icon :name="matInfo" size="20px" />
        <span>請只使用受信賴的模板，並確認已經登入。</span>
      </p>
      <q-input
        v-if="pasting"
        v-model="pasted"
        autogrow
        autofocus
        hint="瀏覽器不允許讀取剪貼簿，請把模板內容貼在這裡。"
        label="模板內容"
        outlined
        type="textarea"
      />
      <div class="from-template__actions">
        <q-btn color="primary" flat label="取消" no-caps to="/manage/document" />
        <q-btn v-if="pasting" :disable="!pasted.trim()" color="primary" label="起草公文" no-caps unelevated @click="fromText(pasted)" />
        <q-btn v-else :icon="matContentPaste" color="primary" label="用剪貼簿內容起草" no-caps unelevated @click="fromClipboard" />
      </div>
    </section>
  </q-page>
</template>

<script lang="ts" setup>
import { matContentPaste, matInfo } from '@quasar/extras/material-icons';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { create, getEmptyDocument } from 'src/ts/document-actions.ts';
import type { TemplateContent } from 'src/ts/document-template.ts';
import { applyTemplate, parseTemplateText, TemplateError } from 'src/ts/document-template.ts';
import { stripTextColors } from 'src/ts/editor-sanitize.ts';
import { notifyError } from 'src/ts/utils.ts';
import { explainWriteError } from 'src/ts/firebase-errors.ts';

const router = useRouter();
const drafting = ref(false);
// The clipboard could not be read, so the template is pasted into a field instead.
const pasting = ref(false);
const pasted = ref('');

// Run from the button's click: a browser lets a page read the clipboard only in answer to one.
async function fromClipboard() {
  let content: string;
  try {
    content = await navigator.clipboard.readText();
  } catch {
    // Permission refused, or no support.
    pasting.value = true;
    return;
  }
  await fromText(content);
}

async function fromText(text: string) {
  const content = parseTemplateText(text);
  if (content === 'not-a-template') {
    notifyError('請先複製模板內容');
  } else if (content === 'invalid') {
    notifyError('模板內容格式不正確');
  } else {
    await proceed(content);
  }
}

async function proceed(content: TemplateContent) {
  drafting.value = true;
  try {
    const adding = applyTemplate(getEmptyDocument(), content);
    adding.content = stripTextColors(adding.content);
    const id = await create(adding, false);
    // No DocumentDialog on this path, so the document page asks whether to share it with the Judicial Committee instead.
    await router.push({ path: `/manage/document/${id}`, query: adding.type?.judicialCommitteeOnly ? { askShare: '1' } : {} });
  } catch (e) {
    drafting.value = false;
    if (e instanceof TemplateError) {
      // The template names something this version does not know. That is the template's fault, not a bug to report.
      notifyError(`${e.message}。請確認模板來自最新版本的系統`, e, { report: false });
      return;
    }
    // An account without a council role is refused by firestore.rules, correctly (LEGISLATION-7).
    const { message, report } = explainWriteError(e, '起草公文失敗');
    notifyError(message, e, { report });
  }
}
</script>

<style lang="scss">
.from-template {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;

  p {
    margin: 0;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
}
</style>
