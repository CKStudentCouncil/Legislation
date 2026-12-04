/**
 * Import function triggers from their respective submodules:
 *
 * import {onCall} from "firebase-functions/v2/https";
 * import {onDocumentWritten} from "firebase-functions/v2/firestore";
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */

import * as admin from 'firebase-admin';
admin.initializeApp(); // This must run before everything else
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import type { DocumentData } from 'firebase-admin/firestore';
import { CallableRequest, HttpsError } from 'firebase-functions/https';
// Trigger wrappers, not the raw firebase-functions ones: same signatures, plus Sentry
// reporting of anything a handler throws. See ./sentry.
import { onCall, onDocumentWritten, onRequest, report } from './sentry';
import type { WriteEvent } from './write-event';
import * as logger from 'firebase-functions/logger';
import { drive_v3, google } from 'googleapis';
import * as Stream from 'stream';
import { addUserWithRole, checkRole, editUserClaims } from './auth';
import { createTransport } from 'nodemailer';
import { newDocMail } from './mail/new-doc';
import type { SendMailOptions } from 'nodemailer';
import ical, { ICalCalendarMethod } from 'ical-generator';
import { newMeetingNotice } from './mail/new-meeting-notice';
import { accessGrantedMail } from './mail/access-granted';
import { SitemapStream } from 'sitemap';
import { createGzip } from 'zlib';
import * as https from 'https';
export { submitAmendmentRequest, resolveAmendmentRequest } from './amendments';
export { revertDocument } from './history';
import { isLegacySteward, meaningfulChange, recordHistory } from './history';
import * as utf8 from 'utf8';
import { DocumentSpecificIdentity, DocumentType, User } from '../../src/ts/models';
import { LEGISLATION_LISTING_STAMP, PUBLIC_CONTENT_STAMP, convertToChineseDay, getCurrentReign, listingChanged } from '../../src/ts/shared-utils';
export { listDocumentHistory } from './history';
export { backfillLawsuitRoots } from './lawsuits';
export { mcp } from './mcp';
import { onlyLawsuitRootChanged, threadDocument } from './lawsuits';
import { globalFunctionOptions } from './options';

const ACCOUNT_MANAGER_ROLES = ['Chairman', 'Speaker', 'JudicialCommitteeChairman'];
// IndexNow: instantly notify Bing/Yandex (which feed ChatGPT & Perplexity) of changed
// URLs. The key is verified via the matching public/<key>.txt file served at the domain root.
const INDEXNOW_KEY = '1e97df272cbfcb532673b3550ccd6a16';
const INDEXNOW_HOST = 'law.cksc.tw';
const auth = new google.auth.GoogleAuth({
  keyFile: 'src/credential.json',
  scopes: ['https://www.googleapis.com/auth/drive.file'],
});
const db = admin.firestore();
const driveAPI = google.drive({ version: 'v3', auth }) as drive_v3.Drive;
const gmailEmail = process.env.GMAIL_EMAIL;
const gmailPassword = process.env.GMAIL_PASSWORD;
const mailTransport = createTransport({
  service: 'gmail',
  auth: {
    user: gmailEmail,
    pass: gmailPassword,
  },
});

function getActorInfo(request: CallableRequest) {
  return {
    uid: request.auth?.uid ?? null,
    email: (request.auth?.token.email as string | undefined) ?? null,
    name: (request.auth?.token.name as string | undefined) ?? null,
  };
}

function getUserLogInfo(user: admin.auth.UserRecord) {
  return {
    uid: user.uid,
    email: user.email ?? null,
    name: user.displayName ?? null,
    roles: (user.customClaims?.roles as string[] | undefined) ?? [],
  };
}

export const addUser = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, ACCOUNT_MANAGER_ROLES);
  const user = request.data as User;
  const createdUser = await addUserWithRole(user);
  logger.info('User added', {
    actor: getActorInfo(request),
    target: {
      ...getUserLogInfo(createdUser),
      name: createdUser.displayName ?? user.name ?? null,
      roles: user.roles,
    },
  });
  return { success: true };
});

