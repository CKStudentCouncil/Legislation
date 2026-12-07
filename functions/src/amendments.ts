/* eslint-disable @typescript-eslint/no-explicit-any */
import { Timestamp } from 'firebase-admin/firestore';
import { auth, db } from './firebase';
import { HttpsError } from 'firebase-functions/https';
import { onCall } from './sentry';
import { globalFunctionOptions } from './options';
import * as logger from 'firebase-functions/logger';
import type { SendMailOptions } from 'nodemailer';
import { DocumentSpecificIdentity } from '../../src/ts/models';
import type { LegislationContent } from '../../src/ts/models';
import { generateHistoryContentId } from '../../src/ts/shared-utils';
import { getApproverRoleForCategory, parseAmendmentContent, toFirebaseContent } from './amendment-parse';
import { amendmentNotificationMail } from './mail/amendment-notification';
import { amendmentResolvedMail } from './mail/amendment-resolved';
import { MAIL_FROM, mailTransport } from './mail/transport';

export const submitAmendmentRequest = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'Must be authenticated to submit an amendment.');
  }

  const data = request.data;
  if (!data.legislationId || !data.amendmentType || (!data.partialContent && !data.fullContent)) {
    throw new HttpsError('invalid-argument', 'Missing amendment data.');
  }

  const legislationSnap = await db.collection('legislation').doc(data.legislationId).get();
  if (!legislationSnap.exists) {
    throw new HttpsError('not-found', 'Legislation not found.');
  }
  const legislation = legislationSnap.data()!;

  // Nothing the petitioner sends is stored as sent: the request is rebuilt from validated fields, with the current text taken from the live law.
  const amendment = parseAmendmentContent(data, legislation.content || [], false);

  // Retrieve user details from auth token
  const petitionerName = request.auth.token.name || request.auth.token.email || 'Unknown User';
  const petitionerEmail = request.auth.token.email || undefined;
  const petitionerUid = request.auth.uid;

  // Create request document
  const requestRef = db.collection('amendmentRequests').doc();
  const requestData = {
    legislationId: data.legislationId,
    legislationName: legislation.name,
    categoryId: legislation.category,
    amendmentType: amendment.amendmentType,
    partialContent: amendment.partialContent,
    fullContent: amendment.fullContent,
    petitionerName,
    petitionerEmail,
    petitionerUid,
    status: 'pending',
    createdAt: Timestamp.now(),
  };
  await requestRef.set(requestData);

  // Find approver emails
  const requiredRole = getApproverRoleForCategory(legislation.category);
  const users = await auth.listUsers();
  const approverEmails: string[] = [];

  for (const user of users.users) {
    if (user.email && user.customClaims?.roles?.includes(requiredRole)) {
      approverEmails.push(user.email);
    }
  }

  // Send Notification Email
  if (approverEmails.length > 0) {
    const reviewUrl = `https://law.cksc.tw/manage/amendments/${requestRef.id}`;

    const reviewerTitle = DocumentSpecificIdentity.VALUES[requiredRole].translation;

    const mailOptions: SendMailOptions = {
      from: MAIL_FROM,
      to: approverEmails,
      subject: `[草案審查請求] ${legislation.name}`,
      html: amendmentNotificationMail(legislation.name, requestData.petitionerName, requestData.petitionerEmail, reviewUrl, reviewerTitle),
    };
    await mailTransport.sendMail(mailOptions);
  } else {
    logger.warn(`No approvers found with role ${requiredRole} for ${legislation.name}`);
  }

  return { success: true, id: requestRef.id };
});

