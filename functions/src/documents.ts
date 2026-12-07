// 公文 actions that need the Admin SDK: publishing one (mail + calendar invite), telling new collaborators, allocating a 字號, and the
// one-off backfill of `publishedAt`.
import ical, { ICalCalendarMethod } from 'ical-generator';
import type { SendMailOptions } from 'nodemailer';
import { HttpsError } from 'firebase-functions/https';
import * as logger from 'firebase-functions/logger';
import { callerOf, documentAccess, getActorInfo, isLegacySteward } from './access';
import { checkRole } from './auth';
import { isEmailShaped } from './email-address';
import { auth, db } from './firebase';
import { accessGrantedMail } from './mail/access-granted';
import { newDocMail } from './mail/new-doc';
import { newMeetingNotice } from './mail/new-meeting-notice';
import { MAIL_FROM, mailTransport } from './mail/transport';
import { globalFunctionOptions } from './options';
import { onCall } from './sentry';
import { DocumentSpecificIdentity, DocumentType } from '../../src/ts/models';
import { convertToChineseDay, getCurrentReign } from '../../src/ts/shared-utils';

export const publishDocument = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'The function must be called while authenticated.');
  }
  const docId = request.data.docId as string;
  const doc = (await db.collection('documents').doc(docId).get()).data();
  if (!doc) {
    throw new HttpsError('not-found', 'Document not found.');
  }

  // Only someone who can edit the document may trigger its publication notifications, to prevent
  // unauthenticated callers from spamming recipients with arbitrary documents' emails.
  const caller = callerOf(request);
  const access = documentAccess(doc, caller);
  const canPublish = access.isAuthor || access.isEditor || isLegacySteward(doc, caller.email, caller.roles);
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
  const users = await auth.listUsers();
  for (const user of users.users) {
    if (user.email == null) continue;
    const roles = (user.customClaims?.roles as string[] | undefined) ?? [];
    if (roles.includes(doc.fromSpecific)) senderMail = user.email;
    if (roles.some(toChecker)) recipientsEmail.push(user.email);
    if (roles.some(ccChecker)) ccEmail.push(user.email);
  }
  // Check mailing list
  const mailingList = (await db.collection('settings').doc('mailingList').get()).data();
  if (mailingList) {
    for (const entry of mailingList.main) {
      if (entry.roles.some(toChecker)) recipientsEmail.push(entry.email);
      if (entry.roles.some(ccChecker)) ccEmail.push(entry.email);
    }
  }
  const mailOptions = {
    from: MAIL_FROM,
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
  const access = documentAccess(doc, callerOf(request));
  if (!(access.isAuthor || access.isManager)) {
    throw new HttpsError('permission-denied', 'Not authorized to send access notifications for this document.');
  }

  // Restrict recipients to addresses actually granted access on the document, so a caller can't
  // use this endpoint to email arbitrary addresses.
  const granted = new Set<string>([
    ...((doc.viewerEmails as string[] | undefined) ?? []),
    ...((doc.editorEmails as string[] | undefined) ?? []),
    ...((doc.managerEmails as string[] | undefined) ?? []),
  ]);
  const grantedTargets = Array.from(new Set(emails as string[])).filter((e) => typeof e === 'string' && granted.has(e) && isEmailShaped(e));
  // The grant lists are written by the document's author, so an address being listed there says
  // nothing about whom it belongs to. Also require every recipient to be an existing Firebase Auth
  // account - the check the collaborators dialog makes via lookupUsersByEmail before it offers an
  // address, and which is only enforced client-side - so the council mailbox can only ever write to
  // people who already have an account. (At most 50 addresses here, within getUsers' 100 limit.)
  const accountEmails = new Set<string>();
  if (grantedTargets.length > 0) {
    const found = await auth.getUsers(grantedTargets.map((e) => ({ email: e.toLowerCase() })));
    for (const user of found.users) {
      if (user.email) accountEmails.add(user.email.toLowerCase());
    }
  }
  const targets = grantedTargets.filter((e) => accountEmails.has(e.toLowerCase()));
  if (targets.length === 0) {
    return { success: false, error: 'No notifiable grantees.' };
  }

  await mailTransport.sendMail({
    from: MAIL_FROM,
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
