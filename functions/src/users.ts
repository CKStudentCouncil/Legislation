// Account administration: who has which role, and which addresses have an account. Roles are the custom claims of Firebase Auth users.
import type { UserRecord } from 'firebase-admin/auth';
import { HttpsError } from 'firebase-functions/https';
import * as logger from 'firebase-functions/logger';
import { getActorInfo } from './access';
import { addUserWithRole, checkRole, editUserClaims } from './auth';
import { isEmailShaped } from './email-address';
import { auth } from './firebase';
import { globalFunctionOptions } from './options';
// Trigger wrappers, not the raw firebase-functions ones: same signatures, plus Sentry reporting of anything a handler throws. See ./sentry.
import { onCall } from './sentry';
import type { User } from '../../src/ts/models';

const ACCOUNT_MANAGER_ROLES = ['Chairman', 'Speaker', 'JudicialCommitteeChairman'];

function getUserLogInfo(user: UserRecord) {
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
  const targetUser = await auth.getUser(request.data.uid);
  await auth.deleteUser(request.data.uid);
  logger.info('User deleted', {
    actor: getActorInfo(request),
    target: getUserLogInfo(targetUser),
  });
  return { success: true };
});

export const editUser = onCall(globalFunctionOptions, async (request) => {
  await checkRole(request, ACCOUNT_MANAGER_ROLES);
  const actor = getActorInfo(request);
  const beforeUser = await auth.getUser(request.data.uid);
  logger.info('User edited, before:', {
    actor,
    target: getUserLogInfo(beforeUser),
    updatedClaims: request.data.claims ?? {},
  });
  await editUserClaims(request.data.uid, request.data.claims);
  const afterUser = await auth.getUser(request.data.uid);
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
  const users = await auth.listUsers();
  return users.users.map((user) => {
    return {
      uid: user.uid,
      email: user.email,
      roles: user.customClaims?.roles,
      name: user.displayName,
    };
  });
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
        .filter(isEmailShaped),
    ),
  );
  const users: Record<string, { exists: boolean; displayName: string | null; photoURL: string | null }> = {};
  for (const e of emails) users[e] = { exists: false, displayName: null, photoURL: null };
  if (emails.length === 0) return { users };
  const found = await auth.getUsers(emails.map((email) => ({ email })));
  for (const user of found.users) {
    const key = user.email?.toLowerCase();
    if (key && key in users) {
      users[key] = { exists: true, displayName: user.displayName ?? null, photoURL: user.photoURL ?? null };
    }
  }
  return { users };
});
