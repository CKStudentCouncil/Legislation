import { describe, expect, it } from 'vitest';
import { withJudicialShare } from 'src/ts/judicial-share.ts';

const ROLE = 'JudicialCommittee';

describe('withJudicialShare', () => {
  it('appends the Judicial Committee to a list that lacks it, without touching the list it was given', () => {
    const roles = ['Speaker'];
    expect(withJudicialShare(roles, true)).toEqual(['Speaker', ROLE]);
    expect(roles).toEqual(['Speaker']);
    expect(withJudicialShare([], true)).toEqual([ROLE]);
    expect(withJudicialShare(undefined, true)).toEqual([ROLE]);
  });

  it('takes the Judicial Committee out of a list that has it, and leaves the other roles in their order', () => {
    const roles = ['Speaker', ROLE, 'Chairman'];
    expect(withJudicialShare(roles, false)).toEqual(['Speaker', 'Chairman']);
    expect(roles).toEqual(['Speaker', ROLE, 'Chairman']);
  });

  it('hands back the very same array when it already says what was asked, so a save with the box as it was does not reorder it', () => {
    const shared = [ROLE, 'Speaker'];
    expect(withJudicialShare(shared, true)).toBe(shared);
    const unshared = ['Speaker'];
    expect(withJudicialShare(unshared, false)).toBe(unshared);
    expect(withJudicialShare(undefined, false)).toBeUndefined();
  });

  it('matches the role exactly: the other committee roles are neither the share nor removed by it', () => {
    expect(withJudicialShare(['JudicialCommitteeMember'], true)).toEqual(['JudicialCommitteeMember', ROLE]);
    expect(withJudicialShare(['JudicialCommitteeMember', ROLE], false)).toEqual(['JudicialCommitteeMember']);
  });
});
