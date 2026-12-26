import { describe, expect, it } from 'vitest';
import {
  ContentType,
  DocumentConfidentiality,
  DocumentGeneralIdentity,
  DocumentSpecificIdentity,
  DocumentType,
  LegislationCategory,
  LegislationDepartment,
  LegislationType,
} from 'src/ts/models.ts';
import { icon } from 'src/ts/icons.ts';

// The "enum class" idiom (CLAUDE.md): each member is a static instance, and `VALUES` maps the string that is stored in Firestore back to it. A member
// that is missing from `VALUES` reads back as `undefined` and breaks rendering, which is the most common foot-gun in the codebase. These tests make
// that mistake impossible to merge by accident.
interface EnumClass {
  VALUES: Record<string, { firebase: string; icon?: string }>;
}
const ENUMS: Record<string, EnumClass> = {
  ContentType,
  DocumentConfidentiality,
  DocumentGeneralIdentity,
  DocumentSpecificIdentity,
  DocumentType,
  LegislationCategory,
  LegislationDepartment,
  LegislationType,
};

// Members that are deliberately (or at least knowingly) not registered. Keep this list EMPTY unless a member is intentionally unreachable from
// Firestore, and say why next to each entry.
const KNOWN_UNREGISTERED: Record<string, readonly string[]> = {
  // Defined in models.ts and referenced nowhere else; its label (高等法庭) duplicates SuperiorCourt's. A document saved with this sender would read back
  // as `undefined`. Whether to register or delete it needs a look at the production data first, so it is pinned here rather than changed. (If you
  // register it, this test tells you to delete this entry.)
  DocumentSpecificIdentity: ['HighCourt'],
};

function members(cls: object): [string, { firebase: string; icon?: string }][] {
  return Object.entries(cls).filter(([name, value]) => name !== 'VALUES' && value instanceof (cls as new () => object)) as [
    string,
    { firebase: string; icon?: string },
  ][];
}

describe.each(Object.entries(ENUMS))('%s', (name, cls) => {
  const all = members(cls);
  const skipped = KNOWN_UNREGISTERED[name] ?? [];

  it('has members', () => {
    expect(all.length).toBeGreaterThan(0);
  });

  it('registers every member in VALUES under its own firebase key', () => {
    const missing = all
      .filter(([member, instance]) => !skipped.includes(member) && cls.VALUES[instance.firebase] !== instance)
      .map(([member]) => member);
    expect(missing).toEqual([]);
  });

  it('names each static member after the firebase key it stores', () => {
    const mismatched = all
      .filter(([member, instance]) => member !== instance.firebase)
      .map(([member, instance]) => `${member} -> ${instance.firebase}`);
    expect(mismatched).toEqual([]);
  });

  it('has unique firebase keys', () => {
    const keys = all.map(([, instance]) => instance.firebase);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has nothing in VALUES that is not a member of the class', () => {
    const memberSet = new Set(all.map(([, instance]) => instance));
    const strangers = Object.entries(cls.VALUES)
      .filter(([key, instance]) => !memberSet.has(instance) || instance.firebase !== key)
      .map(([key]) => key);
    expect(strangers).toEqual([]);
  });

  it('keeps the known-unregistered list honest', () => {
    // An entry must exist and really be unregistered; once it is fixed the entry has to go.
    for (const member of skipped) {
      const found = all.find(([m]) => m === member);
      expect(found, `${name}.${member} no longer exists: remove it from KNOWN_UNREGISTERED`).toBeDefined();
      expect(cls.VALUES[found![1].firebase], `${name}.${member} is registered now: remove it from KNOWN_UNREGISTERED`).toBeUndefined();
    }
  });

  it('only uses icons that ts/icons.ts can turn into SVG', () => {
    // icon() passes an unknown ligature name through unchanged, and QIcon would then print the word instead of a glyph.
    const unmapped = all.filter(([, instance]) => instance.icon !== undefined && icon(instance.icon) === instance.icon).map(([member]) => member);
    expect(unmapped).toEqual([]);
  });
});

describe('looking a stored key up', () => {
  it('returns the very instance the app compares against', () => {
    expect(DocumentSpecificIdentity.VALUES['Chairman']).toBe(DocumentSpecificIdentity.Chairman);
    expect(DocumentType.VALUES['CourtReviewReport1']).toBe(DocumentType.CourtReviewReport1);
    expect(LegislationCategory.VALUES['StudentCouncilOrder']).toBe(LegislationCategory.StudentCouncilOrder);
  });

  it('does not know a retired or unknown key', () => {
    expect(DocumentSpecificIdentity.VALUES['SpecialCommittee']).toBeUndefined();
    expect(DocumentSpecificIdentity.VALUES['NoSuchRole']).toBeUndefined();
  });
});