export const deleteUser = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, ACCOUNT_MANAGER_ROLES);
  const targetUser = await admin.auth().getUser(request.data.uid);
  await admin.auth().deleteUser(request.data.uid);
  logger.info('User deleted', {
    actor: getActorInfo(request),
    target: getUserLogInfo(targetUser),
  });
  return { success: true };
});

export const editUser = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, ACCOUNT_MANAGER_ROLES);
  const actor = getActorInfo(request);
  const beforeUser = await admin.auth().getUser(request.data.uid);
  logger.info('User edited, before:', {
    actor,
    target: getUserLogInfo(beforeUser),
    updatedClaims: request.data.claims ?? {},
  });
  await editUserClaims(request.data.uid, request.data.claims);
  const afterUser = await admin.auth().getUser(request.data.uid);
  logger.info('User edited, after:', {
    actor,
    before: getUserLogInfo(beforeUser),
    after: getUserLogInfo(afterUser),
    updatedClaims: request.data.claims ?? {},
  });
  return { success: true };
});

export const getAllUsers = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, ACCOUNT_MANAGER_ROLES);
  const users = await admin.auth().listUsers();
  return users.users.map((user) => {
    return {
      uid: user.uid,
      email: user.email,
      roles: user.customClaims?.roles,
      name: user.displayName,
    };
  });
});

export const uploadAttachment = onCall(
  {
    ...globalFunctionOptions,
  },
  async (request) => {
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
  },
);

export const publishDocument = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'The function must be called while authenticated.');
  }
  const docId = request.data.docId as string;
  const doc = (await admin.firestore().collection('documents').doc(docId).get()).data();
  if (!doc) {
    throw new HttpsError('not-found', 'Document not found.');
  }

  // Only someone who can edit the document may trigger its publication notifications, to prevent
  // unauthenticated callers from spamming recipients with arbitrary documents' emails.
  const callerEmail = request.auth.token.email as string | undefined;
  const callerRoles = (request.auth.token.roles as string[] | undefined) ?? [];
  const inList = (arr: unknown) => Array.isArray(arr) && !!callerEmail && arr.includes(callerEmail);
  const hasAnyRole = (arr: unknown) => Array.isArray(arr) && arr.some((r: string) => callerRoles.includes(r));
  const canPublish =
    (!!callerEmail && doc.authorEmail === callerEmail) ||
    inList(doc.editorEmails) ||
    hasAnyRole(doc.editorRoles) ||
    inList(doc.managerEmails) ||
    hasAnyRole(doc.managerRoles) ||
    isLegacySteward(doc, callerEmail, callerRoles);
  if (!canPublish) {
    throw new HttpsError('permission-denied', 'Not authorized to publish this document.');
  }

  const names = [] as string[];
  const senderName = DocumentSpecificIdentity.VALUES[doc.fromSpecific].translation;
  let senderMail = undefined as string | undefined;
  const recipientsEmail = [] as string[];
  const ccEmail = [] as string[];

  const toChecker = (role: string) => {
    if (doc.toSpecific && doc.toSpecific.includes(role)) {
      names.push(DocumentSpecificIdentity.VALUES[role].translation);
      return true;
    }
    return false;
  };
  const ccChecker = (role: string) => {
    if (doc.ccSpecific && doc.ccSpecific.includes(role)) {
      names.push(DocumentSpecificIdentity.VALUES[role].translation);
      return true;
    }
    return false;
  };
  // Check accounts
  const users = await admin.auth().listUsers();
  for (const user of users.users) {
    if (user.email == null) continue;
    const roles = (user.customClaims?.roles as string[] | undefined) ?? [];
    if (roles.includes(doc.fromSpecific)) senderMail = user.email;
    if (roles.some(toChecker)) recipientsEmail.push(user.email);
    if (roles.some(ccChecker)) ccEmail.push(user.email);
  }
  // Check mailing list
  const mailingList = (await admin.firestore().collection('settings').doc('mailingList').get()).data();
  if (mailingList) {
    for (const entry of mailingList.main) {
      if (entry.roles.some(toChecker)) recipientsEmail.push(entry.email);
      if (entry.roles.some(ccChecker)) ccEmail.push(entry.email);
    }
  }
  const mailOptions = {
    from: '建中班聯會法律與公文系統 <cksc77th@gmail.com>',
    to: recipientsEmail,
    subject: `[公文] ${doc.subject}`,
    html: newDocMail(docId, doc.subject, Array.from(new Set(names)).join('、'), senderName),
  } as SendMailOptions;
  if (recipientsEmail.length == 0) {
    if (ccEmail.length != 0) {
      mailOptions.to = ccEmail;
    } else {
      return { success: false, error: 'No recipients found.' };
    }
  } else if (ccEmail.length != 0) {
    mailOptions.cc = ccEmail;
  }
  if (doc.type === 'MeetingNotice') {
    const cal = ical();
    const meetingTime = doc.meetingTime.toDate() as Date;
    const endTime = new Date(meetingTime);
    const organizerEmail = senderMail ?? 'cksc77th@gmail.com';
    endTime.setHours(endTime.getHours() + 1);
    cal.method(ICalCalendarMethod.REQUEST);
    cal.createEvent({
      start: meetingTime,
      end: endTime,
      summary: doc.subject,
      description: doc.content,
      location: doc.location,
      organizer: {
        name: senderName,
        email: organizerEmail,
        mailto: organizerEmail,
        sentBy: 'cksc77th@gmail.com',
      },
      url: 'https://law.cksc.tw/document/' + docId,
    });
    mailOptions.icalEvent = {
      filename: 'invite.ics',
      method: 'REQUEST',
      content: cal.toString(),
    };
    mailOptions.subject = `[開會通知] ${meetingTime.getMonth() + 1}/${meetingTime.getDate()} (${convertToChineseDay(meetingTime.getDay())}) ${doc.subject}`;
    mailOptions.html = newMeetingNotice(docId, doc.subject, Array.from(new Set(names)).join('、'), senderName, meetingTime, doc.location);
  }
  await mailTransport.sendMail(mailOptions);
  return { success: true };
});

