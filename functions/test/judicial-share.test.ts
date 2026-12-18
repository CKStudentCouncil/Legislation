import { describe, expect, it } from 'vitest';
import { onlyJudicialShareChanged } from '../src/judicial-share';
import { JUDICIAL_COMMITTEE_SHARE_ROLE as ROLE } from '../../src/ts/models';

describe('onlyJudicialShareChanged', () => {
  it('is true when the share role was appended to editorRoles and nothing else moved', () => {
    expect(onlyJudicialShareChanged({ a: 1 }, { a: 1, editorRoles: [ROLE] })).toBe(true);
    expect(onlyJudicialShareChanged({ a: 1, editorRoles: [] }, { a: 1, editorRoles: [ROLE] })).toBe(true);
    expect(onlyJudicialShareChanged({ a: 1, editorRoles: ['Speaker'] }, { a: 1, editorRoles: ['Speaker', ROLE] })).toBe(true);
  });

  it('is false when anything else changed with it, lastEditedAt included (an edit through the dialog, not the share prompt)', () => {
    expect(onlyJudicialShareChanged({ a: 1 }, { a: 2, editorRoles: [ROLE] })).toBe(false);
    expect(onlyJudicialShareChanged({ a: 1 }, { a: 1, b: 2, editorRoles: [ROLE] })).toBe(false);
    expect(onlyJudicialShareChanged({ a: 1, lastEditedAt: 1 }, { a: 1, lastEditedAt: 2, editorRoles: [ROLE] })).toBe(false);
  });

  it('is false when the role was already there, was removed, or editorRoles changed in some other way', () => {
    expect(onlyJudicialShareChanged({ editorRoles: [ROLE] }, { editorRoles: [ROLE] })).toBe(false);
    expect(onlyJudicialShareChanged({ editorRoles: [ROLE] }, {})).toBe(false);
    expect(onlyJudicialShareChanged({ editorRoles: [ROLE] }, { editorRoles: [ROLE, 'Speaker'] })).toBe(false);
    expect(onlyJudicialShareChanged({ editorRoles: ['Speaker'] }, { editorRoles: [ROLE] })).toBe(false);
    expect(onlyJudicialShareChanged({ editorRoles: ['Speaker'] }, { editorRoles: [ROLE, 'Speaker'] })).toBe(false);
  });

  it('is false for a creation or a deletion', () => {
    expect(onlyJudicialShareChanged(undefined, { editorRoles: [ROLE] })).toBe(false);
    expect(onlyJudicialShareChanged({ a: 1 }, undefined)).toBe(false);
  });

  it('does not take a different role for the share role', () => {
    expect(onlyJudicialShareChanged({ a: 1 }, { a: 1, editorRoles: ['JudicialCommitteeMember'] })).toBe(false);
  });
});
