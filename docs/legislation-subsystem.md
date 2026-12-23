# Legislation System — Architecture & Reference

This document describes the full structure, data models, Firestore layout, and component functions of the legislation subsystem used by the CKSC Legislation platform.

---

## Directory Overview

```
src/
├── ts/
│   ├── models.ts              # TypeScript interfaces and enums for all legislation types
│   ├── model-converters.ts    # Firestore converters, collection helpers, and VueFire composables
│   ├── utils.ts               # Shared utilities incl. generateHistoryContentId()
│   ├── legislation-compare.ts # Pure comparison of two saved versions of a law
│   ├── draft-changes.ts       # Pure helpers of the drafter (status, numbering, folding)
│   └── checks.ts              # Validation helpers (e.g. isUrl)
├── stores/
│   └── legislation.ts         # Pinia store for SSR-safe legislation caching
├── boot/
│   └── algolia.ts             # Algolia InstantSearch setup (used by LegislationPage)
├── components/legislation/
│   ├── LegislationContent.vue          # Dispatcher: renders correct content type
│   ├── LegislationContentClause.vue    # Renders a Clause / SpecialClause item
│   ├── LegislationContentGeneric.vue   # Renders Volume / Chapter / Section / Subsection headings
│   ├── LegislationAddendum.vue         # Renders (and optionally edits) an Addendum block
│   ├── LegislationDialog.vue           # Dialog for creating/editing legislation metadata
│   ├── compare/                        # 版本比較: 對照表, 紅線本, 條文年表
│   ├── draft/                          # 起草修正: the two editors, the full-text editor, the review table
│   ├── InlineDiffRenderer.vue          # Character-level text diff renderer
│   └── DraftAmendmentDiffPrint.vue     # Print-only layout for draft comparison
└── pages/
    ├── legislation/
    │   ├── LegislationPage.vue          # Public list with Algolia full-text search
    │   ├── SingleLegislationPage.vue    # Public full-text view with ToC and history table
    │   ├── LegislationComparePage.vue   # Public comparison of two versions of a law
    │   └── DraftAmendmentPage.vue       # Public offline draft editor (Partial/Full)
    └── manage/legislation/
        ├── ManageLegislationPage.vue    # Admin: list all laws + "New legislation" action
        └── ManageSingleLegislationPage.vue # Admin: full CRUD editor for a single law
```

---

## Routes

| Path                                | Layout       | Component                     | Access                                |
| ----------------------------------- | ------------ | ----------------------------- | ------------------------------------- |
| `/`                                 | `SSRLayout`  | `LegislationPage`             | Public                                |
| `/legislation`                      | `SSRLayout`  | `LegislationPage`             | Public                                |
| `/legislation/:id`                  | `SSRLayout`  | `SingleLegislationPage`       | Public                                |
| `/legislation/:id/compare`          | `MainLayout` | `LegislationComparePage`      | Public                                |
| `/legislation/:id/amendment`        | `MainLayout` | `DraftAmendmentPage`          | Public                                |
| `/legislation/:id/amendment/submit` | `MainLayout` | `SubmitAmendmentPage`         | Public page; submitting needs sign-in |
| `/manage/legislation`               | `MainLayout` | `ManageLegislationPage`       | Authenticated                         |
| `/manage/legislation/:id`           | `MainLayout` | `ManageSingleLegislationPage` | Authenticated                         |

> **Note:** `/manage/*` routes are **not** protected by a router navigation guard — `src/router/index.ts` is the stock Quasar factory with no `beforeEach`. Authorization is enforced only at (a) the UI layer (`HeaderSidebar.vue` hides nav links based on auth/role) and (b) the data layer (`firestore.rules` + per-scope `where(...)` clauses in the page queries). Typing a `/manage/...` URL directly is not blocked at the route level; the `MainLayout` used by these routes is client-only (`<q-no-ssr>`) because Firebase Auth is unavailable during SSR.

---

## Firestore Data Model

### Collection: `legislation`

Each document ID follows the pattern `{categoryIdPrefix}{zero-padded-number}`, e.g. `CO001`, `SC003`, `EO007`.

