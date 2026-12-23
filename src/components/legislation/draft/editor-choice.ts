// Which of the two editors each draft is being worked on with. Kept beside the drafts, not in them: the draft file and what is submitted
// are the same whichever was used. Client-only.
export type DraftEditor = 'inplace' | 'guided';

const KEY = 'draft-amendment-editors';

function read(): Record<string, DraftEditor> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return typeof stored === 'object' && stored !== null ? (stored as Record<string, DraftEditor>) : {};
  } catch {
    return {};
  }
}

export function editorOf(draftId: string): DraftEditor {
  return read()[draftId] === 'guided' ? 'guided' : 'inplace';
}

export function rememberEditor(draftId: string, editor: DraftEditor): void {
  window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [draftId]: editor }));
}