// Notify newly-granted collaborators by email. The message is a fixed system template (no
// caller-supplied content) to remove any injection/phishing surface, and recipients are limited
// to addresses that are actually granted on the document so this can't be used as an open relay.
export const notifyDocumentAccess = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'The function must be called while authenticated.');
  }
  const docId = request.data.docId as string;
  const emails = request.data.emails;
  if (!docId || !Array.isArray(emails) || emails.length === 0) {
    throw new HttpsError('invalid-argument', 'docId and a non-empty emails array are required.');
  }
  if (emails.length > 50) {
    throw new HttpsError('invalid-argument', 'Too many recipients in a single notification.');
  }
  const doc = (await db.collection('documents').doc(docId).get()).data();
  if (!doc) {
    throw new HttpsError('not-found', 'Document not found.');
  }

  // Only someone who can manage this document's collaborators (author or manager) may send access
  // notifications — mirrors the firestore.rules collaborator-list write gate.
  const callerEmail = request.auth.token.email as string | undefined;
  const callerRoles = (request.auth.token.roles as string[] | undefined) ?? [];
  const inList = (arr: unknown) => Array.isArray(arr) && !!callerEmail && arr.includes(callerEmail);
  const hasAnyRole = (arr: unknown) => Array.isArray(arr) && arr.some((r: string) => callerRoles.includes(r));
  const canManage = (!!callerEmail && doc.authorEmail === callerEmail) || inList(doc.managerEmails) || hasAnyRole(doc.managerRoles);
  if (!canManage) {
    throw new HttpsError('permission-denied', 'Not authorized to send access notifications for this document.');
  }

  // Restrict recipients to addresses actually granted access on the document, so a caller can't
  // use this endpoint to email arbitrary addresses.
  const granted = new Set<string>([
    ...((doc.viewerEmails as string[] | undefined) ?? []),
    ...((doc.editorEmails as string[] | undefined) ?? []),
    ...((doc.managerEmails as string[] | undefined) ?? []),
  ]);
  const grantedTargets = Array.from(new Set(emails as string[])).filter((e) => {
    if (typeof e !== 'string' || !granted.has(e)) return false;
    // Same test as /^[^\s@]+@[^\s@]+\.[^\s@]+$/, in linear time: that regex's `[^\s@]` also matches '.', so it backtracks
    // quadratically on input like 'a@' + '.'.repeat(n) + '@', and these strings come from the author's own grant lists. No
    // whitespace, exactly one '@', a non-empty local part, and a '.' in the domain with a character on each side of it.
    const at = e.indexOf('@');
    return at > 0 && at === e.lastIndexOf('@') && !/\s/.test(e) && e.slice(at + 2, -1).includes('.');
  });
  // The grant lists are written by the document's author, so an address being listed there says
  // nothing about whom it belongs to. Also require every recipient to be an existing Firebase Auth
  // account - the check the collaborators dialog makes via lookupUsersByEmail before it offers an
  // address, and which is only enforced client-side - so the council mailbox can only ever write to
  // people who already have an account. (At most 50 addresses here, within getUsers' 100 limit.)
  const accountEmails = new Set<string>();
  if (grantedTargets.length > 0) {
    const found = await admin.auth().getUsers(grantedTargets.map((e) => ({ email: e.toLowerCase() })));
    for (const user of found.users) {
      if (user.email) accountEmails.add(user.email.toLowerCase());
    }
  }
  const targets = grantedTargets.filter((e) => accountEmails.has(e.toLowerCase()));
  if (targets.length === 0) {
    return { success: false, error: 'No notifiable grantees.' };
  }

  await mailTransport.sendMail({
    from: '建中班聯會法律與公文系統 <cksc77th@gmail.com>',
    bcc: targets, // bcc so recipients don't see each other's addresses
    subject: `[公文權限] 您已獲授「${doc.subject}」的存取權限`,
    html: accessGrantedMail(docId, doc.subject),
  } as SendMailOptions);
  logger.info('Document access notification sent', {
    actor: getActorInfo(request),
    docId,
    recipientCount: targets.length,
  });
  return { success: true, notified: targets.length };
});

