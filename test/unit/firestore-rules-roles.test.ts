import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DocumentConfidentiality, DocumentSpecificIdentity, LegislationCategory } from 'src/ts/models.ts';

/**
 * firestore.rules spells role names as string literals, and nothing ties them to the enum class they come from
 * (DocumentSpecificIdentity.firebase). A typo, or a role renamed in models.ts, would not fail anywhere: the rule would just
 * never match, and a leader would silently lose a power. This pure test (no emulator) cross-checks every literal.
 */
const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');

/** The rules without their `//` comments, which mention role names in prose. */
const code = rules.replace(/\/\/.*$/gm, '');

function unique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function roleLiterals(): string[] {
  const found: string[] = [];
  // hasRole('Chairman')
  for (const m of code.matchAll(/hasRole\(\s*'([^']+)'\s*\)/g)) found.push(m[1] ?? '');
  // 'Chairman' in request.auth.token.roles
  for (const m of code.matchAll(/'([^']+)'\s+in\s+request\.auth\.token\.roles\b/g)) found.push(m[1] ?? '');
  // request.auth.token.roles.hasAny(['A', 'B']) / hasAll / hasOnly, and the reverse, ['A', 'B'].hasAny(request.auth.token.roles)
  for (const m of code.matchAll(/request\.auth\.token\.roles\.has(?:Any|All|Only)\(\s*\[([^\]]*)\]\s*\)/g)) {
    for (const lit of (m[1] ?? '').matchAll(/'([^']+)'/g)) found.push(lit[1] ?? '');
  }
  for (const m of code.matchAll(/\[([^\]]*)\]\.has(?:Any|All|Only)\(\s*request\.auth\.token\.roles\s*\)/g)) {
    for (const lit of (m[1] ?? '').matchAll(/'([^']+)'/g)) found.push(lit[1] ?? '');
  }
  return unique(found.filter(Boolean));
}

describe('firestore.rules role literals', () => {
  const roles = roleLiterals();

  it('finds the roles the rules are known to use (so a broken regex cannot make the next test vacuous)', () => {
    expect(roles).toEqual(
      expect.arrayContaining(['Chairman', 'DeputySpeaker', 'ElectoralCommitteeChairman', 'JudicialCommitteeChairman', 'Speaker']),
    );
    expect(roles.length).toBeGreaterThanOrEqual(5);
  });

  it.each(roles)("treats '%s' as a key of DocumentSpecificIdentity.VALUES", (role) => {
    expect(Object.keys(DocumentSpecificIdentity.VALUES)).toContain(role);
  });

  it.each(roles)("treats '%s' as the `firebase` string of the instance registered under that key", (role) => {
    expect(DocumentSpecificIdentity.VALUES[role]?.firebase).toBe(role);
  });
});

describe('firestore.rules other enum literals', () => {
  it("uses only confidentiality values that DocumentConfidentiality knows (the 'Public' the list queries depend on)", () => {
    const values = unique([...code.matchAll(/confidentiality\s*==\s*'([^']+)'/g)].map((m) => m[1] ?? ''));
    expect(values).toContain('Public');
    for (const value of values) expect(Object.keys(DocumentConfidentiality.VALUES)).toContain(value);
  });

  it('uses only amendment categories that LegislationCategory knows', () => {
    const categories = unique([...code.matchAll(/category\s*[!=]=\s*'([^']+)'/g)].map((m) => m[1] ?? ''));
    expect(categories).toEqual(expect.arrayContaining(['JudicialCommitteeOrder', 'StudentCouncilOrder', 'VotingCommitteeOrder']));
    for (const category of categories) expect(Object.keys(LegislationCategory.VALUES)).toContain(category);
  });
});
