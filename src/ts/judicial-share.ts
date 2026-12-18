import { JUDICIAL_COMMITTEE_SHARE_ROLE } from 'src/ts/models.ts';

// The editorRoles a 公文 is written with once DocumentDialog's 提供評議委員會共編權限 has been settled: the Judicial Committee in when `share`, out
// when not. The array it was given comes back untouched (the same one, in the same order) when it already says so, so saving a document with
// the box left as it was is not an edit; otherwise a new array, since the old one may still be the stored document's. Pure, so it is tested.
export function withJudicialShare(roles: readonly string[] | undefined, share: boolean): readonly string[] | undefined {
  const shared = (roles ?? []).includes(JUDICIAL_COMMITTEE_SHARE_ROLE);
  if (shared === share) return roles;
  return share ? [...(roles ?? []), JUDICIAL_COMMITTEE_SHARE_ROLE] : (roles ?? []).filter((r) => r !== JUDICIAL_COMMITTEE_SHARE_ROLE);
}
