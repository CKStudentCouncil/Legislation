import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { documentPermissions, LEGACY_STEWARD_ROLES } from 'src/ts/document-permissions.ts';
import type { PermissionActor, PermissionSubject } from 'src/ts/document-permissions.ts';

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
