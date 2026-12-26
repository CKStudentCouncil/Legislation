import { describe, expect, it } from 'vitest';
import { lawCategoriesFor, lawDepartmentsAt, NO_LAW_FILTER, withLawLevel } from 'src/ts/legislation-filters.ts';
import { LegislationCategory, LegislationDepartment, LegislationType } from 'src/ts/models.ts';

const departmentsAt = (level: string) => lawDepartmentsAt(level).map((department) => department.firebase);

describe('the law list filter', () => {
  it('filters by nothing when both tiers are 全部', () => {
    expect(lawCategoriesFor(NO_LAW_FILTER)).toEqual([]);
  });

  it('covers every category of a level', () => {
    expect(lawCategoriesFor({ level: 'Constitution', department: '' })).toEqual(['Constitution']);
    expect(lawCategoriesFor({ level: 'Order', department: '' })).toEqual([
      'ExecutiveOrder',
      'StudentCouncilOrder',
      'JudicialCommitteeOrder',
      'VotingCommitteeOrder',
    ]);
  });

  it('covers both the laws and the orders of a department', () => {
    expect(lawCategoriesFor({ level: '', department: 'Executive' })).toEqual(['ExecutiveDepartment', 'ExecutiveOrder']);
  });

  it('narrows to one category when both tiers are set', () => {
    expect(lawCategoriesFor({ level: 'Order', department: 'StudentCouncil' })).toEqual(['StudentCouncilOrder']);
  });

  it('gives every category but the constitution a department, so that none is lost from the second tier', () => {
    const without = Object.values(LegislationCategory.VALUES).filter((category) => !category.department);
    expect(without).toEqual([LegislationCategory.Constitution]);
  });

  it('offers only the departments that have something at the level', () => {
    expect(departmentsAt('')).toEqual(Object.keys(LegislationDepartment.VALUES));
    expect(departmentsAt('Law')).not.toContain('VotingCommittee');
    expect(departmentsAt('Order')).not.toContain('Chairman');
    expect(departmentsAt(LegislationType.Constitution.firebase)).toEqual([]);
  });

  it('keeps the department across levels only where it exists', () => {
    expect(withLawLevel({ level: '', department: 'Executive' }, 'Order')).toEqual({ level: 'Order', department: 'Executive' });
    expect(withLawLevel({ level: 'Order', department: 'VotingCommittee' }, 'Law')).toEqual({ level: 'Law', department: '' });
    expect(withLawLevel({ level: 'Law', department: 'Chairman' }, 'Constitution')).toEqual({ level: 'Constitution', department: '' });
  });
});
