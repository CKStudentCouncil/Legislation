# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

CKSC Legislation (`law.cksc.tw`) is the central database for the constitution, laws, orders, and official documents (公文) of the CKHS student council. It is a Quasar v2 / Vue 3 **SSR** app written in TypeScript, backed by Firebase (Firestore + Auth + Cloud Functions), with Algolia for legislation full-text search.

## Commands

Package manager is **Yarn** (`yarn.lock`, CI uses `yarn install --frozen-lockfile`), despite `npm` appearing in `engines`/predeploy.

| Task | Command |
| --- | --- |
| Dev server (SSR + HMR) | `yarn dev` (= `quasar dev -m ssr`) |
| Prod SSR build → `dist/ssr/` | `yarn build` (= `quasar build -m ssr`) |
| SPA build → `dist/spa/` | `yarn spa-build` (= `quasar build`) |
| Cloud Run build (SSR + nested install) | `yarn gcp-build` |
| Lint | `yarn lint` |
| Format (Prettier, whole repo) | `yarn format` |
| Cloud Functions build/lint | `cd functions && yarn build && yarn lint` |

- **Dev mode is SSR, not SPA** — server-side code paths run locally; do not assume browser globals are present.
- **There are no tests.** `yarn test` is a no-op (`echo "No test specified"`). The real CI gate is the build: `vite-plugin-checker` runs `vue-tsc` and `vite-plugin-eslint2` lints during `yarn build`, so a successful build *is* the typecheck + lint pass.
- Run `yarn install` (triggers `quasar prepare`) before opening in an editor — it generates `.quasar/`, including the real `tsconfig.json` and path aliases. Without it, TS is broken.

## Deployment (two artifacts, two targets — the key non-obvious thing)

A single Firebase Hosting site (`cksc-law`, domain `law.cksc.tw`) fronts **both** a static SPA and an SSR server. `firebase.json` rewrites split traffic:

- **SEO/public read routes** (`/`, `/legislation/**`, `/document/**`, `/sitemap.xml`) → Cloud Run services (`cksc-legislation` / `sitemap`, region `asia-east1`), server-rendered. `/mcp` → the `mcp` function's Cloud Run service (see MCP server below).
- **Everything else** → SPA fallback `dist/spa/main.html`. The merge workflow **renames `index.html` → `main.html`** specifically so the root is never served as a non-SSR page.
- `firebase.json` `headers` match the **request** path, not the rewrite destination (they are applied before rewrites). Content-hashed `/assets/**` + `/ssr-assets/**` are `immutable`; the SPA-fallback `no-cache` rule must therefore name the client-only route prefixes explicitly (`/manage`, `/manage/**`, `/main.html`) — a new non-SSR top-level route needs an entry there, or its `main.html` stays browser-cached for an hour after the next deploy and points at hashed assets that no longer exist. Do not reach for a `**` rule: it would also clobber the `s-maxage` Cloud Run sends on SSR pages.
- The second hosting site, `cksc-legislation`, only 301-redirects to `law.cksc.tw` (legacy domain). `.firebaserc` default project is `cksc-legislation`.

CI (`.github/workflows/`):
- `firebase-hosting-merge.yml` — push to `main` (ignores `functions/**`): builds SPA + SSR, shuffles SSR assets into `dist/spa/ssr-assets`, deploys `dist/spa` to Hosting *and* builds/pushes the SSR Docker image (`Dockerfile`: `node:24-alpine`, runs `dist/ssr/index.js`) to Cloud Run.
- `firebase-hosting-pull-request.yml` — PRs: build-only smoke test, no preview deploy.
- `firebase-functions-pull-request.yml` — PRs touching `functions/**` **or `src/ts/models.ts` or `src/ts/shared-utils.ts`** (see shared contract below). Build + lint only; it deploys nothing.
- `firebase-functions-deploy.yml` — the **only** way Functions are deployed, and only by **manual dispatch** (`workflow_dispatch`): Actions → *Deploy Cloud Functions (manual)* → *Run workflow*, choosing the branch (or `gh workflow run firebase-functions-deploy.yml --ref <branch>`). Nothing deploys Functions automatically, and nobody deploys them from a laptop — see *Functions deploy and `credential.json`* below.

