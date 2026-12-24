<template>
  <div class="column q-gutter-y-sm">
    <q-file
      v-model="files"
      :error="error"
      :max-file-size="MAX_FILE_BYTES"
      error-message="選好的檔案還沒上傳，請先按「上傳」。"
      hint="可多選或拖到這裡，單一檔案上限 20 MB"
      label="選擇檔案"
      multiple
      outlined
      use-chips
      @rejected="sizeLimitExceeded"
      @update:model-value="error = false"
    >
      <template v-slot:prepend>
        <q-icon :name="matAttachFile" />
      </template>
    </q-file>
    <q-btn v-if="files?.length" :icon="matCloudUpload" class="btn-tinted self-start" label="上傳" no-caps unelevated @click="upload" />
  </div>
</template>

<script lang="ts" setup>
import { matAttachFile, matCloudUpload } from '@quasar/extras/material-icons';
import { ref } from 'vue';
import { useFunctionAsync } from 'boot/vuefire.ts';
import { Loading } from 'quasar';
import { notifyError, notifySuccess } from 'src/ts/utils.ts';
import { explainFunctionError } from 'src/ts/firebase-errors.ts';

// The file travels as a base64 string inside the callable's JSON body, a third larger than the
// file itself, and Cloud Run refuses any request over 32 MiB at its front door — with a 413 that
// carries no CORS headers, so the browser surfaces it as a failed fetch and the Functions SDK as
// a baffling `internal [0]` (LEGISLATION-J). 24 MiB of file is already exactly 32 MiB once
// encoded, so the old 25 MB promise could never be kept; 20 MiB leaves room for the JSON around
// it. (uploadAttachment's own 25 MiB check stays as a backstop for callers other than this form.)
const MAX_FILE_BYTES = 20 * 1024 * 1024;
// null once the field has been cleared
const files = ref<File[] | null>([]);
const emits = defineEmits<{
  uploaded: [urls: string[]];
}>();
const props = defineProps({
  filenamePrefix: {
    type: String,
    required: false,
    default: '',
  },
});
const error = ref(false);

/** Reads `file` and uploads it, pushing its URL onto `results` when that works. Settles once the file is done with, whichever way it went. */
function uploadFile(file: File, results: string[]): Promise<void> {
  return new Promise((resolve) => {
    const name = `${props.filenamePrefix}${file.name}`;
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = async () => {
      try {
        const uploadAttachmentFn = await useFunctionAsync('uploadAttachment');
        const url = (
          (
            await uploadAttachmentFn({
              name,
              mimetype: file.type,
              content: (reader.result as string).split('base64,')[1],
            })
          ).data as any
        ).url;
        results.push(url);
        notifySuccess('上傳成功');
      } catch (e) {
        const { message, report } = explainFunctionError(e, '上傳失敗');
        notifyError(message, e, { report });
      }
      resolve();
    };
    reader.onabort = () => {
      console.log('file reading was aborted');
      resolve();
    };
    reader.onerror = () => {
      console.log('file reading has failed');
      resolve();
    };
  });
}

async function upload() {
  const results = [] as string[];
  Loading.show();
  // Waits on the files themselves, so nothing is left running (and the spinner is always hidden) however the page is left meanwhile.
  await Promise.all((files.value ?? []).map((file) => uploadFile(file, results)));
  Loading.hide();
  files.value = [];
  error.value = false;
  emits('uploaded', results);
}

/** False, with the field saying why, while files have been chosen and not uploaded. */
function check() {
  error.value = !!files.value?.length;
  return !error.value;
}

function sizeLimitExceeded() {
  notifyError('單一檔案不得超過20MB，請嘗試壓縮檔案後再繼續');
}

defineExpose({
  check,
});
</script>
