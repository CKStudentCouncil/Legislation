import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { documentPermissions, LEGACY_STEWARD_ROLES } from 'src/ts/document-permissions.ts';
import type { PermissionActor, PermissionSubject } from 'src/ts/document-permissions.ts';
import { DocumentConfidentiality } from 'src/ts/models.ts';
import { ROOT_ACCOUNT_UID } from 'src/ts/shared-utils.ts';

const owner: PermissionActor = { email: 'owner@cksc.tw', roles: [] };
const stranger: PermissionActor = { email: 'stranger@cksc.tw', roles: ['Member'] };

const owned: PermissionSubject = { authorEmail: 'owner@cksc.tw' };
const unowned: PermissionSubject = {};
const legacy: PermissionSubject = { authorEmail: 'legacy' };

describe('documentPermissions', () => {
  it('gives a visitor who is not signed in, or a document that has not loaded, nothing', () => {
    for (const result of [documentPermissions(owned, null), documentPermissions(owned, undefined), documentPermissions(null, owner)]) {
      expect(Object.values(result).every((flag) => flag === false)).toBe(true);
    }
  });

  it('lets the author do everything, including renaming and handing the document on', () => {
    expect(documentPermissions(owned, owner)).toMatchObject({
      isAuthor: true,
      canEdit: true,
      canManageCollaborators: true,
      canDelete: true,
      canOwn: true,
      canRename: true,
    });
  });

  it('lets nobody else claim authorship by email case or by an empty address', () => {
    expect(documentPermissions(owned, { email: 'OWNER@cksc.tw' }).isAuthor).toBe(false);
    expect(documentPermissions({ authorEmail: '' }, { email: '' }).isAuthor).toBe(false);
    expect(documentPermissions({ authorEmail: 'owner@cksc.tw' }, { email: null }).isAuthor).toBe(false);
  });

  it('gives a stranger nothing on an owned document', () => {
    expect(documentPermissions(owned, stranger)).toMatchObject({
      isAuthor: false,
      canEdit: false,
      canManageCollaborators: false,
      canDelete: false,
      canOwn: false,
      canRename: false,
    });
  });

  describe('collaborator tiers', () => {
    it('lets an editor (by email or by role) edit, and nothing more', () => {
      for (const subject of [
        { ...owned, editorEmails: ['stranger@cksc.tw'] },
        { ...owned, editorRoles: ['Member'] },
      ]) {
        expect(documentPermissions(subject, stranger)).toMatchObject({
          isEditorTier: true,
          canEdit: true,
          canManageCollaborators: false,
          canDelete: false,
          canOwn: false,
          canRename: false,
        });
      }
    });

    it('lets a manager (by email or by role) edit, delete and manage collaborators, but not rename or hand the document on', () => {
      for (const subject of [
        { ...owned, managerEmails: ['stranger@cksc.tw'] },
        { ...owned, managerRoles: ['Member'] },
      ]) {
        expect(documentPermissions(subject, stranger)).toMatchObject({
          isManager: true,
          canEdit: true,
          canManageCollaborators: true,
          canDelete: true,
          canOwn: false,
          canRename: false,
        });
      }
    });

    it('does not read a role grant as an email grant, or the reverse', () => {
      expect(documentPermissions({ ...owned, editorEmails: ['Member'] }, stranger).canEdit).toBe(false);
      expect(documentPermissions({ ...owned, editorRoles: ['stranger@cksc.tw'] }, stranger).canEdit).toBe(false);
    });

    it('treats a missing list as empty', () => {
      expect(documentPermissions({ authorEmail: 'owner@cksc.tw', managerEmails: undefined, editorRoles: undefined }, stranger).canEdit).toBe(false);
    });
  });

  describe('an unowned (legacy) document', () => {
    it.each([
      ['no author field', unowned],
      ['the "legacy" marker', legacy],
    ])('is maintained by council leadership, with %s', (_name, subject) => {
      for (const role of LEGACY_STEWARD_ROLES) {
        expect(documentPermissions(subject, { email: 'leader@cksc.tw', roles: [role] })).toMatchObject({
          hasNoAuthor: true,
          isLegacySteward: true,
          canEdit: true,
          canDelete: true,
          canRename: true,
          // A steward is not the owner: they cannot hand the document on or re-permission it.
          canOwn: false,
          canManageCollaborators: false,
        });
      }
    });

    it('is not maintained by someone who holds only another role', () => {
      expect(documentPermissions(unowned, { email: 'member@cksc.tw', roles: ['Member', 'Secretary'] })).toMatchObject({
        hasNoAuthor: true,
        isLegacySteward: false,
        canEdit: false,
        canDelete: false,
        canRename: false,
      });
    });

    it('does not let a leadership role steward a document that has an owner', () => {
      expect(documentPermissions(owned, { email: 'leader@cksc.tw', roles: ['Chairman'] }).isLegacySteward).toBe(false);
      expect(documentPermissions(owned, { email: 'leader@cksc.tw', roles: ['Chairman'] }).canEdit).toBe(false);
    });
  });
});