## Architecture

Two parallel subsystems — **legislation** (法律) and **documents** (公文) — sit on a shared core data layer. For deep legislation-subsystem reference, see `src/pages/legislation/AGENTS.md` (but note its router-guard claim is stale — see Gotchas).

### The "enum class" idiom (most important convention)

Fixed enumerations are **not** TS enums or string unions. They are classes (`LegislationCategory`, `ContentType`, `DocumentType`, `DocumentGeneralIdentity`, `DocumentSpecificIdentity`, `DocumentConfidentiality`, `LegislationType`) in `src/ts/models.ts` where:
- Each member is a `static` **instance** carrying metadata (`firebase` string key, `translation` Chinese label, plus `prefix`/`code`/`icon`/`idPrefix`/`type`…).
- A `static VALUES: Record<string, Instance>` maps the `firebase` key back to the instance.

**In app code these fields hold rich instances; in Firestore only the `firebase` string is persisted.** Converters do the translation. If you add a new type/identity/category and forget to register it in the class's `VALUES`, reads rehydrate to `undefined` and rendering breaks. This is the single most common foot-gun in the codebase.

### Firestore <-> app boundary (`src/ts/model-converters.ts`)

Each collection has a `FirestoreDataConverter`. Prefer the exported helpers/composables (`legislationCollection()`, `legislationDocument(id)`, `useLegislation(id)`, `documentsCollection()`, `useSpecificDocument(id)`, `usePublicDocuments()`, `historyContentDocument(...)`, `mailingListDoc()`) over raw `collection()`/`doc()` — they apply the converter and run inside Vue setup scope.

