# CogitX CMO Frontend — Codebase Guide

This document is a comprehensive reference for **anyone or anything working on this codebase** — human developers and AI coding agents alike. It covers what the app does, how it's built, how the pieces fit together, and the conventions to follow when making changes. Read this before making non-trivial edits.

---

## 1. What this is

A React/TypeScript single-page app: an enterprise "Decision Intelligence" chatbot frontend. Users ask natural-language questions and get answers backed by either a SQL database, a document store, or an auto-routed mix of both, streamed in real time. Answers can include charts, cited sources, and can be exported to an editable PowerPoint deck. There's also an admin surface (chat logs, feedback) and secondary features (dashboards, conversation/message sharing via public links).

Backend: a separate service (not in this repo) exposing a REST + SSE API under `/api/v1`. This repo only consumes that API.

---

## 2. Tech stack

| Concern   | Choice                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------ |
| Framework | React 19 + TypeScript, built with Vite 7                                                               |
| Styling   | Tailwind CSS v4 (`@tailwindcss/vite`, no `tailwind.config.js` — theme lives in `src/index.css`) |
| State     | Zustand (no slices, no middleware beyond`devtools`)                                                  |
| Routing   | `react-router-dom` v7                                                                                |
| HTTP      | `axios` (REST) + raw `fetch` (the one SSE endpoint)                                                |
| Charts    | `recharts`                                                                                           |
| Auth      | `@azure/msal-browser` / `@azure/msal-react` (Azure AD SSO) + backend-issued JWT with refresh       |
| Icons     | `lucide-react`                                                                                       |
| PWA       | `vite-plugin-pwa`                                                                                    |

---

## 3. Getting started

```bash
npm install
npm run dev             # Vite dev server with HMR, http://localhost:5173
```

Requires a `.env` with `VITE_API_BASE_URL` set to the backend origin. The shared API config helper adds `/api/v1` unless it is already present and strips trailing slashes. The production default is `https://paramparah-synthesis.onrender.com`; all service/store code calls relative paths like `/conversations`, `/chat/stream`, `/ppt/generate`. See `.env.example`.

Other scripts:

```bash
npm run build             # tsc -b && vite build — full type-check (project references) + production bundle
npm run type-check         # tsc --noEmit — fast type-check only, use this while iterating
npm test                   # vitest run — unit tests for the stream / recovery / stop logic (src/**/*.test.ts, no DOM)
npm run lint                # eslint .
npm run preview             # serve the production build locally
npm run pre-commit-check    # scripts/check-version.cjs + type-check (run automatically by husky on commit)
```

A `@` → `src` path alias is configured in `vite.config.ts` (`resolve.alias`) but **is not used anywhere in the codebase** — every import is relative (`../../store/chatStore`, etc.). Keep using relative imports; don't mix in `@/...` imports.

---

## 4. Project structure

```
src/
  api/            HTTP client setup (axios instance, fetch wrapper, shared token-refresh logic)
  components/
    chat/         Everything related to the chat UI: message list, markdown rendering, input, modals; `formats/` + `answerCard/` draw a data answer (§5.13)
    charts/       Chart rendering (recharts wrappers, per-type renderers, chart utils/theme)
    icons/        Small shared hand-rolled SVG icon components
    layout/       Header, sidebar, page-level chrome
    ui/           Generic reusable UI (modals, buttons, pagination, toasts)
    *.tsx         Route guards (ProtectedRoute, AdminRoute, Roleguard), ThemeProvider
  hooks/          Reusable React hooks
  pages/          Route-level components (one per route in App.tsx)
  services/       Backend API calls, grouped by domain — plain async functions, no state
  store/          Zustand stores, one per domain
  types/          Domain-scoped type files (anomaly, sse, ppt) — see §7 for when to add here vs types.ts
  types.ts        Core/shared domain types (Message, ConversationInfo, ChartData, etc.)
  utils/          Small stateless helper functions (debounce, blob download, payload normalization)
  App.tsx         Route table + Azure AD SSO bootstrap
  authConfig.ts   MSAL configuration
  index.css       Tailwind v4 theme (`@theme` tokens) + semantic CSS-variable utility classes
```

---

## 5. Architecture

### 5.1 App bootstrap & routing (`src/App.tsx`)

`AppInitializer` runs Azure AD SSO detection (redirect response → cached account silent token → silent SSO → SSO redirect → fall back to login page) before any route renders, then calls into `authStore` to log in against the backend with the acquired Azure token.

Routes split into:

- **Public**: `/login`, `/shared-conversation/:conversationId`, `/shared-message/:messageId` (token-based public sharing, no auth).
- **Protected** (wrapped in `ProtectedRoute`): `/`, `/chat`, `/chat/:conversationId` (main chat, `ChatPage`), `/dashboard/:dashboardId?`, `/settings`. (`/saved-chats` and `/saved-chat/:id` redirect to `/dashboard`: Saved Charts were removed, the dashboard replaces them.)
- **Admin** (`ProtectedRoute` → `AdminRoute`): `/chat-logs`, `/chat-logs/:conversationId`, `/users` (§5.16).

### 5.2 Authentication

Two layers:

1. **Azure AD (MSAL)** — handled in `src/services/azureAuth.ts` + `authConfig.ts`, produces an Azure access token.
2. **Backend session** — `authStore.ts` exchanges the Azure token for the backend's own access token (stored in memory in the store) plus an HttpOnly refresh-token cookie.

HTTP layer (`src/api/`):

- `axios.ts` exports `apiClient`, the axios instance used for all normal REST calls. Request interceptor attaches `Authorization: Bearer <token>`; response interceptor catches 401/403 and triggers a refresh-then-retry.
- `fetchWithAuth.ts` is a raw-`fetch` wrapper used **only** for the `/chat/stream` SSE endpoint, because axios doesn't expose a `ReadableStream` the way that endpoint needs. Same 401/403 → refresh → retry shape.
- `authRefresh.ts` exports a single `refreshAccessToken()` used by *both* clients, with an in-flight-promise guard so two simultaneous 401s (one from each client) don't race and both hit `/users/refresh`, which could contend over the same refresh-token cookie rotation. **Any new HTTP client added to this app must call this shared function, not reimplement refresh.**