describe('the root account', () => {
  const root: PermissionActor = { uid: ROOT_ACCOUNT_UID, email: 'root@cksc.tw', roles: [] };
  // What the page hands over: the document as the converter rehydrates it, with `confidentiality` an enum instance.
  const published: PermissionSubject = { authorEmail: 'owner@cksc.tw', published: true, confidentiality: DocumentConfidentiality.Public };

  it('manages a published Public document it did not write and is not listed on: edit, delete, re-permission', () => {
    expect(documentPermissions(published, root)).toMatchObject({
      isAuthor: false,
      isRootSteward: true,
      isManager: true,
      canEdit: true,
      canManageCollaborators: true,
      canDelete: true,
    });
  });

  it('cannot hand the document on or rename it: it is a manager, not the author', () => {
    expect(documentPermissions(published, root)).toMatchObject({ canOwn: false, canRename: false });
  });

  it('manages an unowned published Public document too, without owning it', () => {
    expect(documentPermissions({ ...published, authorEmail: undefined }, root)).toMatchObject({ isRootSteward: true, canEdit: true, canOwn: false });
  });

  it.each([
    ['a draft', { ...published, published: false }],
    ['a document with no published field', { authorEmail: 'owner@cksc.tw', confidentiality: DocumentConfidentiality.Public }],
    ['a Confidential document', { ...published, confidentiality: DocumentConfidentiality.Confidential }],
    ['a document with no confidentiality', { authorEmail: 'owner@cksc.tw', published: true }],
    ['a document whose confidentiality is null', { ...published, confidentiality: null }],
  ])('has no power over %s', (_label, subject) => {
    const result = documentPermissions(subject, root);
    expect(result.isRootSteward).toBe(false);
    expect(Object.values(result).every((flag) => flag === false)).toBe(true);
  });

  it('is named by its uid alone: a lookalike address, every leadership role or a missing uid earns nothing', () => {
    const everyLeadershipRole = [...LEGACY_STEWARD_ROLES];
    for (const actor of [
      { uid: 'someone-else', email: root.email, roles: everyLeadershipRole },
      { email: root.email, roles: everyLeadershipRole },
      { uid: null, email: root.email, roles: everyLeadershipRole },
      { uid: '', email: root.email, roles: everyLeadershipRole },
    ] satisfies PermissionActor[]) {
      expect(documentPermissions(published, actor)).toMatchObject({ isRootSteward: false, canEdit: false, canDelete: false });
    }
  });

  it('is still the author, with everything that brings, of a document it wrote itself', () => {
    expect(documentPermissions({ ...published, authorEmail: root.email }, root)).toMatchObject({ isAuthor: true, canOwn: true, canRename: true });
  });

  // firestore.rules cannot import ROOT_ACCOUNT_UID, so isRootSteward() spells it out; this keeps that copy from drifting.
  it('is the uid firestore.rules name in isRootSteward()', () => {
    const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8').replace(/\/\/.*$/gm, '');
    const body = rules.match(/function isRootSteward\(\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
    const named = [...body.matchAll(/request\.auth\.uid\s*==\s*'([^']+)'/g)].map((match) => match[1]);
    expect(named).toEqual([ROOT_ACCOUNT_UID]);
  });
});

describe('LEGACY_STEWARD_ROLES', () => {
  // isLegacySteward() in firestore.rules spells these roles out; this keeps the UI's copy from drifting from the rule it mirrors.
  it('names the same roles as isLegacySteward() in firestore.rules', () => {
    const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8').replace(/\/\/.*$/gm, '');
    const body = rules.match(/function isLegacySteward\(\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
    const inRules = [...body.matchAll(/hasRole\(\s*'([^']+)'\s*\)/g)].map((match) => match[1]!);
    expect(inRules.length).toBeGreaterThan(0);
    expect([...inRules].sort()).toEqual([...LEGACY_STEWARD_ROLES].sort());
  });
});