- `toFirestore`: enum instance → `.firebase` string, `Date` → `Timestamp`, and **deletes empty/optional fields to save space** (deliberate) — with one exception, `publishedAt`, which is always written (`null` for a draft). The document list orders on it, and Firestore leaves a document that lacks an `orderBy` field out of the results entirely, so deleting it "to save space" makes drafts vanish from the list. `functions/src/index.ts` > `backfillDocumentPublishedAt` (Chairman-only, dry run by default, safe to repeat) restores the field on documents that lost it — e.g. drafts written by a browser still running an older bundle. `convertDocumentToFirebase` **mutates its argument in place** — never pass a live reactive doc you still need.
- `fromFirestore`: `Timestamp` → `Date`, `VALUES[key]` → instance, and **re-attaches `Document.getFullId()`** (methods can't persist). Raw Firestore data built without the converter won't have `getFullId`.

Collections: `legislation/{id}` (nested `content[]`; subcollection `historyContent/{contentId}` holds clause snapshots, converter-less, keyed by `generateHistoryContentId`), `documents/{id}` (**flat; the doc ID is the full Chinese ID `建班…字第…號`**), `settings/mailingList`, `amendmentRequests/{id}` (created/deleted only by Cloud Functions via Admin SDK).

### Cloud Functions share app source (`functions/`)

Gen-2 Functions (Node 24, **CommonJS**, own ESLint/tsconfig/`yarn install` — excluded from the app build everywhere). They `import` from the app tree: **`../../src/ts/models.ts` and `../../src/ts/shared-utils.ts` are a shared contract** — editing them can break Functions (which is why the Functions PR check watches those files). Functions handle user/role admin, Drive attachment uploads, `publishDocument` (email + iCal), the amendment workflow, and the sitemap/ID cache (`settings/cache`).

**Every trigger spreads `globalFunctionOptions` from `functions/src/options.ts`** (region + 512 MiB) instead of writing its own `{ region }`. Each function is its own Cloud Run service but they all load the same bundle, and `googleapis` alone is ~117 MiB resident, so a trigger left on the 256 MiB default is OOM-killed on a cold start (`Memory limit of 256 MiB exceeded`) — the caller sees a bare 500 and **Sentry never hears of it**, because the container is killed rather than throwing; look in Cloud Logging (`gcloud logging read 'resource.type="cloud_run_revision" AND textPayload:"Memory limit of"'`). `mcp` sets its own options in `mcp/index.ts`.

**Functions deploy and `credential.json`.** Deploy Functions only by dispatching `firebase-functions-deploy.yml` — never `firebase deploy --only functions` or `yarn deploy` from a checkout. The runtime needs two files that are gitignored and exist only as GitHub secrets, and that workflow is what writes them into `functions/` just before `firebase deploy` packages the directory:

- `functions/src/credential.json` — the Google Drive uploader service-account key. `index.ts` passes it to `GoogleAuth({ keyFile: 'src/credential.json' })`, a path relative to the working directory (`/workspace` once deployed). Source: secret `FUNCTIONS_CREDENTIAL_JSON`. It is **not committed** (`functions/.gitignore`); the key that was committed in `225191f` was deleted in IAM and replaced, so the copy in history is dead. To rotate it, update the secret and dispatch the workflow.
- `functions/.env` — `GMAIL_*` plus the `SENTRY_*` lines. Source: secret `FUNCTIONS_ENV`, with the Sentry lines appended by the workflow.

A deploy from a machine that lacks them **still succeeds and still replaces the live functions**: nothing fails at deploy time or at module load. `GoogleAuth` reads the key lazily, so the first Drive call is what breaks — every `uploadAttachment` throws `ENOENT … /workspace/src/credential.json` (Sentry `LEGISLATION-P`) and the browser shows the 上傳失敗 toast over `FirebaseError: INTERNAL [500]` (`LEGISLATION-Q`). Without `.env`, mail fails with `Missing credentials for PLAIN` and Sentry stays silent. The remedy for a bad deploy is to dispatch the workflow again, not to patch the code.

### SSR-safety boundaries

- `src/ts/shared-utils.ts` — **SSR-safe and Function-shared**: pure functions only (`getReign`, `getCurrentReign`, `randomChars`, …), no browser/Quasar/Firebase imports.
- `src/ts/utils.ts` — **client-only**: touches `window`/`navigator.clipboard`/Quasar `Notify`/`vue-gtag`; lazy-`import()`s `sanitize-html`/`html-to-text` to keep them out of the SSR bundle.
- `src/ts/auth.ts` — client-only; Firebase Auth is never available during SSR prefetch.
- Guard browser globals with `if (!import.meta.env.QUASAR_SERVER)`, `<q-no-ssr>`, or `onMounted`. (`@quasar/app-vite` v3 replaced the v2 `process.env.SERVER`/`CLIENT`/`DEV`/`PROD`/`DEBUGGING` flags with `import.meta.env.QUASAR_*` — the old names are no longer substituted at build time and silently evaluate to `undefined`.)
- `/src-ssr` is **its own package** since app-vite v3: anything `src-ssr/**` imports (express, compression) belongs in `src-ssr/package.json`, not the root one. Quasar runs a nested install there during `quasar build`, and merges those deps into the generated `dist/ssr/package.json`.

### Auth & roles

Roles are `DocumentSpecificIdentity.firebase` strings stored in the Firebase Auth **custom claims** (`roles: string[]`), not a Firestore collection. The same identity enum serves three roles: document sender/recipient, mailing-list entry, and access-control role. `src/ts/auth.ts` exposes module-level reactive singletons (`loggedInUser`, `loggedInUserClaims`) wired via `onAuthStateChanged`; login is Google popup only. Claims only refresh on auth-state change — a freshly granted role won't appear until token refresh.

**Authorization is enforced at the UI and data layers, NOT the route layer.** `firestore.rules` is authoritative (`documents` read access computed in `canReadDocument()` using `published`/`confidentiality`/`viewers` ∩ `request.auth.token.roles`); `DocumentsPageV2.vue` mirrors this in its `where(...)` clauses (unauthenticated branches query `authorEmail == '___NONE___'` to return nothing). `firestore.indexes.json` is ~40 composite indexes, **all on `documents`** — adding a new filter+sort combination to the document list needs a new index here. The list sorts `published asc, publishedAt desc, createdAt desc` (drafts first, then newest published), so every list index ends in `published, publishedAt, createdAt` and Firestore merges them for combined filters. **CI never deploys indexes**: run `firebase deploy --only firestore:indexes` by hand, and wait for the builds to finish, *before* merging a change that needs them. Do not `--force` away indexes the previous bundle used until the new SPA and Cloud Run revision are both live.

### SSR rendering, layouts, search

- **Request lifecycle**: SSR `onServerPrefetch` → Pinia store → Quasar auto-serializes store into HTML → client `onBeforeMount` hydrates. (Auto store serialization is on; `manualStoreSerialization` is commented out in `quasar.config.ts`.)
- **Algolia**: only `LegislationPage.vue` uses it (`<ais-instant-search-ssr>`). The instance/`searchClient` are module singletons in `src/boot/algolia.ts`; `src/ts/vis-mixin.ts` is vendored vue-instantsearch SSR internals (treat as library code, not app logic). SSR results ride the serialized Pinia store via `useAlgoliaStore()` `setState`/`hydrate`/`clearState`. `DocumentsPageV2.vue` does **not** use Algolia — it queries Firestore directly with cursor pagination and bidirectional URL-query ↔ filter sync.
- **The SSR search is cached in the server process.** Every render of `/` and `/legislation` used to cost one Algolia search, and crawlers (Meta's `facebookexternalhit` alone fetches `/` ~310 times a day, because each edge cache refetches every 10 minutes) were most of the site's search quota. `src/ts/search-state-cache.ts` now keeps the empty-query state and `LegislationPage.vue` hydrates from it (`searched` false ⇒ call `instantsearch.hydrate()` itself, since `findResultsState()` is what normally does). What keeps it honest:
  - **The stamp.** `updateIdCache` moves `legislation/_listing/state/version` when a law is created, deleted, renamed or recategorised (`listingChanged` in `shared-utils.ts`; editing articles does not move it) and each instance re-searches when it sees a newer stamp. Cloud Run has up to 100 instances and a Function cannot reach into one, so the stamp is a Firestore document, read as a signed-out visitor like the MCP server does. It sits under `legislation/` so the existing public-read rule covers it and **no rules deploy is needed**. **Never create a document at `legislation/_listing`**: it exists only as the path above the stamp, and a real document there would be listed as a law.
  - **Algolia lags Firestore.** The index is fed by the `firestore-algolia-search` extension through a task queue, so a search made within 2 minutes of a stamp change (`SETTLE_MS`) may predate the change and is not kept; a result is also dropped after an hour (`MAX_AGE_MS`), the net under anything the stamp does not model (an index rebuilt by hand, a change this misses).
  - **It fails towards searching.** An unreadable stamp (error, rules, timeout) means search and keep nothing, exactly as before the cache existed. A _missing_ stamp document means "never changed", so the cache works before the first law changes; that also means a Functions deploy that has not happened yet leaves a new law up to an hour late on `/`. **Deploy order: dispatch the Functions workflow, then merge.**
  - The CDN still holds the page for 10 minutes (`s-maxage=600` in `render.ts`) and nothing purges it, so a new law can take that long to reach `/` whatever this does. The hook is gated on `import.meta.env.QUASAR_SERVER`, so none of this ships to the browser.
- **Layouts**: `SSRLayout.vue` (server-rendered) for public read pages; `MainLayout.vue` (wrapped in `<q-no-ssr>`, client-only) for all `/manage/*` and the draft-amendment pages — those touch auth/`window` and can't run server-side. `HeaderSidebar.vue` is itself `<q-no-ssr>`, so chrome appears only after hydration.
- **`manage` prop pattern**: admin pages are thin wrappers, not separate implementations. `ManageLegislationPage.vue` is literally `<LegislationPage manage />`; the boolean toggles edit buttons and (for documents) confidentiality scopes.
- **User HTML**: authored via `ProEditor.vue` (wraps Quasar `<q-editor>`), stored as raw HTML, rendered through `SafeHtml.vue` which sanitizes **synchronously** via `customSanitize` in `src/ts/sanitize.ts` (a dedicated module that *statically* imports `sanitize-html` so it runs during the SSR render pass; only imported by `SafeHtml`, so it stays code-split with the `/document` chunk). Content is therefore present and sanitized in the server-rendered HTML.

### Documents subsystem specifics

- `DocumentRenderer.vue` dispatches by `doc.type.firebase` using both exact match and `startsWith('Court')` / `startsWith('JudicialCommittee')` fallbacks — **branch order is load-bearing** (specific `CourtReviewReport1/2/3` must precede the `Court` catch-all). Unregistered types degrade to an error message, not a crash.
- `DocumentsPage.vue` is **dead code** — routes use `DocumentsPageV2.vue` everywhere.
- Judicial pages (`/document/judicial/*`) are a view layer over the same `documents` collection; `prosecutionId` is a **soft foreign key** threading a case's documents together — and it holds one of three kinds of key (the first-instance case number, a 啟字 document's ID, or a 上字 document's ID), and a document it names may point further on. The graph is resolved **at write time**: the `threadLawsuit` trigger (`functions/src/lawsuits.ts`) gives every document of a thread `lawsuitRoot`, the key following `prosecutionId` ends at, so `loadLawsuit` in `stores/document.ts` is one `lawsuitRoot ==` query (public + published) plus, when the URL names a document filed under another key, a lookup of that document and a second query. The app reads `lawsuitRoot` and never writes it; `recordDocumentHistory` and `updateIdCache` ignore writes that change only it. **Deploy order for anything that changes the field's meaning:** dispatch the Functions deploy workflow (from the branch, before merging), then call `backfillLawsuitRoots` (Chairman-only, dry run by default, safe to repeat) with `{ dryRun: false }`, then merge the app — an app that reads `lawsuitRoot` before the backfill has run finds no thread at all.
- Judicial document IDs do **not** start with 建班: a 啟字 is keyed `政字第N號` (the same string as its case number), others `政判字第N號`, `釋字第N號` (see `create()` in `pages/manage/document/common.ts`), and 編輯公文字號 accepts any ID, so no prefix test tells a document key from a case number. `canNameDocument()` in `shared-utils.ts` only rules out what Firestore itself rejects.
- The store's `lawsuits` cache is filed under `'#' + id` (`lawsuitSlot`), never the bare route id: `__proto__`, `constructor` and Vue's own `__v_*` flag keys would otherwise reach the prototype or the reactive proxy. Each entry records whom it was read as (`reader`, from `currentReader` in `auth.ts`, which stays `undefined` until Auth's first callback) and whether the server built it; the lawsuit page re-reads the server's copy once the reader is known and again on every sign-in or sign-out. The page's step lives in the URL (`?d=<Firestore key>`, legacy `?c=<position>`).
- Editing a document's ID is a copy-to-new-doc-then-delete-old operation because the ID is the Firestore key.

## MCP server (`functions/src/mcp/`)

`https://law.cksc.tw/mcp` is a public, read-only, no-sign-in remote MCP server through which AI tools search and read the laws, their past versions, the public 公文 and the judicial lawsuit threads. It is one gen-2 HTTPS function, `mcp`, speaking stateless Streamable HTTP: every POST is answered with JSON, with no sessions and no SSE stream (the same protocol layer as the CK Tickets server).

- **It reads Firestore as a signed-out visitor, not through the Admin SDK.** `mcp/firestore.ts` calls the Firestore REST API with no credentials and no API key, so `firestore.rules` decide what it can see, and a bug cannot leak a confidential document. The consequences: a list query must carry the filters the rules require (`published == true` and `confidentiality == 'Public'` for `documents`); `settings/*` is unreadable to it; and a get the rules refuse reads as "not found".
- **Output is an allowlist.** A public document as Firestore hands it to anyone still carries `authorEmail`, `read`, `viewerEmails`, `editorEmails`, `managerEmails` and `lastEditedBy`, which the site never shows. `mcp/data.ts` copies fields in by name and never spreads a stored record, so adding a field to an output means naming it there.
- **Search runs over in-memory snapshots** of every law (~50) and every public document (~1,350, ~4 MB), reloaded at most every 5 minutes per instance (`SNAPSHOT_TTL_MS`). `get_legislation`, `get_legislation_version` and `get_document` read live. Matching is a substring test over `normalize()`d text (NFKC, lower case, 台→臺, whitespace removed), which suits Chinese better than tokenizing and needs no index.
- **`get_lawsuit` does not depend on `lawsuitRoot`.** It uses the field where a document has it and otherwise walks `prosecutionId` over the public snapshot (`resolve()` in `functions/src/lawsuits.ts`, over what a visitor can read). When this was written, no document in production carried `lawsuitRoot`.
- **Answers are capped at ~20,000 characters** (`OUTPUT_BUDGET` in `mcp/tools.ts`). Chinese runs about a token a character, and Claude Code caps a tool result at 25k tokens by default. Long laws are paged (`start`) and lists are trimmed.
- Tool descriptions and the server instructions (`mcp/guide.ts`) are written in Chinese. Keep `guide.ts` in step with the enum classes and `getReign`.
- `report()` in `functions/src/sentry.ts` is exported for it: a failed tool call is answered as an MCP result, so the `onRequest` wrapper never sees the error. `ToolError`s (a bad argument, nothing found) are not reported.
- **Deploy order:** the `mcp` function must exist before the Hosting deploy that routes `/mcp` to it. Run the manual functions workflow first, then merge.
- **Local check:** run `cd functions && yarn build`, require `lib/functions/src/mcp/rpc.js`, and call `handleBody({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments } })`. It reads production exactly as any visitor would; set `FIRESTORE_EMULATOR_HOST` to read the emulator instead.

## Error reporting (Sentry)

Three runtimes, three SDKs, one switch each — and every one of them is a no-op when its DSN is absent, so a checkout with nothing configured builds and deploys exactly as it did before.

| Runtime | SDK | Entry point | Where its DSN comes from |
| --- | --- | --- | --- |
| Browser | `@sentry/vue` (root `dependencies`) | `src/boot/sentry.ts` — listed **first** in `quasar.config.ts` > `boot` | **Build time**: `SENTRY_DSN` in the build environment, inlined by `build.defineEnv` |
| SSR webserver (Cloud Run) | `@sentry/node` (**`src-ssr/package.json`**) | `src-ssr/sentry.ts`, `initSentry()` first thing in `create()` | **Runtime**: env var on the Cloud Run service, from `.apphosting/service.template.yaml` |
| Cloud Functions | `@sentry/node` (`functions/package.json`) | `functions/src/sentry.ts` | **Runtime**: `functions/.env`, to which the deploy workflow appends `SENTRY_DSN` |

The three read their DSN independently, so they can point at different Sentry projects — the variable is only spelled the same.

- **The client config is build-time, and that is load-bearing.** `SENTRY_*` reach app code through `build.defineEnv` rather than the `QCLI_` client prefix, so the keys exist as typed literals in `import.meta.env` even on a machine that has none of them set. That is what lets `src/boot/sentry.ts` fold `if (!DSN) return` to a constant and lets Rolldown drop `@sentry/vue` out of the client chunks entirely — with no DSN the built boot file is literally `({ app, router }) => {}`. Reading these off `process.env` in app code, or moving them behind `QCLI_`, breaks both the typecheck and the tree-shake.
- **Tracing and Session Replay are off, and at a sample rate of 0 they are not even bundled** — the integrations sit behind the same constant-folded guards. Turning them on (`SENTRY_TRACES_SAMPLE_RATE`, `SENTRY_REPLAY_SESSION_SAMPLE_RATE`, `SENTRY_REPLAY_ON_ERROR_SAMPLE_RATE`) costs roughly 15 KB gz and 50 KB gz respectively on a site whose point is fast public pages.
- **Source maps are uploaded only when `SENTRY_AUTH_TOKEN` + `SENTRY_ORG` + `SENTRY_PROJECT` are all set.** Then `build.sourcemap` flips to `'hidden'` and `@sentry/vite-plugin` uploads the maps and deletes them from `dist/` again. It is injected through `extendViteConf`, *not* `build.vitePlugins`, because `sentryVitePlugin()` returns an **array** of plugins and Quasar's plugin parser would deep-merge that array into an object. Without those three, production stack traces stay minified.
- **A failed upload must never fail the deploy.** The plugin throws by default — a Sentry outage or an expired token would abort `yarn build` and take down a release that is otherwise fine — so an `errorHandler` downgrades it to a warning. It still deletes the maps on a failed upload, so nothing leaks; `firebase-hosting-merge.yml` also runs `find dist -name '*.js.map' -delete` before the asset shuffle, which normally removes nothing but makes "no maps on the CDN" a property of the deploy rather than of the plugin's cleanup.
- **The SSR capture is explicit**, in `src-ssr/middlewares/render.ts`. That middleware catches everything itself and never calls `next(err)`, so an Express error handler would never see a failed render. The redirect and route-not-found rejections are normal control flow and are filtered out before the capture.
- **Functions are instrumented by import, not by editing 16 handlers.** `functions/src/sentry.ts` re-exports `onCall` / `onRequest` / `onDocumentWritten` with the firebase-functions signatures plus a try/catch, so `index.ts`, `amendments.ts` and `history.ts` only change where they import their trigger from. `HttpsError`s carrying caller-fault codes (`permission-denied`, `invalid-argument`, `not-found`, …) are deliberately **not** reported — `checkRole()` throws those at people who simply are not allowed to do the thing, and the function worked as designed.
- `notifyError()` (`src/ts/utils.ts`) reports to Sentry next to the existing GA4 `exception` event, and `updateCustomClaims()` (`src/ts/auth.ts`) mirrors the Firebase user **and their roles** onto the Sentry scope — roles being what decides what a user could see when it broke.
- **A failed lazy chunk is recovered from, not reported.** `src/boot/chunk-recovery.ts` (second in `boot`) listens for Vite's `vite:preloadError` and for `router.onError`, and reloads the page once — onto the navigation that was in flight, which it learns from a `router.beforeEach`, since `router.onError` arrives a rejection too late to supply it. Every route component is a lazy `import()`, and a missing `/assets/…` file is not a 404: `firebase.json`'s last rewrite hands it `main.html`, so the browser refuses `text/html` as a module script. That happens to any tab open across a deploy, and to any flaky connection. While the reload is committed `isRecovering()` makes the browser SDK's `beforeSend` drop events — the original rejection *and* the knock-ons from code handed `undefined` where it expected a module. A second failure within the 10-second cooldown is left alone to reach Sentry, because by then reloading is not the answer. Two imports the build leaves unwrapped (`firebase/auth`, `@firebase/functions` — they have no dependencies to preload) never raise that event, so `HeaderSidebar.vue` calls the recovery explicitly on the `init()` every visitor triggers.
- **A root `.env` will not configure any of this.** Quasar parses dotenv files for app code but deliberately never pushes them into `process.env`, and `quasar.config.ts` runs in plain Node. Locally, pass real env vars: `SENTRY_DSN=… yarn dev`.

CI supplies all of it: `firebase-hosting-merge.yml` sets a job-level `env:` block (with `SENTRY_RELEASE` = the commit SHA, shared by the browser bundle, the Cloud Run service and the uploaded maps), and `firebase-functions-deploy.yml` appends the `SENTRY_*` lines to `functions/.env` after writing the `FUNCTIONS_ENV` blob. They are appended rather than stored inside that blob deliberately: one `SENTRY_DSN` secret then configures all three runtimes, and nobody has to hand-edit an opaque secret to rotate it. `SENTRY_DSN` and `SENTRY_AUTH_TOKEN` are repo **secrets**; `SENTRY_ORG`, `SENTRY_PROJECT` and the sample rates are repo **variables**.

## Gotchas

- **No router auth guard exists** (`src/router/index.ts` is the stock factory). `src/pages/legislation/AGENTS.md` claims `/manage/*` is protected by a guard — that is stale/aspirational. Typing a `/manage/...` URL is not blocked at the route level; rely on Firestore rules and UI gating for the real authorization model.
- TS: `allowImportingTsExtensions` is on (imports may carry `.ts` — don't "fix" them) and `exactOptionalPropertyTypes` is intentionally `false`. The real tsconfig is generated into `.quasar/`; use the path aliases (`stores/…`, `pages/…`, `components/…`, `boot/…`, `layouts/…`).
- Those folder aliases are **no longer framework defaults** — app-vite v3 ships only `@` → `/src` and `#q-app`. They are re-declared in `quasar.config.ts` → `build.alias`, which feeds both Vite resolution and the generated `.quasar/tsconfig.json` `paths`. Delete an entry there and every import using it breaks at typecheck *and* build.
- `build.minify` must stay a **boolean**. v3 forwards it verbatim into the Rolldown config for the SSR webserver bundle, which only accepts `boolean | 'dce-only' | object`, so the otherwise-documented `'terser'`/`'oxc'` values make `quasar build -m ssr` throw.
- ESLint (flat config, type-aware): enforces single quotes and `consistent-type-imports` (use `import type`); deliberately lax on `no-explicit-any`/`no-unused-vars`/`no-misused-promises`.
- **No `debounce` on a QInput people type Chinese into.** QInput's debounce timer runs on into the next IME composition and, when it fires, re-renders the field with the text from before it — on a phone that cancels a 注音 composition mid-character and leaves the field ignoring input until it loses focus. Debounce the model in the page instead (the 字號 box in `DocumentsPageV2.vue`). `src/boot/ime-composition.ts` handles the other half: Quasar not recognising 注音/倉頡/拼音 as composition at all.
- `functions/src/credential.json` (Drive service-account key) and `functions/.env` (`GMAIL_*`, `SENTRY_*`) are **gitignored, not committed**. They exist only as the `FUNCTIONS_CREDENTIAL_JSON` / `FUNCTIONS_ENV` repo secrets, which the manual-dispatch deploy workflow writes into `functions/` — so Functions are deployed only through that workflow (see *Functions deploy and `credential.json`*). Firebase web config is hardcoded inline in `src/boot/vuefire.ts`.
- **`public/fonts/tw-kai/` is generated, not authored.** Printing asks for a Kai face; readers with 標楷體 installed use theirs, and everyone else (every phone) downloads 全字庫正楷體. The 35 MB source TTF is sliced into 68 unicode-range woff2 subsets by `scripts/build-kai-webfont.py` (fonttools, run by hand — `yarn build` does not do it), ordered so the site's commonest characters land in the first slices. Do not hand-edit `public/fonts/tw-kai.css`; re-run the script. `/fonts/**` is served `immutable`, so a regeneration must change the file names.
- Both deploy artifacts (`dist/spa` to Hosting, `dist/ssr` Docker image to Cloud Run) must succeed for a coherent release; the merge workflow's asset shuffle + `index.html`→`main.html` rename is load-bearing.
