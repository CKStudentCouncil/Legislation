// Attachment uploads to the council's shared Google Drive.
import type { drive_v3 } from 'googleapis';
import { HttpsError } from 'firebase-functions/https';
import * as Stream from 'stream';
import { IN_EMULATOR } from './emulator';
import { globalFunctionOptions } from './options';
import { onCall } from './sentry';
import { getCurrentReign } from '../../src/ts/shared-utils';

// `googleapis` is loaded on the first upload, not when the module loads. It pulls in every Google API though only Drive is used, which is about
// 117 MiB resident (see ./options), and every function of the project loads the same bundle: imported at the top of the file, it was paid on the
// cold start of the sitemap, the history trigger and the rest as well. The key file is read lazily by GoogleAuth, so a deploy without it still
// loads fine and fails here, at the first Drive call (see CLAUDE.md > Functions deploy and `credential.json`).
let driveClient: Promise<drive_v3.Drive> | undefined;
function drive(): Promise<drive_v3.Drive> {
  driveClient ??= (async () => {
    const { google } = await import('googleapis');
    const auth = new google.auth.GoogleAuth({
      keyFile: 'src/credential.json',
      scopes: ['https://www.googleapis.com/auth/drive.file'],
    });
    return google.drive({ version: 'v3', auth }) as drive_v3.Drive;
  })().catch((e) => {
    driveClient = undefined; // a failed load is tried again by the next upload rather than kept
    throw e;
  });
  return driveClient;
}

export const uploadAttachment = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'The function must be called while authenticated.');
  }
  // Only provisioned council members (users with at least one role) may upload, to prevent
  // abuse of the shared Drive as anonymous public file hosting.
  const uploaderRoles = (request.auth.token.roles as string[] | undefined) ?? [];
  if (uploaderRoles.length === 0) {
    throw new HttpsError('permission-denied', 'You must have a council role to upload attachments.');
  }
  const { name, content, mimeType } = request.data;
  // `content` is caller-controlled JSON. Buffer.from() treats any object with a numeric `length` as an array-like and
  // allocates that many bytes, so {"length": 500000000} would allocate ~500 MB before the size check below runs.
  // A base64 string is the only valid payload.
  if (typeof content !== 'string') {
    throw new HttpsError('invalid-argument', 'Attachment content must be a base64-encoded string.');
  }
  const buf = Buffer.from(content, 'base64');
  const fileSize = buf.length;
  if (fileSize > 25 * 1024 * 1024) {
    throw new HttpsError('invalid-argument', 'File size exceeds 25MiB limit.');
  }
  // There is no Drive in the emulator: everything above has run, and the answer is a link that leads nowhere.
  if (IN_EMULATOR) return { success: true, url: `https://example.test/sandbox-upload/${encodeURIComponent(String(name))}` };
  const driveAPI = await drive();
  const folderQuery = await driveAPI.files.list({
    q: `mimeType='application/vnd.google-apps.folder' and name='${getCurrentReign()}' and trashed=false`,
    fields: 'files(id)',
  });
  // `files` is an empty array (not undefined) when nothing matches, so the element itself must
  // be optional-chained too - otherwise the first upload of a new reign throws.
  const folder =
    folderQuery.data.files?.[0]?.id ??
    (
      await driveAPI.files.create({
        requestBody: {
          name: getCurrentReign(),
          mimeType: 'application/vnd.google-apps.folder',
          parents: ['1zNk5v8ZHJwAbDXCO_GswQoeY_CBCpb7m'],
        },
        fields: 'id',
      })
    ).data.id;
  const file = await driveAPI.files.create({
    requestBody: {
      name,
      mimeType,
      parents: [folder ?? '1zNk5v8ZHJwAbDXCO_GswQoeY_CBCpb7m'],
    },
    media: {
      mimeType,
      body: new Stream.PassThrough().end(buf),
    },
    fields: 'id,webViewLink',
  });
  await driveAPI.permissions.create({
    fileId: file.data.id ?? '',
    requestBody: {
      role: 'reader',
      type: 'anyone',
    },
  });
  await driveAPI.permissions.create({
    fileId: file.data.id ?? '',
    requestBody: {
      role: 'writer',
      type: 'user',
      emailAddress: 'cksc77th@gmail.com',
    },
  });
  return { success: true, url: file.data.webViewLink };
});
