// What readers choose in the interface, counted in Google Analytics. Client-only.
//
// Every choice is one event, `ui_choice`, with the name of the choice (`choice_name`) and what was picked (`choice_value`), so that GA4
// needs only those two custom dimensions to report on all of them.
//
// Only values from fixed sets and public identifiers are sent (a view, a mode, an enum key, a law's version or article number). Never what
// someone typed, their name or address, or anything from a draft.
import { event } from 'vue-gtag';

export type UiChoice =
  // the app's chrome
  | 'theme'
  | 'sidebar'
  | 'fullscreen'
  // the law list and a law
  | 'law_category'
  | 'law_search_matches'
  | 'law_clauses'
  | 'law_special_clause'
  | 'law_history'
  | 'law_toc'
  | 'law_action'
  // comparing two versions
  | 'compare_open'
  | 'compare_view'
  | 'compare_from'
  | 'compare_to'
  | 'compare_scope'
  | 'compare_marks'
  | 'compare_jump'
  | 'compare_expand'
  | 'compare_article'
  | 'compare_layout'
  | 'compare_panel'
  | 'compare_split'
  | 'compare_action'
  // drafting an amendment
  | 'draft_screen'
  | 'draft_type'
  | 'draft_editor'
  | 'draft_clause'
  | 'draft_clauses_shown'
  | 'draft_reorder'
  | 'draft_reason_prompt'
  | 'draft_guided_step'
  | 'draft_panel'
  | 'draft_action'
  // official documents
  | 'doc_filter'
  | 'doc_filter_panel'
  | 'doc_zoom'
  | 'doc_action'
  | 'judicial_type'
  | 'judicial_court'
  | 'judicial_step'
  | 'resolution_filters'
  // the gazette, and its management
  | 'gazette_action'
  | 'gazette_manage'
  // reviewing an amendment
  | 'review_step'
  | 'review_decision'
  // management pages
  | 'manage_reorder'
  | 'manage_history_view'
  | 'manage_collaborator_kind';

export function trackChoice(choice: UiChoice, value: string | number | boolean): void {
  if (import.meta.env.QUASAR_SERVER) return;
  event('ui_choice', { choice_name: choice, choice_value: String(value) });
}