### 5.3 State management (`src/store/`)

Every store is a flat Zustand store: `create<State>()(devtools((set, get) => ({...}), { name: '...' }))`. No slices, no persist middleware, no store-to-store subscriptions — if store B needs to react to store A changing, that's wired explicitly from a component (see `ChatPage.tsx`'s `useEffect` that resets `pptStore` when the route's `conversationId` changes).

| Store                   | Owns                                                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chatStore.ts`        | Conversation list, active conversation's`messages`, the SSE streaming action (`sendMessage`), lazy per-message "sources" context fetch, selected source-type/document for the input toolbar |
| `contextStore.ts`     | Campaign/product/document lookups (for @mention autocomplete and the document picker)                                                                                                           |
| `pptStore.ts`         | The single "currently open" exported deck (IR + edit history) for the PPT modal                                                                                                                 |
| `authStore.ts`        | Azure/backend session state                                                                                                                                                                     |
| `preferencesStore.ts` | The user's UI preferences (default answer view, theme, number format): optimistic save to the account with rollback, localStorage copy (§5.14) |
| `chatLogsStore.ts`    | Admin chat-logs view                                                                                                                                                                            |
| `dashboardStore.ts`   | The user's dashboards, a cached board (tiles, limits) per dashboard, tile re-runs through a bounded queue, saving the arrangement (§5.15)                                                       |
| `Visualchartcache.ts` | Chart-data cache                                                                                                                                                                                |

**Selector discipline is a real correctness/performance concern here, not a nice-to-have.** Calling `useChatStore()` with no selector subscribes the *whole component* to *every* field in the store — including `messages`, whose array reference changes on every single SSE token during streaming. `ChatMessage.tsx` and `TypeWriter.tsx` (the per-message-row components rendered once per message in a conversation) were specifically refactored to use per-field selectors (`useChatStore(s => s.messageLoadingId)`) because the whole-store pattern was causing *every message in the conversation* to re-render on *every token* of the one message actually streaming. Follow the selector pattern for any component that lives inside a per-message/per-row render path. Page-level, low-frequency components (most of `src/pages/`) can still use the whole-store destructure; it's not wrong there, just wasteful in a hot loop.

### 5.4 Service layer (`src/services/`)

Plain exported `async function`s per backend domain, calling `apiClient` (or, for the one streaming case, `fetchWithAuth`). No classes, no side effects beyond the HTTP call — state mutation happens in the calling store's action, never inside a service function.

```ts
// pattern used throughout, e.g. documentService.ts
export async function fetchDocuments(query?: string): Promise<DocumentInfo[]> {
    const response = await apiClient.get<{ results: DocumentInfo[] }>('/context/documents', {
        params: { query: query || undefined },
    });
    return response.data.results;
}
```

`chatService.ts` additionally exports `streamChatEvents(response): AsyncGenerator<{event, data}>` — a reusable SSE-frame parser (decode chunks, buffer partial frames, split on blank lines, parse `event:`/`data:` lines). It has no knowledge of event *names*; that dispatch logic lives in `chatStore.ts`. If you add a new streaming feature, extend the `ChatSSEEvent` union in `src/types/sse.ts` and add a `case` to `chatStore.ts`'s dispatcher — don't build a second ad-hoc SSE parser.

**New backend endpoints should get a function in an existing or new `src/services/*.ts` file**, not an `apiClient.get(...)` call dropped directly into a store action. (A few older store actions still call `apiClient` directly inline — that's legacy, don't extend the pattern.)

### 5.5 SSE streaming architecture

`chatStore.ts`'s `sendMessage` action is the entire live-answer pipeline:

1. Calls `chatService.sendMessageStream(...)` to POST `/chat/stream` and get the raw `Response`.
2. Iterates `streamChatEvents(response)` to get typed `{event, data}` envelopes. The parser ignores `:` comment lines (the backend's `: ping` heartbeat), normalises CRLF and releases the reader when done.
3. Casts each envelope to `ChatSSEEvent` (`src/types/sse.ts`, a discriminated union of every event the endpoint can emit) and dispatches via a `switch` statement (not a lookup table — the handlers close over per-call state like `tempAiMessageId`/`serverMessageId`, which made a switch simpler here).
4. Unknown/future event types fall into a `default` branch that `console.debug`s them instead of silently dropping them, so a new or renamed backend event is visible in dev tools rather than invisible.

**A turn does not depend on the connection** (the backend runs it detached; contract: `changelogs/2026-10-17-chat-stream-resilience.md` in `paramparah-backend`). What that means here:

- **Ids first.** The ids arrive in the response headers (`X-Message-ID`, `X-Conversation-ID`) and again in the first `meta` event. The store keeps them as soon as it has them and adopts a new conversation's id (and navigates to `/chat/:id`) immediately, so a page refresh mid-answer lands on a URL that can recover it.
- **Messages are matched by `client_id`, never `id`.** The AI placeholder has a local id until `meta`/the headers give it the real one; `client_id` (also the React key) stays stable for the message's whole life. Every handler and the recovery poll update through it.
- **Failures are in-band.** An `error` event (always followed by `end`) turns the message into `status: "failed"` with a user-safe `error` object, keeping the partial text. A thrown fetch error is mapped by `utils/chatErrors.ts` (`ChatStreamHttpError` for the 400/404/429/503 the server answers *before* the stream opens). `MessageErrorNotice` renders it; Retry resends the raw (still `@`-tagged) `retryQuestion` as a new turn, and `utils/visibleMessages.ts` hides a failed turn once something follows it.
- **Dropped connection → recovery.** If the stream ends without `end` (or the read throws) and the message id is known, `trackGeneratingMessage` polls `GET /chat/messages/{id}` (`services/messagePoller.ts`: ~2s backing off to 5s, gives up after ~5 minutes) and folds the finished row into the message with `withCompletedRow`. A conversation reloaded while an answer is still `generating` does the same.
- **Stop.** `stopGeneration()` is the one entry point (the Send button turns into Stop while `disableInput`, after a confirmation). It marks the message stopped at once, aborts the fetch **and** calls `POST /chat/messages/{id}/stop` — aborting alone does not stop the server, which keeps generating on purpose so a dropped connection can recover. If the stop lost the race with the last token, `reconcileStoppedMessage` shows the finished answer instead. "Stopped" is neutral (a small label, not a red error).
- **Leaving mid-answer.** Opening another conversation or a new chat detaches the running stream (`detached`): it can no longer be stopped from the new view, writes nothing into it, and the finished answer is waiting in the original conversation.

**Backend payload shapes for this endpoint have drifted from what was documented in hand-off notes more than once** (the `context` event's shape changed from a `semantic_context`-wrapped envelope to a flat one; the persisted vs. live shape of source-routing context diverged; the PPT `/edit` response shape needed defensive handling too). Where a payload's exact shape is uncertain or has a history of drifting, prefer a small normalizer function over hard-trusting a hand-off doc's example — see `src/utils/messageContext.ts`'s `normalizeMessageContextPayload`, which accepts either shape it's seen in practice. Verify against a real captured response when you can, rather than coding purely from a spec doc.

### 5.6 Chat message rendering pipeline

```
ChatPage.tsx
  → ChatMessage.tsx        (React.memo — re-renders only when its `message` prop actually changes)
    → TypeWriter.tsx's TypewriterMessage   (React.memo)
      → MarkdownRenderer.tsx
        → MarkdownTable.tsx (tables, and the shared inline-markdown/citation-chip renderer)
      → Chart.tsx           (when the message has chart data)
```

For `React.memo` on `ChatMessage`/`TypewriterMessage` to actually do anything, every callback prop `ChatPage.tsx` passes down to them must be referentially stable (`useCallback`) — otherwise React sees a "new" prop every render and the memo comparison always fails. This is why `ChatPage.tsx` wraps `onFollowUpClick`, and why `useAnomalyWebSocket.ts`'s `openInsightsModal` is `useCallback`'d.

`MarkdownRenderer.tsx` is a **hand-rolled line-by-line markdown parser** (not a library — there's a `react-markdown` dependency in `package.json` but it isn't used for chat messages). It parses `content` into a flat array of React elements **in true source order**, memoized via `useMemo` keyed on `content` (plus the citation-click callbacks). It used to bucket parsed blocks by type (tables, lists, paragraphs, headers, ...) into six separate arrays and lay them out with fixed CSS `order: 1..7` — this silently reordered content relative to what the backend actually sent (a table anywhere in the message text always rendered near the top, regardless of where it appeared in the source). **Do not reintroduce type-based bucketing with CSS `order`.** The one legitimate exception to "render in source order" is the follow-up-questions section, which is deliberately always rendered last.

`renderInlineMarkdown` (in `MarkdownTable.tsx`) handles two independent inline-citation systems in the same text: `[s1]`-style why-mode reasoning citations (purple) and `[C1]`-style document-source citations (blue), routed to different click handlers and different popups (`CitationStepPopup.tsx` vs `SourcesModal.tsx`). They're kept as fully separate regex/callback pairs rather than merged, since they open different modals with different data shapes.

Chart placement inside a streamed message uses `Message.hasChart: boolean` + `Message.chartInsertedAtLength: number` (a client-tracked character offset into `content`, captured the instant the `chart_data` SSE event arrives) — not a text marker. A literal `":::CHART_WIDGET:::"` marker still exists as a **read-only legacy fallback** in `TypeWriter.tsx` (`usesLegacyMarker = message.hasChart === undefined`) for messages persisted before the flag existed. New code should never *write* that marker — only read it as a fallback.

**One question, one query, one chart.** A data answer is one message with its own `chart_data` / `sql_query` (and the `:::CHART_WIDGET:::` marker in `content`). A data planner that split a question into several steps (SSE `plan_ready` / `section_marker`, `Message.data_plan` / `data_sections`, a per-step card UI and `section_id` on paginate / export / save-chart) existed from 2026-07-27 to 2026-10-16 and was removed together with the backend's planner (see `changelogs/2026-10-16-remove-data-planner.md` in `paramparah-backend`); do not reintroduce per-section state here. `response_source` can still be `"both"` on rows written before that: they render like any other answer (`SourceBadge` shows both icons, the Sources modal's generic branch shows the SQL and the documents).

`Message` (`src/types.ts`) mixes persisted/domain fields with transient streaming-only UI state on one interface, rather than a separate view-model type. Be careful adding streaming-only fields here: a `displayContent`/`isTypewriting` pair for a planned character-reveal typing effect was added at some point, never actually wired up (nothing ever set `isTypewriting: true` outside of dead code), and sat around for a while as dead state plus a render branch that never executed, before being removed. If you add streaming-only state, make sure something genuinely sets *and* reads it.

### 5.7 Source routing (structured / unstructured / auto) and citations

The backend can answer from a SQL database, from documents, or auto-route between them (`source_type: 'structured' | 'unstructured' | 'auto'`, plus optional `document_name` scoping). This is surfaced in the UI as:

- `AnswerSourceMenu.tsx` — a single dropdown trigger button in the chat input toolbar (not a segmented control — that was an earlier iteration, replaced after UX feedback) letting the user pick Auto/Data/Documents and, in Documents mode, a specific document (fetched via `documentService.fetchDocuments`).
- `SourceBadge.tsx` — a small db/doc icon on each AI message, driven by `Message.response_source`, which arrives live via a dedicated `response_source` SSE event (not by inferring it from other data).
- `SourcesModal.tsx` — a "Sources" chip on each message opens this modal showing the structured (SQL query, matched KPIs, business rules — deliberately *not* full table/column schemas, which are too heavy/technical) or unstructured (matched documents, cited chunks) context behind the answer.

**Full sources context is fetched lazily**, not pushed inline via SSE — `GET /context/messages/{id}` is called on demand when the user opens the Sources panel (`chatStore.ts`'s `fetchMessageContext` action), and the modal opens immediately with a loading skeleton rather than waiting on the network call before showing anything (avoids a dead-feeling delay on click).

### 5.8 Charts (`src/components/charts/`)

`Chart.tsx` is the main chart component, switching between per-type renderers in `renderers/` (`BarRenderer`, `LineRenderer`, `AreaRenderer`, `PieRenderer`, `ScatterRenderer`) plus dedicated `HeatMapChart.tsx`/`MetricCard.tsx` for those two types. It normalizes two backend data shapes (legacy vs. "v2") via `normalizeChartData` in `chart.utils.ts`.

Export/download (CSV, JSON, chart-as-SVG-image) goes through shared helpers in `src/utils/downloadBlob.ts` — `downloadBlob(content, type, filename)` and `base64ToBlob(base64, type)`. **Reuse these for any new file-download feature** rather than re-implementing the blob → object URL → anchor click → revoke sequence inline (this had drifted into three near-duplicate copies before being consolidated).

### 5.9 PowerPoint export/edit (`ExportPptButton.tsx`, `ExportPptModal.tsx`, `pptStore.ts`, `pptService.ts`)

A conversation with messages can be exported to a PPTX deck (`POST /ppt/generate`, given a `conversation_id` + title/subtitle) and then iteratively refined with natural-language edit prompts (`POST /ppt/edit`, given the deck's IR + a prompt) without leaving a single modal. `GET /ppt/scope` reports which edit operations are actually supported, shown as a non-blocking hint.

Key contract detail: the response's `ir` (intermediate representation) must always be treated as the new source of truth and never merged with a previous one — each `/edit` call chains off whatever `ir` the *previous* call returned. `pptStore.ts` enforces this by simply replacing `ir` wholesale on every successful call, and resets entirely (`reset()`) both when the modal closes and when the active conversation changes, so a deck never leaks across conversations.

Preview is done via Microsoft's Office Online Viewer (`view.officeapps.live.com`) embedded in an iframe pointed at the backend's `download_url` (a SAS-token blob URL) — this only works when the backend actually uploaded the deck to blob storage; the `pptx_base64` fallback (raw bytes, used when upload is disabled/unconfigured) can only be downloaded, not previewed this way.

### 5.10 Modals

Two generations coexist — **use the current convention for anything new**:

- *Older* (`ShareModal.tsx`): inline overlay `<div>` (no portal), `rounded-lg`.
- *Current convention* (`SourcesModal.tsx`, `AnomalyModal.tsx`, `InsightsModal.tsx`, `ExportPptModal.tsx`, `CitationStepPopup.tsx`): `createPortal(..., document.body)`; a separate backdrop element (`fixed inset-0 backdrop-blur-sm bg-black/40`, click-to-dismiss); a `pointer-events-none` centering wrapper whose card itself is `pointer-events-auto` (so the backdrop swallows outside clicks while the card doesn't); `rounded-2xl` card; an `Escape`-key listener via a `useEffect`; `animate-in slide-in-from-bottom-4` entrance.

### 5.11 Styling system

Tailwind v4, configured entirely in CSS (`src/index.css`) via `@theme` — there is no `tailwind.config.js`. Two layers:

1. **Brand color scale** — `--color-cogitx-purple-{50..900}`, `--color-cogitx-light-*`, `--color-cogitx-dark-*`, etc., defined once in `@theme`.
2. **Semantic, theme-aware tokens** — `--bg-primary`, `--bg-secondary`, `--bg-card`, `--bg-input`, `--bg-hover`, `--border-color`, `--text-primary`, `--text-secondary` are defined under `:root` (light values) and redefined under `.dark` (dark values), then exposed as ordinary utility classes in an `@layer utilities` block: `.bg-primary`, `.text-primary`, `.border-default`, etc.

**Almost every component in this codebase styles itself with the semantic classes** (`bg-card`, `text-secondary`, `border-default`, `bg-hover`) rather than raw Tailwind grays, specifically so the app works in both light and dark mode without per-component dark: variants. Follow this — use `bg-card`/`text-primary`/`border-default`/etc. instead of `bg-white`/`text-gray-900`/`border-gray-200` in new UI, unless you have a specific reason to hardcode a color (e.g. severity/status colors like red/green/amber, which are used as literal Tailwind colors throughout since they're not theme-dependent).

Dark mode itself is toggled by adding/removing a `.dark` class on the root element, managed by `ThemeProvider.tsx` (`system` / `light` / `dark`, persisted to `localStorage`). The user's choice is also saved on their account and applied by `PreferencesSync` (§5.14); an inline script in `index.html` sets the class before the first paint so a dark-mode user does not get a light flash.

### 5.12 Types organization

`src/types.ts` holds core/shared domain types used across many features (`Message`, `ConversationInfo`, `ChartData`, source-routing types, etc.). Newer, self-contained feature domains get their own file under `src/types/` instead of growing `types.ts` further: `anomaly.ts`, `sse.ts`, `ppt.ts` are the precedent. **Follow that split**: a handful of types used by one feature area → `src/types/<feature>.ts`; a core chat/message concept other features will reference → `types.ts`.

### 5.13 The answer card: response formats and visual snapshots (`components/chat/formats/`, `components/chat/answerCard/`)

Contract and rationale: `changelogs/2026-10-18-response-formats-and-visuals.md` in `paramparah-backend`. A data answer is stored in one of two shapes, told apart by `chart_data.version === 2`:

- **A visual snapshot** (`{version: 2, title, layout, as_of, facts, table, default_view?, refreshed_at?}`): the backend's LLM-written visual spec plus exact numbers (`facts`) and the table it computed from the rows. `utils/snapshot.ts` (`isSnapshot`, `mergeSnapshotPage`, `tableInLegacyShape`, `refreshedAt`) is the one place that reads it. It is drawn by **`answerCard/FormatCard`**: the visual for the answer's format (stat tiles, leaderboard, trend lines, a trend over periods, delta cards, grouped bars, share bars) with a Visual | Table toggle, or just the table when `facts` is `null` (`table_only`, a list). `FormatActions` (Pin / Save / Export) is the card's toolbar.
- **The older shape** (`chart_type`, `chart_data`, `table_data`, ...): drawn by the generic `charts/Chart.tsx` widget exactly as before. Old answers are never converted.

`answerCard/answerKind.ts` (`resolveAnswer` for a chat message, `resolveStoredAnswer` for a pinned tile) decides which; `TypeWriter` places the card where the chart widget used to go, and `Visualchartcard` (the card of an open dashboard tile) does the same for pinned answers. `Message.response_format` (`utils/responseFormat.ts`) comes from the `response_format` SSE event and the stored row; an unknown or missing value is `legacy`.

`components/chat/formats/` is **portable**: it imports only `react`, `recharts`, `lucide-react` and itself (`portability.test.ts` fails if that changes). The two files that touch this application are `theme.ts` (every colour: it reads the `--viz-*` and `--black-*` variables of `index.css`, so both themes work) and `formatAdapter.ts` (number formatting through `charts/chart.utils.ts`). See its `README.md`. Do not add business words or colours elsewhere in that folder.

**Highlight chips** (`formats/facts.ts` `highlightsFromFacts`, drawn by `HighlightChips`) are a summary, not a list: a trend with up to three metrics gets a peak and a change chip per metric; with **more than three** (`MANY_SERIES`), every chart already marks its own peak and low, so the chips say what stands out instead: the biggest gain, the biggest drop, and how many rose ("All 5 up" / "4 of 5 up"), as a comparison with many measures does. Nothing in a chip is the model's wording: the names are the spec's labels, the numbers are code-computed.

**A trend needs three points** (`readFacts`); the backend draws fewer as a comparison of the periods (`DeltaCards`). When the last period is still running (`in_progress` on a measures comparison, optional: older answers lack it) the card shows its figure but does not compare it ("October is still in progress, so it is not compared with the finished September"), and the only chip is "October in progress".

**Server-side table.** `charts/ChartTable.tsx` takes `onFetchRows(message_id, FetchRowsParams, append)`: paging, search, sort and column filters are then asked of the backend (`GET /chat/paginate/{id}`, `/dashboards/chart/{id}` with `search`, `sort_by`, `sort_dir`, `column_filters`), which applies them to the whole result. While the complete unfiltered result is already on the client the table filters and sorts in memory instead (no request). Only text columns are offered a filter box in this mode (the backend ignores the others). Without `onFetchRows` (read-only views: shared links and the admin logs, which cannot fetch someone else's pages) the table works on the rows it was given, as it always did. The stores merge a page into the answer: `chatStore.paginateTable(id, params, append)` and `Visualchartcache.fetchChart`; a snapshot keeps its `facts` and `default_view`, an older shape is replaced (`carryDefaultView` keeps the tab).

**Refresh.** `answerCard/RefreshControl` (in the answer's action row, only where the page can act on it) calls `chatStore.refreshMessage` -> `POST /chat/{id}/refresh`: the table and numbers are re-run, the written text is not ("Data refreshed 14:32").

### 5.14 User preferences, chat history and the chat page (`preferencesStore.ts`, `SettingsPage.tsx`, `ChatHistory.tsx`, `SidebarUserMenu.tsx`)

**Preferences** live on the account (`users.preferences` in the backend, delivered with `/users/me`, saved by `PATCH /users/me/preferences`, `services/userService.ts`). `store/preferencesStore.ts` holds them with defaults (`answerView: 'visual'`, `numberFormat: 'indian'`, `theme` unset = this device keeps its own): `setPreference(key, value)` applies the change at once, saves it, and puts only that key back (returning `false`, so the caller can toast) if the save fails; `hydrate(user.preferences)` applies the account's values at login (the account wins). One localStorage copy (`cogitx-preferences`, wiped on logout) makes the first render right before `/users/me` has answered. `components/PreferencesSync.tsx` (mounted in `App.tsx`) is the only place that connects the auth store, the preferences store and `ThemeProvider` (no store-to-store subscriptions). `pages/SettingsPage.tsx` (`/settings`) is where they are changed: Theme, Open answers on (Visual | Table), Large numbers (Indian lakh/crore or international K/M/B, each with a live example). Add a new preference by adding its key to `UserPreferences` (backend schema and `types.ts`), `Preferences`, `WIRE_KEY`, and a row on the Settings page.

- **Answer view.** `answerCard/cardView.ts` `initialCardView(facts, chartData, requested, preferred)` decides which side a card opens on: no visual -> table; a pinned side (`requested`: dashboards always open on the visual) -> that; a question that asked for a side (`chart_data.default_view_explicit`, written by the backend only for "as a table / as a chart") -> the backend's `default_view`; then the user's preference; then the format's own default. `TypeWriter` passes `preferredView` only where the page can act on the answer (`showSaveChart`: the chat page), so shared links and the admin logs ignore it. When a card is showing a side other than the preference, a small "Always open on Table|Visual" button next to the toggle saves it.
- **Number format.** `utils/numberFormat.ts` holds the current format as a module-level setting (the store sets it); `charts/chart.utils.ts` `abbreviateNumber` / `autoFormatValue` read it, so charts, tables and the answer card follow it. It is not React state: a view picks it up when it next renders (Settings is its own page, so that is the next visit). Text the assistant wrote keeps the units it was written in.

**Chat history** (`components/chat/ChatHistory.tsx`, inside `layout/Sidebar.tsx`): the chat list is searched by title on the server (`GET /conversations?search=`, two characters or more, debounced; `chatStore.searchConversations`), ordered by `utils/groupConversations.ts` (pinned chats first, under one "Pinned" heading, then the rest as one plain list by last activity; deliberately no Today / Yesterday date headings, they took too much room; the backend sends naive UTC timestamps, `parseServerDate` reads them as UTC), and the row menu can Pin / Unpin (`chatStore.pinConversation`, optimistic, `PUT /conversations/{id}/pin`). The badge shows the server's real total (`conversationsTotal`), not the pages loaded. The list is the scroller (the sidebar gives it a bounded height), so scrolling to the end loads the next page. Rename and delete throw on failure so the toast tells the truth. The admin Chat Logs view stays flat and unsearched. The page title of the open chat is remembered by `ChatPage` for as long as it stays open, because a search can drop it from the list.

**Sidebar footer** (`layout/SidebarUserMenu.tsx`): only the signed-in user (avatar, name, email). Clicking it opens a menu with Settings, Chat Logs and Users (`role === 'superadmin'` only) and Log Out; Escape or a click elsewhere closes it. On the collapsed rail it is just the avatar and the menu opens beside it.

**Chat page scrolling** (`pages/ChatPage.tsx`, `utils/chatScroll.ts`): a question just asked is scrolled to the top of the chat (with `MESSAGE_SCROLL_MARGIN` above it, so it never touches the header) and the page leaves blank room (`tailSpacerHeight`) after a still-short answer so there is something to scroll against; the room shrinks as the answer grows. The "scroll to bottom" arrow is offered only when content (not that blank room) is below the fold (`isContentBelowFold`), and sits in a zero-height `sticky bottom-3` row at the end of the scroll area, so it is always just above the input. The input stays editable while an answer is generated (only sending is held back; Send is the Stop button). The `@` hint under the input is `utils/mentionHint.ts`, built from the semantic layer's dimension labels.

### 5.15 Dashboards (`pages/DashboardPage.tsx`, `components/dashboard/`, `store/dashboardStore.ts`)

Contract and rationale: `changelogs/2026-10-20-dashboard-board.md` in `paramparah-backend`. A dashboard is a **board of tiles**, not a column of answer cards. A tile is a pinned answer (`dashboard_visuals` row): a slim copy of its last run (title, facts, the first rows of the table) that the board endpoint (`GET /dashboards/{id}/tiles`) returns **without running any query**, so a board paints at once. The full card, with its table, opens when a tile is clicked (`TileDialog` -> `charts/Visualchartcard`, which loads `GET /dashboards/chart/{id}` fresh).

- **The open dashboard is the route** (`/dashboard/:dashboardId?`; no id goes to the one opened last, `cogitx-last-dashboard`, else the first). `store/dashboardStore.ts` caches one board per dashboard (`boards[id]`), so going back shows it at once and revalidates quietly; the newest request for a board wins. `reset()` runs on logout (`PreferencesSync`), together with the chart cache.
- **Tiles** (`components/dashboard/`): `tileModel.ts` decides what a tile is (`tileView`: facts of a visual answer -> `kpi | trend | ranking | breakdown | comparison`, otherwise its table; the older chart shape is a table too) and its default size (`defaultSize`); `tileData.ts` works out what each compact body says (the same formatters as the answer card, so the user's number format applies); `TileBodies.tsx` draws them (`KpiBody`, `SparkBody`, `RankBody`, `DonutBody`, `DeltaBody`, `MiniTableBody`). A trend tile's big figure says what it is (`TrendSummary.basis`): the **total** of the complete periods for a measure whose facts say `aggregation: 'sum'` (so "Total Sales" on a daily line is the sales of the whole range), otherwise the **latest** complete value (an average or a rate cannot be added up; an answer stored without an aggregation keeps the latest value), tagged "total" / "latest" with the range on hover. A medium or large trend tile also marks the line's peak and low and writes their values (`Peak ₹84.1 K`); it has no value axis on purpose (the rest of the values are on hover), and a one-row tile is a plain line. A small or wide tile is one grid row high, so those bodies drop the extra lines (`isCompact`); anything that still does not fit is clipped, and `TileBoundary` keeps one tile that throws from blanking the page. This folder is **not** inside `chat/formats/` on purpose: that folder's portability test forbids what these files import.
- **The grid** (`DashboardGrid.tsx`, `tileSizes.ts`): equal columns (1 / 2 / 4 by the board's own width, `columnsFor`), rows of a fixed height, four sizes: S 1x1, W 2x1, M 2x2, L 4x2. A tile has the size the user chose (`size`) or the default for its kind. **Customize** shows a drag handle and a size picker; tiles are reordered with `@dnd-kit` (pointer and keyboard). Order and sizes apply at once and are saved a moment later in one request (`PUT /dashboards/{id}/layout`, `reorder.ts`); a refusal reloads the saved board and tells the user.
- **Freshness** (`freshness.ts`, `refreshQueue.ts`): each tile says when its numbers were last run ("Updated 5m ago") or why the last re-run failed and from when the numbers are. A tile older than the server's `stale_after_seconds` is re-run in the background **when it first scrolls into view** (`useOnFirstVisible`); **Refresh all** and each tile's menu re-run on demand. Re-runs go through a queue that never has more in flight than the server's `refresh_concurrency`; a failed re-run keeps the tile's numbers. Because the visibility trigger is an IntersectionObserver, a board in a hidden browser tab waits until it is shown.
- **Empty pages** (`DashboardStates.tsx`): with no dashboard, and with a dashboard nothing is pinned to, the page shows a faint sketch of a board (outlines of a figure, a trend, a ring and a ranking; dashed when the dashboard exists) and the three steps that fill one (ask, pin, keep it fresh), with one clear button. A tile opened before its card has loaded shows a loader: `charts/Visualchartcard` treats "nothing cached and no failure" as loading, and the page clears a tile's cached card **when the tile is opened** (`onOpenTile`), never from inside the dialog (an effect there ran after the card had started its request and wiped its loading flag).
- **Pinning** (`ui/DashSelectionModel.tsx`, `store.pinVisual`): the modal loads the user's dashboards itself, shows "7 of 12 tiles", and reports the real outcome: pinned (with a "View dashboard" action), already on that dashboard, or the backend's reason (`dashboard_full`, the answer not finished). For an answer with a period, the modal also says what the tile does with it (keep moving, or stay on these dates: section 5.17). Errors are `DashboardApiError` with the backend's `code` (`services/dashboardService.ts`).
- **Gotchas.** `useToast().toast` is a new object on every render, so never list it in an effect's dependencies (showing a toast re-renders the provider and would re-run the effect for ever; `DashboardPage` keeps it in a ref). The semantic classes (`bg-card`, `text-secondary`...) are plain CSS: no variants or alpha forms (`md:bg-secondary`, `text-secondary/70` generate nothing).

### 5.16 The login page, guests, and the Users page (`pages/LoginPage.tsx`, `components/auth/`, `pages/UsersPage.tsx`, `components/users/`, `store/userAccessStore.ts`)

Contract and rationale: `changelogs/2026-10-21-user-access.md` in `paramparah-backend`. Two ways in: **Microsoft** (the organisation's own accounts, unchanged) and **email + password** for **guests**, people a superadmin added. A guest is a user with a password and the plain `user` role (no extra column: Microsoft accounts have no password). There is deliberately **no sign-up and no forgot-password**: access is given, and a new password is set, by a superadmin.

- **Login page** (`LoginPage.tsx`, `components/auth/`): `AuthShell` is the frame: on a large screen a dark brand panel (a gradient in the application's slate: the "CogitX" logo with the product name **Synthesis** beside it, as in the sidebar, then a badge, the headline and three glass cards; dark in both themes) next to the form, with the light / dark switch (`ThemeToggleButton`) at the top right and a one-line footer; on a phone the same logo and name sit above the form. `SignInCard` is the form itself (no box around it) = `MicrosoftButton` + divider + `PasswordForm` (email and password fields with a mail / lock icon inside, rounded corners, a slate Sign in button), with one `AuthNotice` (`role="alert"`, dismissible) at the top for whichever failed. The look follows the semantic layer's login page, in this application's palette (the `--btn-black` / `bg-input` / `border-default` tokens, never the semantic layer's purple). The page only does the signing in (the Microsoft popup / redirect flow is as it was); the cards draw what they are given, so they are render-tested on their own.
- **Failure text** (`signInMessages.ts`): the store puts the reason **in words for the user** in `authStore.error` (`describeSignInError`; a closed Microsoft window is `describeMicrosoftClientError` and is not shown as an error). The backend's wording is used only for "Incorrect email or password" and "Inactive user" ("Your access has been blocked..."); anything else (a token library's message) is replaced by a plain line. `axios.ts` is unchanged: a wrong password is a 400, which its refresh interceptor ignores; **keep new sign-in and password endpoints off 401/403 for "wrong input"**, because the interceptor reads those as an expired session.
- **Users page** (`UsersPage.tsx`, superadmin only: `AdminRoute`, "Users" in `SidebarUserMenu`): every account (`GET /admin/accounts`), search and an All / Microsoft / Guests filter, with the newest request winning (`userAccessStore`). **Add guest** and **New password** use `GuestDialog`: an email (new guest) and an optional password (empty = the server generates one), then `CredentialsPanel` ("Share these credentials": copy email, copy password, copy a ready-to-send message). **The password is shown once**, so in that step only "Done" closes the dialog. **Block / Unblock** applies to everyone but you (a blocked user is signed out and cannot sign in again); a Microsoft user's role is shown, not edited, because Azure AD sets it at every sign-in. `userAccessStore.reset()` runs on logout.
- **Changing your own password** (`auth/ChangePasswordDialog.tsx`, rules in `passwordRules.ts`): a "Password" row in Settings, only when `user.has_password` (`GET /users/me`). A guest who forgot theirs asks a superadmin for a new one.

### 5.17 Time periods (`components/period/`, `utils/period.ts`, `store/periodStore.ts`, `services/periodService.ts`)

Contract and rationale: `changelogs/2026-10-22-time-periods.md` and `CODEBASE.md` §4.5 in `paramparah-backend`; the organisation's calendar rules (fiscal-year start, time zone, week start...) are set in the semantic layer's **Workspace Settings -> Calendar**. The backend does **all** the calendar arithmetic (extraction from the question, resolution to dates, binding into the SQL, re-resolution at every refresh); **nothing in this folder computes a date from a calendar rule**. It reads what the backend sends and sends back what the user picked.

- **What arrives**: every new data answer carries `chart_data.time_period` (a snapshot's top-level field, also in a tile's slim copy): `{status: bound|unbound, editable, reason, edited, periods:[{name, range_text, start, end, mode: rolling|fixed, can_roll}], text_range, summary_range}`. `utils/period.ts` `readPeriod` validates it (anything unreadable or empty is "no period"; a missing flag is the cautious value); `types/period.ts` has the shapes. Answers made before the feature, and questions that named no period, have none and look exactly as they did. `mergeSnapshotPage` keeps `time_period` when a table page arrives (the dates belong to the whole result, not to the page).
- **The chip** (`PeriodChip.tsx`): the name and the dates ("This financial year to date: 1 Apr - 18 Oct 2026"), a mark when the period moves with the date, an "edited" badge when the user changed it, and a pencil when it can be changed (it is then a button). It sits under the heading of `FormatCard` (chat, the card of an open tile) and, on every tile, as the dates alone in the status line under the title ("17 Oct 2026 · Updated 1m ago"; a chip of its own there would take a row from a small tile and push its number out of view). The dates are never broken across lines. An answer whose dates were written into its own query (`unbound`) shows them with a lock and the reason as its tooltip: it cannot be changed, and a tile made from it cannot roll. **Without `onEditPeriod` the chip is read-only** (shared pages, the admin logs): only the owner's chat page and dashboard pass it.
- **The picker** (`PeriodDialog.tsx`, loaded on first use through `LazyPeriodDialog.tsx`, so the card modules do not pull the options store and its requests into every render and test): a portalled dialog (a bottom sheet on a phone), **Quick pick** (the backend's `GET /periods/options`: quick picks, weeks, months, fiscal quarters and years, each with its dates today; searchable; cached 10 minutes in `periodStore`) or **Custom range** (two native date fields, validated against the organisation's limits). For a period that moves, a choice **Keep it moving / Fix these dates**; a custom range is always fixed. "Back to the original" appears when the answer was changed. Apply runs the query on the backend (no LLM call) and **nothing changes if it fails**: the dialog stays open with the backend's sentence. The decisions (what is picked, whether it can be applied, what is sent) are in `periodPicker.model.ts`, pure and unit-tested.
- **Editing in place**: `chatStore.editMessagePeriod` (`PUT /chat/{id}/period`, shares `refreshingId` with Refresh so only one answer is being replaced), `dashboardStore.editTilePeriod` (`PUT /dashboards/{d}/visuals/{v}/period`, the tile shows as refreshing meanwhile; the page then replaces the open card's cache entry). The answer is replaced as a whole (`carryView` keeps only the tab it opens on: **facts from the old dates must never sit beside the new rows**). The written summary above the card is not rewritten, so `PeriodNotice` says which dates it describes whenever `summary_range != text_range` (after an edit, or after a rolling period moved).
- **Late pages**: a table page (paging, search, sort) asked for the old dates can arrive after the dates changed. `chatStore.paginateTable` and `Visualchartcache.fetchChart` compare `periodKey(readPeriod(...))` before and after the request and drop the page if it moved; `FormatCard` also keys the table by it so search, sort and loaded pages start over with new dates.
- **Dashboards**: pinning (`DashSelectionModel`, given the answer's period by `FormatActions`) asks whether a moving period keeps moving (`period_mode`, default rolling) and says so when the dates are fixed or cannot move. A tile's own menu has **Change period...**. `Tile.period_stale` (a moving period whose dates would differ if run today) makes `isStale` true, so the board re-runs such a tile when it is opened even if its last run is recent. Refresh on a chat answer says "Now showing ..." when a moving period moved.
- **Tests**: `periodPicker.model.test.ts`, `period.test.ts`, `period.render.test.ts` (chip, notice, dialog), `periodSurfaces.render.test.ts` (card and tile), and period cases in the three stores' tests, `snapshot.test.ts` and `boardLogic.test.ts`. Fixtures: `components/period/periodFixtures.ts` (dates of a fixed "today", 18 Oct 2026, on an April-March year).

---

## 6. Coding conventions (read before editing)

- **Use store selectors in hot-path components.** Any component rendered once per chat message (or otherwise inside a list that re-renders frequently) should select individual fields from Zustand stores (`useChatStore(s => s.someField)`), not destructure the whole store. Whole-store destructuring is fine in page-level/low-frequency components.
- **`React.memo` and stable callback props are a pair.** If you wrap a list-item component in `React.memo`, every function prop the parent passes to it needs to be `useCallback`'d (or otherwise stable) — a fresh closure every render defeats the memo silently, with no error to tell you it didn't work.
- **New API calls belong in `src/services/`** as plain async functions on `apiClient`, following the existing per-domain file convention — not inlined into a store action.
- **Reuse `downloadBlob`/`base64ToBlob`** (`src/utils/downloadBlob.ts`) for any file-download feature.
- **Treat backend SSE/JSON payload shapes as potentially uncertain** until verified against a real captured response, especially for anything recently added — this API has had documented shape drift more than once. Prefer a small normalizer over hard-trusting a spec/hand-off doc's example payload for nontrivial structures.
- **Never reintroduce CSS-`order`-based content layout.** Render parsed or streamed content in the order it was produced. If something genuinely needs out-of-order placement, make it one explicit, named exception (like the follow-up section), not a general mechanism.
- **Use the semantic theme classes** (`bg-card`, `text-primary`, `text-secondary`, `border-default`, `bg-hover`, `bg-secondary`) instead of raw Tailwind gray/white/black utilities, so new UI respects dark mode automatically.
- **Use the current modal convention** (`createPortal` + backdrop/pointer-events split + `rounded-2xl` + Escape handling) for any new modal — see §5.10.
- **Relative imports only** — don't introduce the unused `@` alias into an otherwise-relative codebase.
- **Don't add dead/unwired state.** If you add a field to `Message` or a store meant to support a specific behavior (e.g. a UI effect, a loading flag), make sure something in the live code path actually sets *and* reads it before merging — this codebase has had real dead-code incidents from partially-wired features.
- **Before considering a change done**: `npm run type-check`, `npm test` and `npm run build` should all pass. The unit tests (`vitest`, pure logic only — no DOM, no network) cover the SSE parser, the poller, the error mapping and the chat store's stream / failure / recovery / stop paths with scripted fake streams; everything visual still needs manually exercising the actual UI/flow you changed — don't claim a feature works without having actually clicked through it (or explicitly stating you couldn't, e.g. due to missing credentials).

---

## 7. Adding a new feature — where things go

As a quick checklist when adding something non-trivial:

1. **New backend endpoint(s)** → new or extended file in `src/services/`, typed request/response interfaces.
2. **New types** → `src/types.ts` if broadly shared, otherwise a new `src/types/<feature>.ts`.
3. **New client-visible state** → a new Zustand store in `src/store/` if it's a genuinely separate domain (see `pptStore.ts` for a recent, minimal example), or an addition to an existing store if it's tightly coupled to that store's existing domain (e.g. source-type selection lives in `chatStore.ts` because it directly parameterizes `sendMessage`).
4. **New streaming event** → add to the `ChatSSEEvent` union in `src/types/sse.ts`, add a `case` in `chatStore.ts`'s dispatcher.
5. **New modal** → follow §5.10's current convention; model it on `SourcesModal.tsx` or `ExportPptModal.tsx`.
6. **New per-message chat UI** → thread new props through `ChatMessage.tsx` → `TypeWriter.tsx` → `MarkdownRenderer.tsx` as needed, keeping the `React.memo`/`useCallback` stability chain intact (§5.6).