```
legislation/{id}
  name: string
  preface?: string
  category: string                  # LegislationCategory.firebase key
  createdAt: Timestamp
  frozenBy?: string                 # URL to the document that froze/voided this law
  content: LegislationContentRaw[]  # ordered array of content items
  history: LegislationHistoryRaw[]  # array of amendment history entries
  addendum?: AddendumRaw[]
  attachments?: Attachment[]
  resolutionUrls?: ResolutionUrl[]
```

### Subcollection: `legislation/{id}/historyContent/{contentId}`

Stores a content snapshot taken at the time a history entry was saved. Separated from the main document to avoid hitting Firestore's 1 MiB document size limit.

```
historyContent/{contentId}
  content: LegislationContentRaw[]  # snapshot of legislation.content at time of amendment
```

`contentId` format: `YYYYMMDD{counter}` in UTC+8 (e.g. `202603171`, `202603172`). Generated by `generateHistoryContentId()` in `src/ts/utils.ts`.

---

## TypeScript Models (`src/ts/models.ts` → `src/ts/models/`)

### `Legislation`

Top-level law document.

| Field            | Type                   | Notes                                                   |
| ---------------- | ---------------------- | ------------------------------------------------------- |
| `name`           | `string`               | Display name of the law                                 |
| `preface`        | `string?`              | Optional preface text shown before content              |
| `category`       | `LegislationCategory`  | Enum class instance                                     |
| `createdAt`      | `Date`                 | Enactment date                                          |
| `content`        | `LegislationContent[]` | Ordered array of clauses / headings                     |
| `history`        | `LegislationHistory[]` | Amendment history, chronological                        |
| `addendum`       | `Addendum[]?`          | Supplementary resolutions                               |
| `attachments`    | `Attachment[]?`        | File attachments                                        |
| `frozenBy`       | `string?`              | URL to voiding document; presence means law is inactive |
| `resolutionUrls` | `ResolutionUrl[]?`     | Top-level related resolutions                           |

### `LegislationHistory`

A single amendment record in `legislation.history`.

| Field            | Type       | Notes                                                                      |
| ---------------- | ---------- | -------------------------------------------------------------------------- |
| `contentId`      | `string?`  | Key into `historyContent` subcollection; present when a snapshot was saved |
| `brief`          | `string`   | Short description of the amendment                                         |
| `amendedAt`      | `Date`     | Date of amendment                                                          |
| `link`           | `string?`  | URL to the publishing official document                                    |
| `totalAmendment` | `boolean?` | True if this was a full-law rewrite                                        |

### `LegislationContent`

A single content item within `legislation.content`.

| Field            | Type               | Notes                                         |
| ---------------- | ------------------ | --------------------------------------------- |
| `title`          | `string`           | e.g. `第一條`, `第一章`                       |
| `subtitle`       | `string`           | Named subtitle (displayed in `【】`)          |
| `type`           | `ContentType`      | Determines rendering component                |
| `index`          | `number`           | Sort key; also used as anchor hash            |
| `content`        | `string?`          | Body text; absent for `Chapter` type          |
| `deleted`        | `boolean`          | Whether the item is struck-through / archived |
| `frozenBy`       | `string?`          | URL if this clause is individually frozen     |
| `resolutionUrls` | `ResolutionUrl[]?` | Clause-level related resolutions              |

### `ContentType` (enum class)

| Key             | Chinese | Notes                                     |
| --------------- | ------- | ----------------------------------------- |
| `Volume`        | 編      | Largest heading; `arabicOrdinal = false`  |
| `Chapter`       | 章      | No body text                              |
| `Section`       | 節      |                                           |
| `Subsection`    | 款      |                                           |
| `Clause`        | 條      | Standard article; `arabicOrdinal = true`  |
| `SpecialClause` | 條      | Expandable article used in judicial codes |

### `LegislationCategory` (enum class)

| Key                      | ID Prefix | Chinese        | Type           |
| ------------------------ | --------- | -------------- | -------------- |
| `Constitution`           | `CO`      | 憲章           | `Constitution` |
| `Chairman`               | `CH`      | 主席與副主席   | `Law`          |
| `ExecutiveDepartment`    | `ED`      | 行政部門       | `Law`          |
| `StudentCouncil`         | `SC`      | 班代大會       | `Law`          |
| `JudicialCommittee`      | `JC`      | 評議委員會     | `Law`          |
| `ExecutiveOrder`         | `EO`      | 行政命令       | `Order`        |
| `StudentCouncilOrder`    | `SCO`     | 班代大會命令   | `Order`        |
| `JudicialCommitteeOrder` | `JCO`     | 評議委員會命令 | `Order`        |
| `VotingCommitteeOrder`   | `VCO`     | 選舉委員會命令 | `Order`        |