// Look up Firebase Auth accounts by email for the collaborator picker. Returns ONLY whether each
// address has an account plus its display name and avatar URL — never uid, roles, or any other PII —
// so the collaborators dialog can (a) block granting access to an address with no account and
// (b) show each grantee's avatar. Auth is required; account existence is unavoidably disclosed since
// that is the feature's whole purpose, but nothing else is.
export const lookupUsersByEmail = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'Must be authenticated.');
  }
  const raw = request.data?.emails;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpsError('invalid-argument', 'A non-empty emails array is required.');
  }
  if (raw.length > 100) {
    throw new HttpsError('invalid-argument', 'Too many emails in a single lookup.');
  }
  const emails = Array.from(
    new Set(
      raw
        .filter((e): e is string => typeof e === 'string')
        .map((e) => e.trim().toLowerCase())
        .filter((e) => {
          // Same test as /^[^\s@]+@[^\s@]+\.[^\s@]+$/, in linear time: that regex's `[^\s@]` also matches '.', so it
          // backtracks quadratically on input like 'a@' + '.'.repeat(n) + '@'. No whitespace, exactly one '@', a
          // non-empty local part, and a '.' in the domain with at least one character on each side of it.
          const at = e.indexOf('@');
          return at > 0 && at === e.lastIndexOf('@') && !/\s/.test(e) && e.slice(at + 2, -1).includes('.');
        }),
    ),
  );
  const users: Record<string, { exists: boolean; displayName: string | null; photoURL: string | null }> = {};
  for (const e of emails) users[e] = { exists: false, displayName: null, photoURL: null };
  if (emails.length === 0) return { users };
  const found = await admin.auth().getUsers(emails.map((email) => ({ email })));
  for (const user of found.users) {
    const key = user.email?.toLowerCase();
    if (key && key in users) {
      users[key] = { exists: true, displayName: user.displayName ?? null, photoURL: user.photoURL ?? null };
    }
  }
  return { users };
});

