import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, type RulesTestContext, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, doc, setDoc, type Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { ROOT_ACCOUNT_UID } from '../../src/ts/shared-utils';

/**
 * Shared plumbing for the Firestore security-rules tests. They run against the Firestore emulator through
 * `yarn test:rules` (firebase emulators:exec …), which exports FIRESTORE_EMULATOR_HOST. The project id is a `demo-`
 * one, so nothing in here can reach a real project.
 *
 * The rules under test are read from the repo's own firestore.rules, so the tests always judge the file that is deployed.
 */
export const PROJECT_ID = 'demo-cksc-law';

const RULES_PATH = fileURLToPath(new URL('../../firestore.rules', import.meta.url));

/** `host:port` (also `[::1]:port`) as the emulator hub exports it. */
function emulatorAddress(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST;
  if (!raw) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set. Run these tests with `yarn test:rules`, which starts the Firestore emulator first.');
  }
  const colon = raw.lastIndexOf(':');
  const host = raw.slice(0, colon).replace(/^\[|\]$/g, '');
  const port = Number(raw.slice(colon + 1));
  if (!host || !Number.isInteger(port)) throw new Error(`Cannot parse FIRESTORE_EMULATOR_HOST="${raw}".`);
  return { host, port };
}

export function createEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8'), ...emulatorAddress() },
  });
}

/**
 * Registers beforeAll/beforeEach/afterAll for the calling test file and returns an accessor for the environment:
 * one emulator connection per file, an empty database before every test, and nothing left behind afterwards.
 */
export function useRulesEnv(): () => RulesTestEnvironment {
  let env: RulesTestEnvironment | undefined;
  beforeAll(async () => {
    env = await createEnv();
    await env.clearFirestore();
  });
  beforeEach(async () => {
    await env?.clearFirestore();
  });
  afterAll(async () => {
    await env?.clearFirestore();
    await env?.cleanup();
  });
  return () => {
    if (!env) throw new Error('The rules test environment is not initialised yet.');
    return env;
  };
}

/**
 * `RulesTestContext.firestore()` is typed as the *compat* Firestore. It is the very same object the modular functions
 * (`doc`, `getDoc`, `query`, `or`, …) accept (they unwrap it), and the app itself uses the modular API, so the tests do too.
 * This one cast is the only place the two types are bridged.
 */
export function db(ctx: RulesTestContext): Firestore {
  return ctx.firestore() as unknown as Firestore;
}

export type TestUser = { uid: string; email: string; roles?: unknown };

/** A signed-in context for `user`: its email, and its roles as the custom claim `roles` (omitted when `roles` is undefined). */
export function asUser(env: RulesTestEnvironment, user: TestUser): RulesTestContext {
  const claims: Record<string, unknown> = { email: user.email };
  if (user.roles !== undefined) claims.roles = user.roles;
  return env.authenticatedContext(user.uid, claims);
}

export function anonymous(env: RulesTestEnvironment): RulesTestContext {
  return env.unauthenticatedContext();
}

export function userWithRoles(name: string, ...roles: string[]): TestUser {
  return { uid: `uid-${name}`, email: `${name}@example.com`, roles };
}

// --- The cast: one user per role the rules mention, plus ordinary members ---
export const chairman = userWithRoles('chairman', 'Chairman');
export const speaker = userWithRoles('speaker', 'Speaker');
export const deputySpeaker = userWithRoles('deputy-speaker', 'DeputySpeaker');
export const judicialChairman = userWithRoles('judicial-chairman', 'JudicialCommitteeChairman');
export const electoralChairman = userWithRoles('electoral-chairman', 'ElectoralCommitteeChairman');
/** A provisioned council member without any special power. */
export const member = userWithRoles('member', 'InfoTechDivision');
/** Owns the documents docData() builds (its email is docData's default authorEmail). Provisioned, but no leadership role. */
export const author = userWithRoles('author', 'StudentCouncilSecretary');
/** Provisioned, with no relation to any document the tests build. */
export const stranger = userWithRoles('stranger', 'FinancialCommittee');
/** Signed in, but no `roles` claim at all (a freshly signed-up account nobody has provisioned). */
export const noRole: TestUser = { uid: 'uid-no-role', email: 'no-role@example.com' };

/** The root account: it is its uid (ROOT_ACCOUNT_UID, spelled in firestore.rules) that the rules know, so it is given no roles claim at all. */
export const root: TestUser = { uid: ROOT_ACCOUNT_UID, email: 'root@example.com' };

/** The four roles that may edit legislation directly, maintain legacy documents and read the mailing list. */
export const LEADERSHIP_ROLES = ['Chairman', 'Speaker', 'DeputySpeaker', 'JudicialCommitteeChairman'] as const;
export const leadership: Record<(typeof LEADERSHIP_ROLES)[number], TestUser> = {
  Chairman: chairman,
  Speaker: speaker,
  DeputySpeaker: deputySpeaker,
  JudicialCommitteeChairman: judicialChairman,
};

// --- Documents ---
export const DOC_PREFIX = '建班議字';
export const DOC_NUMBER = '001';
/** The key a document with the default idPrefix/idNumber must have. */
export const DOC_ID = `${DOC_PREFIX}第${DOC_NUMBER}號`;

export const PAST = Timestamp.fromDate(new Date('2000-01-01T00:00:00Z'));
export const FUTURE = Timestamp.fromDate(new Date('2999-01-01T00:00:00Z'));

export type DocData = Record<string, unknown>;

/**
 * A published, Public document owned by `author@example.com`, keyed DOC_ID. Pass overrides; a key whose value is `undefined`
 * is left out entirely (Firestore refuses undefined, and "field absent" is exactly what several rules distinguish).
 */
export function docData(overrides: DocData = {}): DocData {
  const data: DocData = {
    idPrefix: DOC_PREFIX,
    idNumber: DOC_NUMBER,
    title: 'a document',
    authorEmail: 'author@example.com',
    published: true,
    confidentiality: 'Public',
    ...overrides,
  };
  for (const key of Object.keys(data)) if (data[key] === undefined) delete data[key];
  return data;
}

/** Writes `data` at `path`, bypassing the rules (seeding). */
export async function seed(env: RulesTestEnvironment, path: string, data: DocData): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(db(ctx), path), data);
  });
}

export function seedDocument(env: RulesTestEnvironment, overrides: DocData = {}, id: string = DOC_ID): Promise<void> {
  return seed(env, `documents/${id}`, docData(overrides));
}