export const resolveAmendmentRequest = onCall(globalFunctionOptions, async (request) => {
  if (request.auth == null) {
    throw new HttpsError('unauthenticated', 'Must be authenticated');
  }

  const { requestId, action, resolutionReason } = request.data;
  if (!requestId || (action !== 'approve' && action !== 'reject')) {
    throw new HttpsError('invalid-argument', 'Invalid request parameters');
  }

  const requestRef = db.collection('amendmentRequests').doc(requestId);

  // Start transaction
  const result = await db.runTransaction(async (transaction) => {
    const reqSnap = await transaction.get(requestRef);
    if (!reqSnap.exists) throw new HttpsError('not-found', 'Request not found');
    const reqData = reqSnap.data()!;

    // Check permissions
    const requiredRole = getApproverRoleForCategory(reqData.categoryId);
    const userRoles = (request.auth?.token?.roles as string[]) || [];
    if (!userRoles.includes(requiredRole)) {
      throw new HttpsError('permission-denied', `Requires ${requiredRole} role`);
    }

    const legislationRef = db.collection('legislation').doc(reqData.legislationId);
    const legislationSnap = await transaction.get(legislationRef);
    if (!legislationSnap.exists) throw new HttpsError('not-found', 'Target legislation not found');
    const legislationData = legislationSnap.data()!;

    if (action === 'reject') {
      transaction.delete(requestRef);
      return { status: 'rejected', reqData };
    }

    // Processing approval. The stored request is validated again, so a request stored before these checks existed is covered too, and
    // it is refused if a targeted live clause is no longer the one the reviewer was shown (the approver can still reject it).
    const amendment = parseAmendmentContent(reqData, legislationData.content || [], true);
    let newContent: LegislationContent[];

    if (amendment.amendmentType === 'full') {
      newContent = amendment.fullContent.map((c: any, i: number) => toFirebaseContent(c, i));
    } else {
      newContent = JSON.parse(JSON.stringify(legislationData.content || [])) as LegislationContent[];

      for (const change of amendment.partialContent) {
        if (change.status === 'added') {
          newContent.push(change.current); // Fallback append
        } else if (change.status === 'deleted') {
          const targetIndex = newContent.findIndex((c: any) => c.index === change.originalContent.index);
          if (targetIndex !== -1) {
            newContent[targetIndex].deleted = true;
          }
        } else if (change.status === 'modified') {
          const targetIndex = newContent.findIndex((c: any) => c.index === change.originalContent.index);
          if (targetIndex !== -1) {
            newContent[targetIndex] = { ...newContent[targetIndex], ...change.current };
          }
        }
      }

      // Re-index everything sequentially to maintain structure
      newContent = newContent.map((c: any, i: number) => toFirebaseContent(c, i));
    }

    const { historySummary, documentId } = request.data;
    const now = Timestamp.now();

    if (!documentId) {
      throw new HttpsError('invalid-argument', 'Missing documentId for publication order.');
    }

    const finalDocumentId = documentId;

    // Document already exists (drafted by user). We just publish it.
    const orderDocRef = db.collection('documents').doc(documentId);
    const orderDocSnap = await transaction.get(orderDocRef);
    if (!orderDocSnap.exists) {
      throw new HttpsError('not-found', 'Publication order document not found.');
    }

    const orderDocData = orderDocSnap.data()!;
    if (orderDocData.authorEmail !== request.auth?.token?.email) {
      throw new HttpsError('permission-denied', 'Cannot publish a document authored by a different user.');
    }

    transaction.update(orderDocRef, {
      published: true,
      publishedAt: now,
    });

    // Update Legislation history and content
    const existingIds = (legislationData.history || []).map((h: any) => h.contentId).filter((cid: string) => !!cid);
    const contentId = generateHistoryContentId(now.toDate(), existingIds);

    const historyDocRef = db.collection('legislation').doc(reqData.legislationId).collection('historyContent').doc(contentId);
    transaction.set(historyDocRef, {
      content: newContent,
    });

    const historyArray = legislationData.history || [];
    const newHistoryEntry: any = {
      brief: historySummary || '法規修正',
      amendedAt: now,
      link: `https://law.cksc.tw/document/${finalDocumentId}`,
      contentId: contentId,
    };
    if (reqData.amendmentType === 'full') {
      newHistoryEntry.totalAmendment = true;
    }
    historyArray.push(newHistoryEntry);

    transaction.update(legislationRef, {
      content: newContent,
      history: historyArray,
    });

    transaction.delete(requestRef);

    return { status: 'approved', reqData, documentId: finalDocumentId };
  });

  // Post transaction email dispatch
  const { reqData } = result;
  if (reqData.petitionerEmail) {
    const docUrl = result.documentId ? `https://law.cksc.tw/document/${encodeURIComponent(result.documentId)}` : undefined;
    const legUrl = `https://law.cksc.tw/legislation/${reqData.legislationId}`;
    const mailOptions: SendMailOptions = {
      from: MAIL_FROM,
      to: reqData.petitionerEmail,
      subject: `[草案審查結果] ${reqData.legislationName}`,
      html: amendmentResolvedMail(
        reqData.legislationName,
        reqData.petitionerName,
        result.status as 'approved' | 'rejected',
        resolutionReason,
        docUrl,
        legUrl,
      ),
    };
    await mailTransport.sendMail(mailOptions).catch((e) => logger.error('Failed to send petitioner email', e));
  }

  // Note: publishDocument function manually handles `published=true` downstream triggers,
  // currently we just created the doc in DB. The sitemap is refreshed by the ID-cache trigger when the document publishes.

  return { success: true, result };
});