A new legislation document ID is generated as `{idPrefix}` + zero-padded counter, e.g. `SC003`.

---

## Firestore Converters & Helpers (`src/ts/model-converters.ts`)

| Export                                             | Type                     | Description                                                                                                                         |
| -------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `legislationConverter`                             | `FirestoreDataConverter` | Serialises/deserialises `Legislation`. Converts `LegislationCategory`, `ContentType`, and all `Timestamp` ↔ `Date` transformations. |
| `legislationCollection()`                          | function                 | Returns the `legislation` collection reference with converter applied.                                                              |
| `legislationDocument(id)`                          | function                 | Returns a single legislation `DocumentReference` with converter.                                                                    |
| `historyContentDocument(legislationId, contentId)` | function                 | Returns a `DocumentReference` into the `historyContent` subcollection (no converter — raw `{ content: [...] }`).                    |
| `useLegislation(id)`                               | composable               | `useDocument()` reactive binding for a single law — used in `ManageSingleLegislationPage` and `DraftAmendmentPage`.                 |
| `convertContentToFirebase(data)`                   | function                 | Converts a `LegislationContent` object to a plain Firestore-safe object.                                                            |
| `convertContentFromFirebase(data)`                 | function                 | Rehydrates a raw Firestore map into a `LegislationContent` with proper `ContentType` instance.                                      |

---

## State Management

### Legislation Cache (`src/stores/legislation.ts`)

`useLegislationStore` — provides a client-side cache for legislation objects fetched on-demand (used by `SingleLegislationPage` to avoid re-fetching on SSR hydration).

| Member                | Description                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `state.legislations`  | `Record<string, Legislation>` keyed by legislation document ID                                                               |
| `getLegislation(id)`  | Getter — returns a copy of the cached `Legislation` (or `null`) with the `Date` fields rebuilt; it never writes to the state |
| `loadLegislation(id)` | Action — fetches from Firestore if not cached, stores result, returns `Legislation \| null`                                  |

### Draft Amendments (`src/stores/draft-amendment.ts`)

`useDraftAmendmentStore` — Handles offline persistence for the draft amendment editor using VueUse's `useLocalStorage`.

| Member                 | Description                                                                       |
| ---------------------- | --------------------------------------------------------------------------------- |
| `state.amendmentType`  | `'partial' \| 'full' \| null` (Determines the editor mode used)                   |
| `state.partialContent` | `DraftContent[]` tracking individual modified clauses and user comments           |
| `state.fullContent`    | `LegislationContent[]` array containing the entirety of the rewritten legislation |
| `saveDraft(id)`        | Persists the entire state into `amendment_{id}` inside LocalStorage               |
| `clearDraft(id)`       | Erases the saved state for a specific legislation                                 |

---

## Pages

### `LegislationPage.vue` — Public Law Index

- Uses **Algolia InstantSearch SSR** (`ais-instant-search-ssr`) for full-text search across law names and content.
- Left sidebar: filterable category list via `ais-menu` (`LegislationCategory.VALUES`).
- Results: each hit shows highlighted matching content with links to detail page.
- Accepts a `manage: boolean` prop — when `true` (embedded in `ManageLegislationPage`), shows an "編輯" button pointing to the manage route.
- SSR state is passed through `useAlgoliaStore()` (session storage hand-off between server render and client hydration).

### `SingleLegislationPage.vue` — Public Law Detail

- Fetches the legislation document via `useLegislationStore().loadLegislation(id)` on `onMounted`.
- Renders `LegislationContent` for each `content` item in index order.
- Right drawer: table of contents (clickable, scrolls to named anchor via `id = content.index`).
- Top history table: for each `LegislationHistory` with `contentId`, two links to the comparison page (what that amendment changed; that version against the law in force), and `open_in_new` for `history.link` (the publishing document). The toolbar's 版本比較 opens the same page.
- Print support via `usePrint` (`src/ts/print.ts`), which isolates the element in the live document rather than cloning it into an iframe.
- Hash/query navigation: scrolls to a specific clause on load if `#index` or `?c=index` is present.