// Server-side document ID (字號) allocation. The document confidentiality rules (correctly) forbid
// a client from listing the documents collection — an unconstrained list query would expose
// confidential, unpublished documents — so the next serial number is computed here with the Admin
// SDK (which bypasses rules) and ONLY the generated number string is returned, never any document
// data. Mirrors the previous client-side src/ts/utils.ts generateDocumentIdNumber logic.
export const generateDocumentId = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'Must be authenticated.');
  }
  const { fromSpecific, type } = (request.data ?? {}) as { fromSpecific?: string; type?: string };
  const specific = fromSpecific ? DocumentSpecificIdentity.VALUES[fromSpecific] : undefined;
  const docType = type ? DocumentType.VALUES[type] : undefined;
  if (!specific || !docType) {
    throw new HttpsError('invalid-argument', 'Unknown or missing fromSpecific/type.');
  }

  let r = getCurrentReign().replace('-', '');
  if (r.length === 3) {
    r = '0' + r;
  }
  const target = specific.shareIdWith ?? specific;
  let s = r + target.generic.code + target.code;
  const sharedFrom = [target.firebase];
  for (const i of Object.values(DocumentSpecificIdentity.VALUES)) {
    if (i.shareIdWith?.firebase === target.firebase) {
      sharedFrom.push(i.firebase);
    }
  }
  const lastDoc = await db
    .collection('documents')
    .where('fromSpecific', 'in', sharedFrom)
    .where('type', '==', docType.firebase)
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get();
  const top = lastDoc.docs[0];
  if (top && (top.data().idNumber as string | undefined)?.startsWith(r)) {
    const lastDocIdNumber = parseInt(top.id.slice(-4));
    s += (lastDocIdNumber + 1).toString().padStart(4, '0');
  } else {
    s += '0001';
  }
  return { idNumber: s };
});

export const buildIdCache = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, 'Chairman');
  const documents = await db.collection('documents').get();
  const legislation = await db.collection('legislation').get();
  const docCache = {} as { [id: string]: number };
  const lawCache = {} as { [id: string]: number };
  for (const doc of documents.docs) {
    const data = doc.data();
    // Same filter as the ID-cache trigger: settings/cache feeds the public sitemap, so only published, Public documents may be listed.
    if (!data.published || data.confidentiality !== 'Public') continue;
    docCache[doc.id] = data.publishedAt?.toMillis() ?? data.createdAt.toMillis();
  }
  for (const law of legislation.docs) {
    const data = law.data();
    lawCache[law.id] = data.createdAt.toMillis();
  }
  await db.doc('settings/cache').set({
    documents: docCache,
    legislation: lawCache,
  });
  return { success: true };
});

// The document list sorts on publishedAt, and Firestore leaves a document that has no such field out of an orderBy result, where a null
// is a value that sorts and is listed. Drafts created through the app were stored without the field (the client converter deleted it),
// so this gives every document that lacks it an explicit null and touches nothing else. Run it before the list ships.
//
// Order matters. Deploy the functions first: a recordDocumentHistory from before NULL_WHEN_ABSENT counts a field going from absent to null as an
// edit and would archive a spurious version of every document written here. Then run this, then ship the list. A browser still running the
// previous bundle goes on storing drafts without the field, so run it once more after the list is live; it only touches documents that lack
// the field, which makes repeating it safe.
//
// It only reads unless called with { dryRun: false }. The result counts what it found and lists the published documents that have no
// publish time at all: those are listed last among the published ones, until 進階功能 > 發布時間 gives each its date.
//
// Each write is conditional on the lastUpdateTime that was read. A document published while this runs (its publishedAt was absent when it was
// read) would otherwise get its fresh date overwritten with null; the precondition fails the call instead, and running it again picks the rest up.
export const backfillDocumentPublishedAt = onCall({ ...globalFunctionOptions, timeoutSeconds: 540 }, async (request) => {
  await checkRole(request, 'Chairman');
  const dryRun = request.data?.dryRun !== false;
  // select() keeps the read small; a field a document does not have is simply absent from its projection, which is the test.
  const snapshot = await db.collection('documents').select('published', 'publishedAt').get();
  const missing = snapshot.docs.filter((d) => !('publishedAt' in d.data()));
  const publishedWithoutDate = missing.filter((d) => d.data().published === true).map((d) => d.id);
  if (!dryRun) {
    // Small batches, because every write fires the history and ID-cache triggers and the latter all update one settings document.
    for (let i = 0; i < missing.length; i += 20) {
      const batch = db.batch();
      for (const d of missing.slice(i, i + 20)) batch.update(d.ref, { publishedAt: null }, { lastUpdateTime: d.updateTime });
      await batch.commit();
    }
  }
  logger.info('backfillDocumentPublishedAt', {
    dryRun,
    scanned: snapshot.size,
    missing: missing.length,
    publishedWithoutDate: publishedWithoutDate.length,
  });
  return { dryRun, scanned: snapshot.size, missing: missing.length, updated: dryRun ? 0 : missing.length, publishedWithoutDate };
});

