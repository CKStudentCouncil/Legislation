import sanitize from 'sanitize-html';

const sanitizeDefaults = (
  sanitize as unknown as {
    defaults: { allowedTags: string[]; allowedAttributes: Record<string, string[]> };
  }
).defaults;

/**
 * Synchronously sanitize user-authored HTML for safe rendering via v-html.
 *
 * Kept in a dedicated module that *statically* imports sanitize-html (rather than
 * the async dynamic import that used to live in utils.ts) so the sanitization runs
 * during the synchronous SSR render pass — otherwise the document body is empty in
 * the server-rendered HTML (see SafeHtml.vue). This module is only imported by
 * SafeHtml, so sanitize-html stays code-split with the lazy /document route chunk
 * instead of the global bundle.
 *
 * No colour survives, on text or behind it: a body takes the theme's colour. The editor has no colour control, so a colour in a body came in
 * with pasted text, meant for the background it was copied from, and near-white (off a dark screen) or black is unreadable here in one theme.
 * Keep it that way here even though the editor strips colours too: this is what covers bodies already stored and ones written another way.
 */
export function customSanitize(text: string): string {
  return sanitize(text, {
    allowedTags: sanitizeDefaults.allowedTags.concat(['font']),
    // Build a fresh object — Object.assign onto sanitizeDefaults.allowedAttributes would
    // permanently mutate sanitize-html's shared global defaults (a process-wide side effect).
    allowedAttributes: {
      ...sanitizeDefaults.allowedAttributes,
      font: ['size'],
      div: ['style'],
    },
    allowedStyles: {
      '*': {
        'text-align': [/^left$/, /^right$/, /^center$/],
        // Match any number with px, em, %, or small, medium, large
        'font-size': [/^\d+(px|em|%)$/, /^(small|medium|large)$/],
      },
    },
  });
}