### `LegislationComparePage.vue` — Version Comparison

The whole comparison is in the URL, so it can be linked: `view=table|redline|history`, `from=` and `to=` (a history `contentId`, or `current`), and `article=` in the timeline. Without `view` a phone gets the 紅線本 and a wider screen the 對照表. `versionsOf` / `chooseVersions` (`src/ts/legislation-compare.ts`) keep `from` older than `to`. Snapshots are read from `historyContent` as they are needed; a version whose snapshot is missing is skipped and said so.

- `CompareTable` — 修正後 beside 修正前, as a printed 對照表 sets them out.
- `CompareRedline` — the law read through, with what was struck and added marked in place (or only the new, or only the old).
- `CompareTimeline` — one article across every saved version (`articleHistories`). Where its two panels stand beside the text (from 1024px), each folds to a narrow rail, and both rails share one column. The folding is animated by hand (`slide`): the grid jumps to its new shape and each box is drawn from where it was.

The line between two sides can be dragged, by pointer or arrow keys, and double-click or Enter resets it: in the 對照表, the timeline's 並排, a rewritten clause's two boxes, and the drafter's review table. `compare/split.ts` holds one share for each of those four kinds, kept in `localStorage`; `SplitPane` lays out two sides with `SplitHandle` between them, and a table puts `SplitHandle` over its column line (`.split-host`). Below the width where the sides stack there is no line, and print uses equal columns.

Additions are underlined and removals struck through, so neither is told by colour alone. A rewritten clause (`isRewrite`) is shown as the new text and the old one, not as a mesh of marks. The route has `meta.keepScroll`, so changing the query does not send the reader to the top.

### `DraftAmendmentPage.vue` — Draft Preview / Editor

The page only arranges: the list of drafts kept on this device, the editor of the chosen one, and the review before it is exported, printed or submitted. The store (`draft-amendment.ts`) and the `.ckla` file are what they were; every edit is saved as it is made.

- A **partial** amendment has two editors over the same data, offered when the draft is made and switchable afterwards (remembered per draft, `draft/editor-choice.ts`): `DraftPartialEditor` edits in place in the law itself, with unchanged stretches folded; `DraftGuidedEditor` goes 選條文 → 逐條修改 → 檢查送出.
- A **full** amendment uses `DraftFullEditor`.
- `DraftReview` is the 對照表 with an editable 說明 column.
- A clause added by the drafter may sit anywhere in the draft, but approval (`functions/src/amendments.ts`) appends added clauses to the end of the law; the page says so.

### `ManageLegislationPage.vue` — Admin Law List

- Embeds `LegislationPage` with `manage` prop to show edit buttons in search results.
- Provides a "新增法令" button that opens `LegislationDialog`.
- On submit: auto-generates the next document ID from the selected `LegislationCategory.idPrefix` + max existing counter + 1 (zero-padded to 3 digits), then calls `setDoc`.

### `ManageSingleLegislationPage.vue` — Admin Law Editor

Full CRUD editor for a single legislation document. Uses `useLegislation(id)` for reactive two-way binding.

#### Content Management

| Function                 | Description                                                                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `addContent(index?)`     | Opens the content form. If `index` is given, inserts **after** that index (`index + 1`). Otherwise appends at the end.                                                                                             |
| `editContent(content)`   | Populates form with existing content item.                                                                                                                                                                         |
| `submitContent()`        | For "add with insertBefore": bumps indices of all subsequent items, pushes new item, re-sorts, writes full `content` array. For "add at end": uses `arrayUnion`. For "edit": replaces by index, writes full array. |
| `removeContent(content)` | Prompts confirmation, then uses `arrayRemove`.                                                                                                                                                                     |
| `rearrange()`            | Called on drag-drop; writes the re-indexed full `content` array.                                                                                                                                                   |

Drag-drop reordering via `VueDraggable` (`vue-draggable-plus`). Toggle controlled by `draggable.content`.

**Content form fields:** type (select), title (auto-generated by `generateTitle()`), subtitle, body text, deleted checkbox, frozenBy URL, resolutionUrls list.

