// What can be done to one item of a partial draft, shared by the two editors and the review table. Client-only.
import { Dialog } from 'quasar';
import { useDraftAmendmentStore } from 'stores/draft-amendment.ts';
import type { DraftContent } from 'stores/draft-amendment.ts';
import { ContentType } from 'src/ts/models.ts';
import { suggestTitle } from 'src/ts/draft-changes.ts';
import { trackChoice } from 'src/ts/analytics.ts';

export function confirm(title: string, message: string, ok: string, then: () => void) {
  Dialog.create({ title, message, ok: { label: ok, flat: true }, cancel: { label: '取消', flat: true } }).onOk(then);
}

export function useClauseActions() {
  const store = useDraftAmendmentStore();
  const positionOf = (item: DraftContent) => store.partialContent.findIndex((other) => other.id === item.id);
  const contents = () => store.partialContent.map((item) => item.current);

  /** A new article before the item now at `position` (the end when it is the length). */
  function add(position: number): DraftContent {
    trackChoice('draft_clause', 'add');
    // a plain object, as a type is once the draft has been saved and read back
    const type = JSON.parse(JSON.stringify(ContentType.Clause)) as ContentType;
    const title = suggestTitle(contents(), position - 1, ContentType.Clause);
    store.partialContent.splice(position, 0, {
      id: store.createDraftItemId(),
      status: 'added',
      current: { type, title, subtitle: '', content: '', deleted: false, index: position },
      comment: '',
    });
    return store.partialContent[position]!;
  }

  const isBlank = (item: DraftContent) => !item.current.content?.trim() && !item.current.subtitle?.trim() && !item.comment.trim();

  /** An added item that nothing was written into was never wanted. */
  function dropIfBlank(item: DraftContent) {
    if (item.status === 'added' && isBlank(item) && positionOf(item) >= 0) store.removePartial(positionOf(item));
  }

  function remove(item: DraftContent) {
    trackChoice('draft_clause', 'remove');
    if (isBlank(item)) store.removePartial(positionOf(item));
    else
      confirm('移除新增的條文', `要把${item.current.title}從草案中移除嗎？寫好的內容會一併刪掉。`, '移除', () =>
        store.removePartial(positionOf(item)),
      );
  }

  /** Back to the law's own words: an edit or a deletion is withdrawn. */
  function restore(item: DraftContent) {
    trackChoice('draft_clause', 'restore');
    const original = item.originalContent;
    const edited =
      !!item.comment.trim() || (!!original && (item.current.content !== original.content || item.current.subtitle !== original.subtitle));
    const apply = () => store.restorePartial(positionOf(item));
    if (!edited) apply();
    else confirm('還原', `要放棄對${item.current.title}的修改與說明，回到現行條文嗎？`, '還原', apply);
  }

  function markDeleted(item: DraftContent) {
    trackChoice('draft_clause', 'delete');
    store.markPartialDeleted(positionOf(item));
  }

  /** The number suggested when the item's type is changed. */
  const suggest = (item: DraftContent) => (type: ContentType) => suggestTitle(contents(), positionOf(item) - 1, type);

  return { add, remove, restore, markDeleted, dropIfBlank, suggest, positionOf };
}
