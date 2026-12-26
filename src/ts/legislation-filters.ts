// The law list's two-tier filter: what level of law (憲章, 法律, 命令) and whose (the department). Pure, so that it can be tested.
// '' in either tier means all of it. The search index knows only categories, so the two tiers are turned into the categories they cover.
import { LegislationCategory, LegislationDepartment, LegislationType } from './models.ts';

export interface LawFilter {
  level: string;
  department: string;
}

export const NO_LAW_FILTER: LawFilter = { level: '', department: '' };

function covers({ level, department }: LawFilter, category: LegislationCategory) {
  return (!level || category.type.firebase === level) && (!department || category.department?.firebase === department);
}

// The category keys to search within. An empty list is no filter at all.
export function lawCategoriesFor(filter: LawFilter): string[] {
  if (!filter.level && !filter.department) return [];
  return Object.values(LegislationCategory.VALUES)
    .filter((category) => covers(filter, category))
    .map((category) => category.firebase);
}

// The departments that have a category at this level. 憲章 has none, so its department row is not shown.
export function lawDepartmentsAt(level: string): LegislationDepartment[] {
  return Object.values(LegislationDepartment.VALUES).filter((department) => lawCategoriesFor({ level, department: department.firebase }).length > 0);
}

// Changing the level keeps the department only where that department has something at the new level.
export function withLawLevel(filter: LawFilter, level: string): LawFilter {
  const kept = lawDepartmentsAt(level).some((department) => department.firebase === filter.department);
  return { level: LegislationType.VALUES[level as keyof typeof LegislationType.VALUES] ? level : '', department: kept ? filter.department : '' };
}