Auto-title generation (`generateTitle()`): scans existing content for the highest ordinal of the selected type and increments it. Uses `arabicOrdinal` to decide Arabic vs. Chinese numerals.

#### History Management

| Function                   | Description                                                                                                                                                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addHistory()`             | Shows a **confirmation dialog** first (asking if content editing is complete), then opens the history form with `recordCurrent = true` defaulted.                                                                                                                       |
| `editHistory(history)`     | Populates form. Sets `recordCurrent = false`.                                                                                                                                                                                                                           |
| `submitHistory(skipCheck)` | If `recordCurrent` is true and content is non-empty: generates a `contentId` with `generateHistoryContentId()`, writes a snapshot to `historyContent/{contentId}`, stores `contentId` on the history object. Otherwise preserves the existing `contentId` (if editing). |
| `removeHistory(history)`   | Prompts confirmation, then uses `arrayRemove`. Note: the corresponding `historyContent` subcollection document is **not** automatically deleted.                                                                                                                        |

**`recordCurrentDisabled` computed:** The "Record current content" checkbox is disabled (with a warning hint) when editing a history entry that is not the most-recently-amended one. This prevents accidentally overwriting a historical snapshot with wrong data.

```
latestHistoryIndex = index of history with the highest amendedAt value
recordCurrentDisabled = historyAction === 'edit' && targetHistory.index !== latestHistoryIndex
```

#### Addendum Management

| Function                   | Description                                           |
| -------------------------- | ----------------------------------------------------- |
| `addAddendum()`            | Opens addendum form with today's date.                |
| `editAddendum(addendum)`   | Copies addendum into form.                            |
| `submitAddendum()`         | Add: `arrayUnion`. Edit: full `addendum` array write. |
| `removeAddendum(addendum)` | `arrayRemove`.                                        |

Addendum content is a `string[]` managed via `ListEditor` component.

#### Attachment Management

| Function                               | Description                                                            |
| -------------------------------------- | ---------------------------------------------------------------------- |
| `addAttachment(attachment)`            | `arrayUnion`; then closes the editor's dialog.                         |
| `replaceAttachment(index, attachment)` | Replaces the entry at `index` and writes the full `attachments` array. |
| `removeAttachment(attachment)`         | `arrayRemove`.                                                         |
| `rearrangeAttachment()`                | Writes the full `attachments` array after a drag.                      |

The page renders `AttachmentListEditor` (also used by the document editor), which owns the list, the add/edit dialog and the drag handle. It edits a **clone** of an attachment and only emits `add` / `replace` / `remove` / `reorder` when the person confirms, so the stored array is never changed by a cancelled edit. Files are uploaded by its `AttachmentUploader` through the `uploadAttachment` Cloud Function (to Google Drive, not Firebase Storage); the resulting URL strings are pushed into the draft's `urls`.

#### Legislation Metadata Edit

`edit()` / `submit()`: edits `name`, `category`, `createdAt`, `preface`, `frozenBy`, and `resolutionUrls` via `LegislationDialog`. Writes via `updateDoc`. `resolutionUrls` uses `deleteField()` when empty.

#### Shared Pattern

All mutation operations go through `submitProperty(determinant, addCallback, editCallback)`:

1. Shows `Loading` overlay
2. Dispatches to add or edit callback based on the `determinant` ref
3. Hides loading, shows success/error notification, nulls the `determinant`

---

## Components

### `LegislationContent.vue` — Content Dispatcher

Reads `content.type` and renders the appropriate sub-component:

- `Clause` → `LegislationContentClause`
- `SpecialClause` → `LegislationContentClause` inside a `q-expansion-item` (collapsible); in print mode, renders inline
- `Volume` → `LegislationContentGeneric` (h4 bold)
- `Chapter` → `LegislationContentGeneric` (h5 bold)
- `Section` → `LegislationContentGeneric` (h6 bold)
- `Subsection` → `LegislationContentGeneric` (h6 bold)

Props: `content: LegislationContent`, `printing: boolean`, `expanded: boolean` (controlled `v-model`-style via `update:expanded` emit).

### `LegislationContentClause.vue`

Renders a numbered clause with title, subtitle (in `【】`), deleted state (strikethrough), frozen state, body text, line count, and resolution URLs.

### `LegislationContentGeneric.vue`

Simple heading renderer passed a CSS class for sizing. Used by Volume/Chapter/Section/Subsection.

### `LegislationAddendum.vue`

Displays an `Addendum` block (date + numbered string list). When `editable` prop is true, shows edit and delete buttons that emit `edit` and `remove` events to the parent.

### `LegislationDialog.vue`

Reusable dialog for creating or editing a legislation's top-level metadata:

- `name`, `preface`, `category` (select), `createdAt` (date picker)
- `frozenBy` URL toggle + input
- `resolutionUrls` list (add/edit/remove via nested `Dialog.create` prompts)

Uses `v-model` for the metadata object and emits `submit` / `canceled`. `validate()` method is exposed via `defineExpose` for parent to call before saving.

### `InlineDiffRenderer.vue`

Computes and renders granular character-level text diffs natively. Used by `DraftAmendmentDiffPrint` to highlight additions in red underline and deletions in red strikethrough visually without large third-party widget overheads. Uses the `diff` library under the hood. By default both are shown inline; `side="old"` shows only the old text with its deletions struck through, `side="new"` only the new text with its additions underlined.

### `DraftAmendmentDiffPrint.vue`

A print-only styled component (`@media print`) for rendering the draft amendment comparison table. It outputs either a three-column line-by-line comparison (for partial edits: deletions are struck through in 現行條文, additions underlined in 修正條文, and a clause added or deleted whole is marked whole) or a full document replacement view (for full edits). Implements forced page-margin padding and fake footers (`tfoot`) to ensure printed table rows break across A4 paper bounds without losing borders.

---

## Utility: `generateHistoryContentId` (`src/ts/utils.ts`)

```ts
generateHistoryContentId(refDate: Date, existingIds: string[]): string
```

1. Converts `refDate` to UTC+8 timezone.
2. Formats as `YYYYMMDD`.
3. Appends an auto-incrementing integer suffix (starting at `1`) until the result is not in `existingIds`.

Example: First ID on 2026-03-17 → `202603171`. A second on the same day → `202603172`.

---

## Key Data Flow: Adding a History Entry

```
User clicks "新增立法沿革"
  → Dialog.create() confirmation
    → historyAction = 'add', form opens
      → User fills date, brief, link; optionally checks "recordCurrent"
        → submitHistory()
          ├─ if recordCurrent && content.length > 0:
          │    generateHistoryContentId() → contentId
          │    setDoc(historyContentDocument(id, contentId), { content: [...] })
          │    mappedHistory.contentId = contentId
          └─ updateDoc(legislationDocument(id), { history: arrayUnion(mappedHistory) })