export const sitemap = onRequest(globalFunctionOptions, async (request, response) => {
  response.header('Content-Type', 'application/xml');
  response.header('Content-Encoding', 'gzip');
  // Without an explicit Cache-Control, Firebase Hosting stamps `private` on a Cloud
  // Function response and its CDN never stores it — so every crawler fetch of a 1300-URL
  // sitemap was a cold invocation plus a `settings/cache` read. The document this is built
  // from only changes when the ID-cache trigger fires on a publish, so an hour at the edge (with a
  // day of stale-while-revalidate behind it) costs nothing in freshness.
  response.header('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');

  try {
    const smStream = new SitemapStream({ hostname: 'https://law.cksc.tw/' });
    const pipeline = smStream.pipe(createGzip());
    const cache = await db.doc('settings/cache').get();

    // pipe your entries or directly write them.
    smStream.write({ url: '/', priority: 1.0 });
    smStream.write({ url: '/legislation/', priority: 0.9 });
    smStream.write({ url: '/document/', priority: 0.8 });
    smStream.write({ url: '/document/judicial', priority: 0.7 });
    smStream.write({ url: '/document/judicial/lawsuit', priority: 0.7 });
    smStream.write({ url: '/document/judicial/resolution', priority: 0.7 });
    smStream.write({ url: '/about', priority: 0.5 });
    if (cache.data()) {
      for (const doc of Object.entries(cache.data()!.legislation ?? {})) {
        smStream.write({ url: `/legislation/${doc[0]}`, lastmod: new Date(doc[1] as number).toISOString(), priority: 0.6 });
      }
      for (const doc of Object.entries(cache.data()!.documents ?? {})) {
        smStream.write({ url: `/document/${doc[0]}`, lastmod: new Date(doc[1] as number).toISOString(), priority: 0.5 });
      }
    }
    /* or use
    Readable.from([{url: '/page-1'}...]).pipe(smStream)
    if you are looking to avoid writing your own loop.
    */

    // make sure to attach a write stream such as streamToPromise before ending
    smStream.end();
    // stream write the response
    pipeline.pipe(response).on('error', (e) => {
      throw e;
    });
  } catch (e) {
    console.error(e);
    response.status(500).end();
  }
});

// Notify IndexNow of a newly-published/updated public URL. Failures are swallowed so a
// flaky ping never blocks the cache write that triggered it.
function pingIndexNow(path: string): Promise<void> {
  return new Promise((resolve) => {
    const body = JSON.stringify({
      host: INDEXNOW_HOST,
      key: INDEXNOW_KEY,
      keyLocation: `https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`,
      urlList: [encodeURI(`https://${INDEXNOW_HOST}${path}`)],
    });
    const req = https.request(
      'https://api.indexnow.org/indexnow',
      { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
          logger.warn(`IndexNow ping failed (${res.statusCode}) for ${path}`);
        }
        res.resume(); // drain the response so the socket can be freed
        resolve();
      },
    );
    req.on('error', (e) => {
      logger.warn(`IndexNow ping error for ${path}: ${e.message}`);
      resolve();
    });
    req.write(body);
    req.end();
  });
}

