import { describe, expect, it } from 'vitest';
import { callerOf, documentAccess, getActorInfo, isLegacySteward, isPublicDocument } from '../src/access';
import { isEmailShaped } from '../src/email-address';

describe('isLegacySteward (mirrors isLegacySteward() in firestore.rules)', () => {
  const HOUR = 3_600_000;
  const at = (ms: number) => ({ toMillis: () => ms });

  it('is false for a document with an author, whatever the role', () => {
    expect(isLegacySteward({ authorEmail: 'a@x', published: true, confidentiality: 'Public' }, 'c@x', ['Chairman'])).toBe(false);
  });

  it('treats a missing, null or "legacy" authorEmail as no author', () => {
    for (const authorEmail of [undefined, null, 'legacy']) {
      expect(isLegacySteward({ authorEmail, published: true, confidentiality: 'Public' }, null, ['Chairman'])).toBe(true);
    }
    expect(isLegacySteward({ published: true, confidentiality: 'Public' }, null, ['Chairman'])).toBe(true);
    expect(isLegacySteward({ authorEmail: '', published: true, confidentiality: 'Public' }, null, ['Chairman'])).toBe(false);
  });

  it('only Chairman, Speaker, DeputySpeaker and JudicialCommitteeChairman are stewards', () => {
    const doc = { published: true, confidentiality: 'Public' };
    for (const role of ['Chairman', 'Speaker', 'DeputySpeaker', 'JudicialCommitteeChairman']) expect(isLegacySteward(doc, null, [role])).toBe(true);
    for (const role of ['ViceChairman', 'ElectoralCommitteeChairman', 'FinancialCommittee', 'chairman', ''])
      expect(isLegacySteward(doc, null, [role])).toBe(false);
    expect(isLegacySteward(doc, null, [])).toBe(false);
    expect(isLegacySteward(doc, null, ['Nobody', 'Speaker'])).toBe(true);
  });

  it('a steward may maintain a published Public document', () => {
    expect(isLegacySteward({ published: true, confidentiality: 'Public' }, null, ['Speaker'])).toBe(true);
    expect(isLegacySteward({ published: true, confidentiality: 'Secret' }, null, ['Speaker'])).toBe(false);
  });

  // The rules no longer let anyone read an unpublished author-less document just because it is Public, so a steward cannot maintain one either.
  it('a steward may not maintain an unpublished Public document, however it says so', () => {
    expect(isLegacySteward({ published: false, confidentiality: 'Public' }, null, ['Speaker'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Public' }, null, ['Speaker'])).toBe(false);
    expect(isLegacySteward({ published: 'true', confidentiality: 'Public' }, null, ['Speaker'])).toBe(false);
  });

  it('a steward may maintain a published document that has been declassified, not one that is merely dated', () => {
    const now = Date.now();
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, declassifyAt: at(now - HOUR) }, null, ['Chairman'])).toBe(true);
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, declassifyAt: at(now + HOUR) }, null, ['Chairman'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', published: false, declassifyAt: at(now - HOUR) }, null, ['Chairman'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, declassifyAt: null }, null, ['Chairman'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', published: true }, null, ['Chairman'])).toBe(false);
  });

  it('a steward may maintain a published document one of their roles can view', () => {
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, viewers: ['Speaker'] }, null, ['Speaker'])).toBe(true);
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, viewers: ['FinancialCommittee'] }, null, ['Speaker'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, viewers: ['FinancialCommittee'] }, null, ['Speaker', 'FinancialCommittee'])).toBe(true);
  });

  it('a viewers role does not open a draft, as in the rules', () => {
    expect(isLegacySteward({ confidentiality: 'Secret', published: false, viewers: ['Speaker'] }, null, ['Speaker'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', viewers: ['Speaker'] }, null, ['Speaker'])).toBe(false);
  });

  it('a steward may maintain a document that names their email, published or not', () => {
    expect(isLegacySteward({ confidentiality: 'Secret', viewerEmails: ['me@x'] }, 'me@x', ['Speaker'])).toBe(true);
    expect(isLegacySteward({ confidentiality: 'Secret', published: false, viewerEmails: ['me@x'] }, 'me@x', ['Speaker'])).toBe(true);
    expect(isLegacySteward({ confidentiality: 'Secret', viewerEmails: ['me@x'] }, 'other@x', ['Speaker'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', viewerEmails: ['me@x'] }, null, ['Speaker'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', viewerEmails: ['me@x'] }, undefined, ['Speaker'])).toBe(false);
  });

  it('ignores viewers/viewerEmails that are not lists', () => {
    expect(isLegacySteward({ confidentiality: 'Secret', published: true, viewers: 'Speaker' }, null, ['Speaker'])).toBe(false);
    expect(isLegacySteward({ confidentiality: 'Secret', viewerEmails: 'me@x' }, 'me@x', ['Speaker'])).toBe(false);
  });
});

describe('callerOf', () => {
  it('reads the verified email and the roles claim off the request', () => {
    expect(callerOf({ auth: { token: { email: 'a@x', roles: ['Chairman', 'Speaker'] } } })).toEqual({ email: 'a@x', roles: ['Chairman', 'Speaker'] });
  });

  it('is nobody, with no roles, when there is no auth', () => {
    expect(callerOf({})).toEqual({ email: null, roles: [] });
    expect(callerOf({ auth: undefined })).toEqual({ email: null, roles: [] });
  });

  it('counts a roles claim that is not a list as no roles, and a missing email as null', () => {
    expect(callerOf({ auth: { token: { roles: 'Chairman' } } })).toEqual({ email: null, roles: [] });
    expect(callerOf({ auth: { token: { roles: { 0: 'Chairman' } } } })).toEqual({ email: null, roles: [] });
    expect(callerOf({ auth: { token: {} } })).toEqual({ email: null, roles: [] });
  });
});

describe('getActorInfo', () => {
  it('names the caller for the log, with null for what the token lacks', () => {
    const request = { auth: { uid: 'u1', token: { email: 'a@x', name: 'A' } } };
    expect(getActorInfo(request as never)).toEqual({ uid: 'u1', email: 'a@x', name: 'A' });
    expect(getActorInfo({ auth: { uid: 'u2', token: {} } } as never)).toEqual({ uid: 'u2', email: null, name: null });
    expect(getActorInfo({} as never)).toEqual({ uid: null, email: null, name: null });
  });
});

describe('documentAccess', () => {
  const caller = (email: string | null, roles: string[] = []) => ({ email, roles });

  it('is the author only when authorEmail is the caller’s address', () => {
    expect(documentAccess({ authorEmail: 'a@x' }, caller('a@x')).isAuthor).toBe(true);
    expect(documentAccess({ authorEmail: 'a@x' }, caller('b@x')).isAuthor).toBe(false);
    expect(documentAccess({ authorEmail: 'a@x' }, caller(null)).isAuthor).toBe(false);
    expect(documentAccess({}, caller(null)).isAuthor).toBe(false);
    expect(documentAccess({ authorEmail: '' }, caller('')).isAuthor).toBe(false);
  });

  it('is a manager by address or by role, and a manager is also in the editor tier', () => {
    const byEmail = documentAccess({ managerEmails: ['m@x'] }, caller('m@x'));
    expect(byEmail).toEqual({ isAuthor: false, isManager: true, isEditor: true });
    const byRole = documentAccess({ managerRoles: ['Speaker'] }, caller('z@x', ['Speaker']));
    expect(byRole).toEqual({ isAuthor: false, isManager: true, isEditor: true });
  });

  it('is an editor, not a manager, by an editor address or role', () => {
    expect(documentAccess({ editorEmails: ['e@x'] }, caller('e@x'))).toEqual({ isAuthor: false, isManager: false, isEditor: true });
    expect(documentAccess({ editorRoles: ['Speaker'] }, caller('z@x', ['Speaker']))).toEqual({ isAuthor: false, isManager: false, isEditor: true });
  });

  it('grants nothing to a caller that no list names, or that has no email for an address list', () => {
    const doc = { authorEmail: 'a@x', managerEmails: ['m@x'], editorEmails: ['e@x'], managerRoles: ['Speaker'], editorRoles: ['Chairman'] };
    expect(documentAccess(doc, caller('z@x', ['Nobody']))).toEqual({ isAuthor: false, isManager: false, isEditor: false });
    expect(documentAccess(doc, caller(null))).toEqual({ isAuthor: false, isManager: false, isEditor: false });
  });

  it('ignores lists that are not lists', () => {
    const doc = { managerEmails: 'm@x', editorEmails: 'e@x', managerRoles: 'Speaker', editorRoles: 'Speaker' };
    expect(documentAccess(doc, caller('m@x', ['Speaker']))).toEqual({ isAuthor: false, isManager: false, isEditor: false });
  });

  it('does not make a viewer an editor', () => {
    expect(documentAccess({ viewerEmails: ['v@x'], viewers: ['Speaker'] }, caller('v@x', ['Speaker'])).isEditor).toBe(false);
  });
});

describe('isPublicDocument', () => {
  it('is published and Public, and nothing else', () => {
    expect(isPublicDocument({ published: true, confidentiality: 'Public' })).toBe(true);
    expect(isPublicDocument({ published: false, confidentiality: 'Public' })).toBe(false);
    expect(isPublicDocument({ published: true, confidentiality: 'Confidential' })).toBe(false);
    expect(isPublicDocument({ confidentiality: 'Public' })).toBe(false);
    expect(isPublicDocument({})).toBe(false);
    expect(isPublicDocument(undefined)).toBe(false);
  });
});

describe('isEmailShaped', () => {
  it('accepts an ordinary address', () => {
    for (const address of ['a@b.co', 'first.last@school.edu.tw', 'a+tag@x.y']) expect(isEmailShaped(address)).toBe(true);
  });

  it('refuses whitespace, a missing or repeated @, an empty local part, and a domain without a dot inside it', () => {
    for (const address of ['', 'plain', 'a@b', 'a@@b.co', 'a@b@c.co', '@b.co', 'a b@c.co', 'a@b.co ', 'a@.co', 'a@b.', 'a@.']) {
      expect(isEmailShaped(address)).toBe(false);
    }
  });

  it('answers in linear time on the input that makes the equivalent regex backtrack quadratically', () => {
    const hostile = 'a@' + '.'.repeat(200_000) + '@';
    const started = Date.now();
    expect(isEmailShaped(hostile)).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