```

## Key Data Flow: Viewing a Diff

```
Reader follows 修正差異 on a history row (or 版本比較) in SingleLegislationPage
  → /legislation/{id}/compare?to={contentId}
    → LegislationComparePage: versionsOf(history) → chooseVersions(from, to)
      → getDoc(legislation/{id}/historyContent/{contentId}) for each side ('current' is the law as loaded)
        → compareContent(before, after) → CompareTable / CompareRedline
        (the timeline loads every saved version and builds articleHistories)
```

---

## Firestore Security Rules Summary

From `firestore.rules`:

- `legislation/{legislation=**}` uses a wildcard that covers the `historyContent` subcollection.
- `allow read: if true` — all legislation is publicly readable.
- `allow write: if isSignedIn()` — requires Firebase Auth.

**Do not** change these rules without consulting the project's `firestore.rules` and verifying with the offline rules simulator. The wildcard intentionally covers the subcollection.

---

## Extension Points

- **New `ContentType`:** Add to `ContentType.VALUES` in `models.ts`, add a rendering branch in `LegislationContent.vue`, and check what `isClause` / `headingOf` make of it in `src/ts/legislation-compare.ts`.
- **New `LegislationCategory`:** Add to `LegislationCategory.VALUES` in `models.ts`. The manage page auto-generates IDs from `idPrefix` — ensure the prefix is unique.
- **History snapshot cleanup:** `removeHistory()` uses `arrayRemove` but does **not** delete the corresponding `historyContent/{contentId}` subcollection document. If storage cleanup is needed, add `deleteDoc(historyContentDocument(id, history.contentId))` inside `removeHistory()` when `history.contentId` is present.