// Keeps settings/cache (the sitemap), the two public stamps and IndexNow in step with a write to a document or a law. One trigger per collection,
// not one on '{type}/{docId}': that wildcard also matched settings/cache, which this writes, so every run started a second one that did nothing
// but throw 'not found', and every edit of settings/mailingList and amendmentRequests/* started one too.
async function refreshIdCache(type: 'documents' | 'legislation', event: WriteEvent) {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  // What the sitemap lists and the public site shows: published and Public, the same filter as buildIdCache.
  const isPublic = (data: DocumentData | undefined) => !!data && !!data.published && data.confidentiality === 'Public';
  if (type === 'documents') {
    // threadLawsuit re-filing a thread is not a change to the page, so its lastmod and IndexNow stay as they were.
    if (onlyLawsuitRootChanged(before, after)) return;
    // A document that was not listed and is not now (every save of a draft or a confidential document) has nothing to add to the cache or
    // take out of it. This used to delete a field that was never there, on every save.
    if (!isPublic(before) && !isPublic(after)) return;
    // Still public and changed only in what recordDocumentHistory ignores (read, lastEdited…): the page is the same, so its lastmod stays and
    // IndexNow is not told of an edit that was not one.
    if (isPublic(before) && isPublic(after) && !meaningfulChange(before, after)) return;
  }
  const docId = utf8.decode(event.params.docId);
  // Removed from the cache: a deletion, or (documents only) a document that is no longer public.
  const del = type === 'documents' ? !isPublic(after) : !event.data?.after.exists;
  const writes: Promise<unknown>[] = [db.doc('settings/cache').update(new FieldPath(type, docId), del ? FieldValue.delete() : new Date().valueOf())];
  // The SSR server keeps the search result behind the list on `/` and `/legislation` until this stamp moves, so a law appearing,
  // disappearing or being renamed or recategorised must move it. Editing a law's articles does not change that list, so it does not.
  if (type === 'legislation' && listingChanged(before, after)) {
    writes.push(db.doc(LEGISLATION_LISTING_STAMP.path).set({ [LEGISLATION_LISTING_STAMP.field]: FieldValue.serverTimestamp() }));
  }
  // The MCP server's snapshot of every law and public 公文 lasts until this moves. Everything that gets this far is a change to one of them:
  // any write to a law, and (documents) one that was or is public and changed in more than the bookkeeping fields.
  writes.push(db.doc(PUBLIC_CONTENT_STAMP.path).set({ [PUBLIC_CONTENT_STAMP.field]: FieldValue.serverTimestamp() }));
  // Independent writes: let all of them finish whichever fails, so a failing sitemap cache never leaves a stamp unmoved or the other way round,
  // then raise the first failure for the wrapper to report.
  const failed = (await Promise.allSettled(writes)).find((write): write is PromiseRejectedResult => write.status === 'rejected');
  if (failed) throw failed.reason;
  // Tell IndexNow about newly public/updated URLs (skip deletions / freshly-hidden docs).
  if (!del) {
    await pingIndexNow(type === 'documents' ? `/document/${docId}` : `/legislation/${docId}`);
  }
}

// Everything that follows a write to a document, in ONE function. These were three (the history, the ID cache, the lawsuit threading), each woken
// by every write and each paying its own invocation, so a save cost three and a threading write that fired them again cost three more. The jobs
// are independent: each runs to the end whichever of the others fails, and the first failure is raised for the wrapper to report (the others
// are reported here, since the wrapper only ever sees one).
//
// The name is the history trigger's, kept so that trigger is updated in place rather than deleted and created again: nothing a document is
// edited into while a function is being replaced would be archived.
export const recordDocumentHistory = onDocumentWritten({ ...globalFunctionOptions, document: 'documents/{docId}' }, async (event) => {
  const results = await Promise.allSettled([recordHistory(event), refreshIdCache('documents', event), threadDocument(event)]);
  const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  for (const { reason } of failures.slice(1)) {
    await report(reason, 'firestore', (scope) => scope.setContext('event', { id: event.id, params: event.params, document: event.document }));
  }
  if (failures.length > 0) throw failures[0].reason;
});

export const updateLegislationIdCache = onDocumentWritten({ ...globalFunctionOptions, document: 'legislation/{docId}' }, (event) =>
  refreshIdCache('legislation', event),
);
