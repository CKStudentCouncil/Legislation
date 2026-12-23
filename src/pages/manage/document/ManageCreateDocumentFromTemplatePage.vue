<template>
  <q-page class="column flex-center q-gutter-y-sm" role="status">
    <q-spinner color="primary" size="32px" />
    <div class="text-label-2">正在起草公文</div>
  </q-page>
</template>

<script lang="ts" setup>
import { useRouter } from 'vue-router';
import { Dialog, Loading } from 'quasar';
import { create, getEmptyDocument } from 'src/ts/document-actions.ts';
import type { TemplateContent } from 'src/ts/document-template.ts';
import { applyTemplate, parseTemplateText, TemplateError } from 'src/ts/document-template.ts';
import { notifyError } from 'src/ts/utils.ts';
import { explainWriteError } from 'src/ts/firebase-errors.ts';

const router = useRouter();
Dialog.create({
  title: '自動起草公文',
  message: '是否從模板自動起草公文？請只使用受信賴的模板(例：議事系統的自動生成議事錄功能)。也請確保已經登入！',
  persistent: true,
  seamless: true,
  ok: {
    label: '起草',
    color: 'primary',
    unelevated: true,
  },
  cancel: {
    label: '取消',
    flat: true,
  },
})
  .onOk(async () => {
    try {
      const content = await navigator.clipboard.readText();
      if (content.startsWith('{')) {
        await proceed(JSON.parse(content));
      } else {
        notifyError('請先複製模板內容');
      }
    } catch {
      // The clipboard is unreadable (permission refused, or no support): ask for the template to be pasted instead.
      Dialog.create({
        title: '自動起草公文',
        message: '無法讀取剪貼簿內容，請手動貼上模板內容。',
        prompt: { model: '', type: 'textarea' },
        cancel: true,
        persistent: true,
      })
        .onOk(async (text: string) => {
          const content = parseTemplateText(text);
          if (content === 'not-a-template') {
            notifyError('請先複製模板內容');
          } else if (content === 'invalid') {
            notifyError('模板內容格式不正確');
          } else {
            await proceed(content);
          }
        })
        .onCancel(async () => {
          await router.push('/manage/document/');
        });
    }
  })
  .onCancel(async () => {
    await router.push('/manage/document/');
  });

async function proceed(content: TemplateContent) {
  try {
    Loading.show();
    const adding = applyTemplate(getEmptyDocument(), content);
    const id = await create(adding, false);
    // No DocumentDialog on this path, so the document page asks whether to share it with the Judicial Committee instead.
    await router.push({ path: `/manage/document/${id}`, query: adding.type?.judicialCommitteeOnly ? { askShare: '1' } : {} });
  } catch (e) {
    if (e instanceof TemplateError) {
      // The template names something this version does not know. That is the template's fault, not a bug to report.
      notifyError(`${e.message}。請確認模板來自最新版本的系統`, e, { report: false });
      return;
    }
    // An account without a council role is refused by firestore.rules, correctly (LEGISLATION-7).
    const { message, report } = explainWriteError(e, '起草公文失敗');
    notifyError(message, e, { report });
    return;
  } finally {
    Loading.hide();
  }
}
</script>
