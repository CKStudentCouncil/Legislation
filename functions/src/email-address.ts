/**
 * Whether `address` looks like an email address: no whitespace, exactly one '@', a non-empty local part, and a '.' in the domain with a
 * character on each side of it.
 *
 * The same test as /^[^\s@]+@[^\s@]+\.[^\s@]+$/, in linear time: that regex's `[^\s@]` also matches '.', so it backtracks quadratically on
 * input like 'a@' + '.'.repeat(n) + '@', and these strings come from a document author's own grant lists.
 */
export function isEmailShaped(address: string): boolean {
  const at = address.indexOf('@');
  return at > 0 && at === address.lastIndexOf('@') && !/\s/.test(address) && address.slice(at + 2, -1).includes('.');
}
