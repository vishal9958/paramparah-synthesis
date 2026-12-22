# CogitX CMO Backend — Codebase Guide

This document is the single reference for understanding, extending, and safely
modifying this backend — for both human developers and AI coding agents. It
covers architecture, request flow, every major subsystem, configuration, and
the coding conventions this codebase follows. Read this before making
non-trivial changes.

If something here goes stale, **fix the doc in the same PR/commit** that makes
it stale — an out-of-date architecture doc is worse than none.

---

## 1. What this service is

A FastAPI backend that lets users ask natural-language questions and get
answered from three kinds of sources:

- **Structured data** — a SQL database, answered via NL→SQL generation + execution.
- **Unstructured data** — uploaded documents, answered via retrieval + citation-grounded synthesis.
- **Auto** — an external "semantic layer" service decides which of the two fits the question.

It also supports a **"why" investigation pipeline** (multi-step root-cause
analysis over structured data) and a **PowerPoint generation pipeline** that
turns a conversation into an editable deck.

All of the actual schema knowledge, KPI definitions, business rules, and
document retrieval live in an **external service** ("the semantic layer") that
this backend calls over HTTP — this backend does not own that logic, it only
consumes it. See §5.

---

## 2. Tech stack

| Concern | Choice |
|---|---|
| Web framework | FastAPI |
| ORM / migrations | SQLAlchemy + Alembic (MySQL app DB) |
| Agent orchestration | LangGraph (two separate compiled graphs — see §4) |
| LLM framework | LangChain (`langchain-openai`, `langchain-anthropic`) for graph nodes; raw `openai` SDK for the PPT edit tool-calling layer |
| LLM providers | Azure OpenAI (default "large llm" for almost everything) + Claude Sonnet via Azure AI Foundry (optional override for two specific tasks) |
| Source data DB | Separate SQL Server (MSSQL via `pyodbc`), read-only, queried via generated SQL |
| Auth | JWT (`python-jose`), OAuth2 password bearer + Azure AD login variant |
| Deck rendering | `python-pptx` (native PPTX shapes/charts, not images) |
| Blob storage | Azure Blob Storage (deck downloads) |

### Render deployment

The backend runtime is pinned to Python `3.12.8` in `.python-version`.
Set the Render service root directory to `paramparah-synthesis-backend-main`
and use this build command so pip prefers available binary wheels:

```sh
pip install --prefer-binary -r requirements.txt
```

`ormsgpack==1.10.0` is pinned in `requirements.txt` and provides a Linux
CPython 3.12 wheel.

---

## 3. Repository layout

```
app/
  main.py                 FastAPI app instance, CORS, router registration
  core/
    config.py              Settings (env-driven) — single source of truth for all config
    security.py             Password hashing / JWT helpers
    logging_config.py       Logging setup
  api/
    deps.py                 get_db, get_current_user, admin guard, pagination dep
    endpoints/               One router module per resource (see §8 for the list)
  db/
    base.py, session.py      App DB (MySQL) engine/session
    source_db.py             Source DB (MSSQL) — lazy singleton SQLDatabase
  models/                   SQLAlchemy ORM models (MySQL app DB)
  schemas/                  Pydantic request/response models (one file per resource)
  crud/                     DB access functions, thin wrappers around SQLAlchemy queries
  graph/                    LangGraph pipelines — see §4
    state.py                 GraphState (main graph)
    nodes.py                 Main graph nodes
    builder.py               Main graph construction + routing
    nl2sql_node.py            Thin wrapper node around nl2sql_service
    why_state.py, why_nodes.py, why_graph.py   The "why" investigation graph
    parsers.py                Misc Pydantic output models used by graph nodes
  services/
    chat_service.py           One /stream turn in two halves: prepare_turn (sync, before the stream opens) + run_turn (async pipeline)
    chat_runner.py            Runs a turn DETACHED from the HTTP connection: status lifecycle, progress flush, Stop, caps
    nl2sql_service.py         Self-contained NL→SQL pipeline (generation/validation/execution/correction)
    prompt_builder.py         Assembles every LLM system prompt from app/prompts/*.md
    semantic_layer_service.py Thin HTTP client for the external semantic layer API
    why_semantic_layer.py     Formats ontology terms/why-rules into prompt text
    chart_transformer.py      SQL rows + ChartConfiguration → chart_data payload
    context_service.py        Legacy campaign/product dropdown helpers (unrelated to semantic layer)
    azure_ai_search_service.py Feedback-example vector search (currently unused — see §11)
    handlers/                 Per-intent SSE response streamers (data/doc/conversational)
    ppt_service.py             Orchestration for deck generation/editing
    ppt/                       Ported deck-building pipeline (parser → IR → PPTX, + LLM edit layer; visual_mapper.py draws a visual snapshot's facts)
    response_format.py        Response formats: classifier + deterministic plan (insights depth, follow-ups, default tab) — §4.4
    visual/                   Visual spec engine: LLM-written spec → code-computed facts + table snapshot, refreshable without an LLM — §4.4
    legacy/                   Frozen helpers for answers stored in the older chart shape (refresh in place)
  prompts/                  All LLM system prompt text, as markdown, one subfolder per concern
  utils/                    Stateless helpers (LLM factory, token tracking, SQL validation, SQL pagination/search rewriting, chart_data shape readers, blob storage, ...)
  evals/                    Manual LLM eval suites (response_format_eval, visual_spec_eval): real LLM calls, run after a prompt change — §10.8
alembic/                   DB migrations for the MySQL app DB
tmp_ppt/                   Original standalone PPT service this was ported from — safe to delete
```

---

## 4. The two LangGraph pipelines

### 4.1 Main graph (`app/graph/builder.py`, state: `GraphState`)

```
query_rewriter_intent
    │  (single LLM call: classify intent + rewrite question self-contained)
    │
    ├─ intent = data_query ──────────► semantic_context_retriever
    │                                       │
    │                                  (calls structured/unstructured/auto
    │                                   endpoint based on source_type)
    │                                       │
    │                              response_source == "db" ──► nl2sql_node ──► END
    │                              response_source == "doc" ──────────────────► END
    │                              db but no tables selected ───────────────────► END (no match)
    │                              error ───────────────────────────────────► END
    │
    ├─ intent = diagnostic_why ──► END   (chat_service invokes the separate why_graph after)
    │
    └─ intent = conversational_qa / ambiguous_query ──► END
```

- `query_rewriter_intent` ([nodes.py](app/graph/nodes.py)) is the single entry point. It
  classifies intent into exactly one of `data_query` / `diagnostic_why` /
  `conversational_qa` / `ambiguous_query`, and rewrites the question to be
  fully self-contained (resolves pronouns/relative dates using chat history).
  Its prompt ([router/query_rewriter_system.md](app/prompts/router/query_rewriter_system.md))
  is deliberately **domain-agnostic** — no hardcoded KPI names or client
  terminology (see §10.1).
- `semantic_context_retriever` calls one of the semantic layer's three
  context endpoints depending on `state["source_type"]` (`"structured"` |
  `"unstructured"` | `"auto"`, default `"auto"`), and normalizes the response
  into `GraphState` regardless of which one was called. See §5 for the
  critical response-shape gotcha here. For a database answer it also starts the
  response-format classifier concurrently and puts its decision on the state
  (`response_decision`, §4.4).
- `nl2sql_node` is a thin wrapper around `nl2sql_service.run_nl2sql()` — all
  the actual SQL generation/validation/execution/correction logic lives in
  the service, not the node (nodes should stay thin; put logic in services).
  One question is one SQL query; a message stores it in the normal
  `sql_query` / `chart_config` / `chart_data` columns. (A data planner that
  split a question into several steps existed from 2026-07-27 to 2026-10-16;
  see `changelogs/2026-10-16-remove-data-planner.md`.)
- The graph never runs the "why" pipeline itself — `diagnostic_why` exits the
  main graph, and `chat_service` decides to invoke the separate `why_graph`
  based on `final_state["intent"]`.

### 4.2 Why graph (`app/graph/why_graph.py`, state: `WhyGraphState`)

```
why_reframe ──[needs clarification]──► why_clarify ──► END
    │
    └─[clear]──► why_planner ──► why_executor ──► why_synthesizer ──► END
```

- Deliberately a **separate compiled graph** with its own state
  (`WhyGraphState`), not a subgraph of the main graph — see the docstring in
  [why_state.py](app/graph/why_state.py) for why.
- `why_reframe` fetches ontology terms + why-rules **once** from the semantic
  layer and stores them in state so `why_planner`/`why_synthesizer` reuse
  them without extra API calls.
- `why_executor` runs investigation steps with bounded parallelism
  (`_EXECUTOR_CONCURRENCY = 3`), fetching structured context **per step**
  (each sub-question gets its own table/schema selection) and calling
  `nl2sql_service.run_nl2sql()` directly (not through the main graph).
- `why_executor` accepts a `step_callback` so `chat_service` can stream each
  step's result over SSE as soon as it finishes, instead of waiting for the
  whole graph to complete.
- Both graphs are invoked via `.astream_events()`, not `.ainvoke()` — this is
  what enables real-time SSE status/step streaming from `chat_service`.

### 4.3 Streaming architecture (`chat_service.py` + `chat_runner.py`)

A turn is **detached from the HTTP connection** (details and the client contract:
`changelogs/2026-10-17-chat-stream-resilience.md`). `POST /api/v1/chat/stream`:

1. **Before the stream opens** (so failures are real HTTP statuses: 400 empty
   question, 429 too many concurrent generations, 503 shutting down / DB down,
   404 unknown conversation): `chat_runner.reserve_slot`, then
   `ChatService.prepare_turn()` (sync, in the threadpool): get/create the
   conversation (new ones get the provisional title "New Conversation"), lazily
   fail dead `generating` rows, read the 3 chat-history views and any pending
   why-reframe as plain values, insert the human message **and** the AI
   placeholder (`status='generating'`) in one commit.
2. `chat_runner.start_generation()` spawns a producer task (an independent
   `asyncio` task, **not** cancelled when the client goes away) and the response
   body is only a consumer of its queue (`sse_stream`, `: ping` after
   `CHAT_HEARTBEAT_S` of silence).
3. The producer runs `ChatService.run_turn()`: `initial_state`, the main graph via
   `_run_main_graph()` (retried once on a transient failure, `CHAT_GRAPH_TIMEOUT_S`,
   streams `status` events as nodes start), then dispatch on the final state, in
   this order: `diagnostic_why` → why-graph streaming; successful `data_query` →
   `handle_data_query`; `response_source == "doc"` with excerpts →
   `handle_document_query`; else → `handle_conversational` (empty results, SQL
   failures, a document search with no excerpts, ambiguous, clarifications,
   chit-chat). `run_turn` never writes to the DB and never writes a fake answer:
   a failure is raised.
4. A flusher persists the text so far every `CHAT_FLUSH_INTERVAL_S` (and a heartbeat
   every `CHAT_TOUCH_INTERVAL_S`); at the end the row is `finalize`d
   (`complete`) or marked `failed` with an `error_code` (`app/utils/chat_errors.py`).
   The producer emits `conversation_id`/`message_id` (success) or one `error` event,
   then `end` exactly once.
5. **Recovery and Stop** go through the DB row, so they work across workers:
   `GET /chat/messages/{id}` (poll), `POST /chat/messages/{id}/stop` (closes the row
   as `failed`/`stopped_by_user`; the producer cancels instantly if it runs in the
   same process, otherwise when its next flush finds the row closed).

Retries: LLM / semantic-layer calls retry transient failures once
(`app/utils/llm_retry.py`: `aretry`, `retry_sync`, `astream_text` — a streaming
call is retried only before its first chunk). A call site that exhausted its
retries is tagged so the outer graph retry does not retry it again.

**SSE event types**: `meta` (first event: ids to recover with), `status`, `error`
(terminal failure, always followed by `end`), `context` (raw semantic-layer payload +
`sql_query` for structured answers — fetched on demand via
`GET /api/v1/context/messages/{id}` for historical messages, not inlined in
`/messages` responses because it can be large), `response_source` (`"db"` |
`"doc"`, emitted early), `response_format` (`{format, insights, followups, default_view}`,
data answers only, right after `response_source`), `delta` (streamed answer text), `generating_chart`,
`chart_data`, `chart_widget_marker`, `citations` (doc answers only),
`why_status`/`why_plan_ready`/`why_step_done`/`why_options` (why pipeline
only), `conversation_id`, `message_id`, `end`. SSE framing lives in
`app/utils/sse.py` (`format_sse`, Decimal/date-safe).

### 4.4 Answer shape: response formats and the visual snapshot

Detail and rationale: `changelogs/2026-10-18-response-formats-and-visuals.md`.

**Response formats** (`app/services/response_format.py`, prompt `prompts/response/format_classifier.md`).
`semantic_context_retriever` starts `classify_format` as a task **concurrently** with the semantic-layer call
(skipped for a document-only turn; cancelled on an outage, a document answer or Stop; its tokens are charged
only for a database answer). `handle_data_query` then calls `finalize_plan(decision, n_rows, has_numeric)`:
the classifier's pick is adjusted against the real result (1 row -> `answer`, no numeric value -> `listing`,
`trend` needs 3+ rows) and explicit asks ("just the number", "as a table") win. The plan is four knobs
(insights none / brief / full, 0-2 follow-ups, the tab the card opens on); it is emitted as the
`response_format` SSE event, stored as `Message.response_format` and `context["response_plan"]` (audit), and
appended to the insights prompt as an output spec. `legacy` (classifier failed, or `RESPONSE_FORMAT_MODE=fixed`)
appends nothing: the prompt is byte-identical to the pre-formats one.

**The visual** (`app/services/visual/`, prompts `prompts/visual/`). The LLM states what the result *means*
(`VisualSpec`: layout, per column role / kind / aggregation / polarity, period groups, time grain); the code
checks it against the rows (`validate_spec`, one repair, else `table_only`) and computes **every** number
(`compute_facts`: pure, stdlib only, no keyword matching, no caps) and the table (`build_table`). The spec is
stored in `chart_config`, the snapshot `{version: 2, title, layout, as_of, facts, table}` in `chart_data`.
`render.py` (`render_visual`, `render_table_page`, `render_export`) is the single place every surface builds
from: the first answer, refresh, table paging / search / sort / filters, export, a pinned dashboard card. A
refresh needs no LLM call.

- `VISUAL_MODE=legacy` (the default of the release that introduced it) keeps the generic chart widget payload
  for new answers; `v2` stores snapshots. See the changelog for the release order (the frontend must be able
  to draw `version: 2` before `v2` is switched on).
- **Two stored shapes coexist, told apart by `chart_data.version == 2`.** Endpoints dispatch on
  `visual.spec.load_spec(chart_config)`; old rows keep the old `chart_generator` path and are never
  converted. Code that needs only the rows or a description of the visual (chat history for the next turn)
  goes through `app/utils/chart_payload.py` (`table_rows`, `visual_description`), never `chart_data["table_data"]`.
- **Server-side table** (`/chat/paginate`, `/dashboards/chart`): `search`, `sort_by`, `sort_dir`,
  `column_filters` become a rewrite of the stored SQL in `app/utils/query_parser.py`
  (`_wrap_query_with_pagination_search_sort`, `generate_filtered_count_query`). Search / filters only touch
  the string columns, a sort column must be one of the answer's own columns, values are escaped literals;
  the pagination-only path is the same code as before (checked byte-for-byte). The SQL scanners there
  track `'`, `"` and `[...]` quoting; keep them that way when editing.
- **A line needs three points.** `compute._trend` (`MIN_TREND_POINTS`) draws a trend over fewer than three
  buckets as a comparison of those buckets, the same call `response_format.finalize_plan` makes for the format
  (`guard: too_few_points`), and what the client can draw (`readFacts` rejects a trend under three points: an
  answer whose facts it rejects shows its table and no Visual | Table toggle). A comparison of periods flags a
  last bucket that is still running (`in_progress`, as the trend does) so the card does not compare a part of a
  month with a whole one. Which bucket is running needs EVERY part of the time axis to have the role `time`
  (a year beside a month): the prompt says so, because the code cannot find it from a column marked `ignore`.
- **A label may not hide what a column counts.** The spec's `label` is the model's friendlier name for a
  column, and the prompt (`prompts/visual/rules.md`, generic: no example from any one domain) tells it to keep
  every number the column name carries (a range stays a range, an open-ended band keeps its "+"), never a
  generic word such as "lower band" / "second tier". The
  one thing code checks is structural, not semantic: `spec.drop_labels_without_numbers` (called by
  `generate_spec` after validation) drops a label that has NONE of the digits of a column name that has some,
  so the column name shows instead. It costs no second LLM call (a cosmetic label must never push the whole
  visual to `table_only`), and it is the only place the visual module looks at column names at all (a digit
  scan, no words). Case `bills_by_amount_band` of `visual_spec_eval.py` covers it.
- **Do not add rules about column names to `visual/compute.py`** (a test-by-scrambling-the-names is how the
  engine was kept honest in pvrinox). If a measure should be drawn differently, the spec must say so
  (`aggregation`, `polarity`, `kind`), not the code guess it.

### 4.5 Time periods (`app/services/period/`, `period_service.py`)

Contract and release order: `changelogs/2026-10-22-time-periods.md`. Every data answer carries the period its question
named, shown on the card and editable, and a relative one ("this year till today", "last 7 days") keeps rolling when the
answer is refreshed or pinned. **The LLM never computes a date.**

- **Who does what.** The organisation's calendar RULES (fiscal-year start, timezone, week start, year basis, data lag) are a
  workspace setting in the semantic layer, read by `period/provider.py` (`GET /api/workspaces/{id}/calendar`, cached for
  `CALENDAR_CACHE_TTL_S`, last good copy kept, neutral `CALENDAR_*` fallback with a warning). One small LLM call
  (`period/extract.py`, prompt `prompts/time_period/system_role.md`) turns the question into the small structures of
  `period/grammar.py` (relative / trailing / range / month / quarter / year / span / shift); it runs beside the
  semantic-layer call in `semantic_context_retriever`. Pure code (`resolve.py`) turns a structure + calendar + today
  into inclusive dates. Guards drop a period whose `phrase` is not in the question, or whose spec is invalid; any
  failure means "no period" and the turn goes on as before.
- **Binding.** The SQL prompt (`prompts/sql_generation/3_modules/time_period.md`, built with `str.replace`, never
  `.format()`) tells the LLM to write the period filter with tokens `{{p1.start}}` / `{{p1.next}}` (half open) /
  `{{p1.end}}` / `{{p1.label}}` (`|iso`, `|int` for other date types). `nl2sql_service.run_nl2sql` calls
  `period.runtime.bind_sql` after every generation and correction: tokens are verified and rendered before the query
  runs; exact boundary dates the LLM copied are converted to tokens (`period/literals.py`: T-SQL tokenizer positions,
  round trip must reproduce the SQL byte for byte); otherwise the answer is "unbound" (runs as written, not editable).
  A correction sees the TEMPLATE and is told to keep the tokens.
- **Stored.** `time_period` (JSON) on `messages` and `dashboard_visuals`: specs, `mode` (`rolling` or
  `fixed`), the dates it was last run for, and `sql_template`. `sql_query` stays the last RENDERED SQL, so every
  consumer of it is unchanged. The client's view (names, dates, editable, no SQL) is `chart_data.time_period`, so every
  surface that draws the card shows it. History views feed the next question the template and a `Period applied:` line.
- **Re-running.** `period_service.prepare_for(owner)`: living objects (dashboard tiles) run for today on every read,
  every page; a chat message runs what it stored until Refresh, which moves rolling periods. `PUT /chat/{id}/period`,
  `/dashboards/{d}/visuals/{v}/period` change it (no LLM; stored only if the query worked);
  `GET /periods/options` has the picker's choices. v1 editing is single-period; an answer with period groups or a
  series of periods is read-only. `ENABLE_TIME_PERIOD=false` stops NEW extraction and binding only: stored templates are
  always honoured (otherwise a tile would run `{{p1.start}}`).
- **Tests.** The pure package, the pipeline and the endpoints are checked offline (no LLM). The extractor is checked by
  `python app/evals/time_period_eval.py` (real LLM, fixed reference date and calendar; re-run after any change to the
  prompt or grammar).

---

## 5. Semantic layer integration — critical gotchas

The semantic layer is an **external HTTP service** (`app/services/semantic_layer_service.py`),
configured via `SEMANTIC_LAYER_BASE_URL` + `WORKSPACE_ID` + `SEMANTIC_LAYER_EMAIL`/`PASSWORD`.

### Endpoints consumed
| Endpoint | Purpose | Response shape |
|---|---|---|
| `POST /api/mcp/context/structured` | SQL/DB context | `{question, workspace_id, structured_context: {selected_tables, matched_terms, business_rules, matched_examples, tribal_knowledge, relationships}}` |
| `POST /api/mcp/context/unstructured` | Document context | `{question, workspace_id, unstructured_context: {documents, chunks, semantic_context, retrieval_meta, has_context}}` |
| `POST /api/mcp/context/auto` | Auto-routes to one of the above | `{question, workspace_id, source_used, routing_reasoning, routing_confidence, structured_context, unstructured_context}` |
| `POST /api/mcp/documents/search` | List/search documents in workspace | `{results: [...]}` |
| `GET /api/workspaces/{workspace_id}/ontology/terms` | KPI/dimension glossary | **bare JSON array**, not `{"terms": [...]}` |
| `GET /api/workspaces/{workspace_id}/why-rules` | Why-investigation rules | **bare JSON array**, not `{"rules": [...]}` |

### ⚠️ Gotcha #1 — every context endpoint wraps its payload one level deeper than you'd guess

`/structured`, `/unstructured`, and `/auto` **all** put the actual data inside
a named sub-key (`structured_context` / `unstructured_context`) — never at
the top level of the response, even when you call `/structured` directly (not
just through `/auto`). This bit us once already: `fetch_structured_context`'s
direct caller in `nodes.py` read `data.get("selected_tables", [])` off the
raw envelope and got an empty list every time — **200 OK, zero tables, no
error, no exception** — because `.get()` on a dict that doesn't have that key
just silently returns the default. The bug went unnoticed until logs were
inspected by hand.

**Rule: any time you consume one of these three endpoints, unwrap the named
sub-key first.** `app/graph/nodes.py`'s `_structured_state_update` /
`_unstructured_state_update` and `why_nodes.py`'s `why_executor` are the
canonical examples — copy their unwrap pattern, don't re-derive it.

### ⚠️ Gotcha #2 — `/ontology/terms` and `/why-rules` return bare arrays

Unlike the context endpoints, these two GET endpoints return a raw JSON array
directly, not an envelope dict. `fetch_ontology_terms`/`fetch_why_rules` in
`semantic_layer_service.py` handle both shapes defensively
(`data if isinstance(data, list) else data.get("terms", [])`) — **keep that
defensive check** if you ever touch these functions; a bare-list response
previously crashed with `'list' object has no attribute 'get'`.

### ⚠️ Gotcha #3 — never let an optional prompt-text block be `None`

Every `build_*_prompt` method in `prompt_builder.py` that takes optional
API-sourced text (e.g. `semantic_layer_text`) must substitute a placeholder
string (`"*(No semantic layer data available)*"` style, matching the
existing `_format_*_block` helpers) instead of doing `"...\n\n" + maybe_none`.
This crashed the why-pipeline in production with
`TypeError: can only concatenate str (not "NoneType") to str` the moment an
upstream fetch failed and left the fallback path un-guarded. **Any new
optional text parameter into a prompt builder needs the same `or "*(...)*"` guard.**

### Routing model
- `source_type` (`"structured"` | `"unstructured"` | `"auto"`) comes from the
  frontend's `/stream` request and flows through `GraphState`. It is a
  **routing hint for which semantic-layer endpoint to call**, independent of
  the LLM's own `data_query`/`conversational_qa`/etc. intent classification.
- When `source_type` is explicitly `"structured"` or `"unstructured"` (not
  `"auto"`), a `SOURCE HINT` block is injected into the intent-classification
  prompt telling the LLM to trust the UI's source selection and default to
  `data_query` for substantive questions. When a specific `document_name` is
  also selected, an additional hint tells the classifier that vague requests
  ("summarize this doc") are fully answerable, not ambiguous — see
  `build_query_rewriter_prompt` in `prompt_builder.py`.
- `response_source` (`"db"` | `"doc"`) is what actually happened for this
  turn, set by `semantic_context_retriever` and persisted on the `Message`
  row — used by chat history tagging (§6) and the frontend source badge.

---

## 6. Database models & persistence

Key `Message` columns beyond the obvious (`role`, `content`):
`sql_query`, `chart_data`, `chart_config`, `selected_tables`, `context`
(raw semantic-layer payload, JSON), `response_source` (`"db"`/`"doc"`),
`response_format` (the FINAL presentation format of a data answer, §4.4; NULL = older row or not a data answer, read as `legacy`),
`why_plan`/`why_findings`/`why_synthesis`/`why_stage` (why-pipeline only),
token counts, and the reply lifecycle: `status` (`generating` → `complete` |
`failed`; `complete` for every human row and every row that predates the
column), `error_code` (see `app/utils/chat_errors.py`; the user-facing text is
derived from it at read time, never stored) and `updated_at` (last progress of a
generating row; readers use `COALESCE(updated_at, created_at)`). Rows that are
not `complete` are excluded from the chat history fed to the LLM, from shared
links and from PPT exports; a failed turn keeps its partial text and whatever
payload existed. A stopped or failed why-investigation keeps the plan and
findings gathered so far but has `why_stage = NULL`, so it is never mistaken for
a pending reframe.

- **Never `ORDER BY` a query of whole `Message` rows.** A message can carry very large JSON (`why_findings`, `chart_data`, `context`), and MySQL fails the sort with error 1038 ("Out of sort memory") when those columns are selected, however few rows match: Azure's default `sort_buffer_size` is only 256 KB, so a conversation with one big why-investigation could not be opened, continued or shared (this happened on 2026-10-16, and it already failed with the plain `ORDER BY created_at` the code had before). Order **ids** (narrow rows that always fit) and load the rows afterwards with `crud_conversation.messages_in_order(db, ids)`; `get_all_conversation_messages`, `get_conversation_messages`, `get_last_why_message` and `get_previous_message` already do. A new loader that sorts in the database must do the same, or sort in Python.
- **`context` is intentionally not returned in bulk `/messages` list
  responses** — it can be large (full KPI/rules/examples/tables, or document
  chunks with full excerpt text). Fetch it on demand via
  `GET /api/v1/context/messages/{message_id}`, which also strips
  `selected_tables`' heavy per-table schema details for `response_source == "db"` messages.
- **Chat history source-tagging**: `chat_service._format_chat_history()`
  prefixes prior AI turns with `**[Source: Database]**` or
  `**[Source: Document]**` before feeding them into
  `chat_history_with_sql_query` (the only history variant actually consumed
  by any prompt — see §11). Without this, a doc-sourced answer on the
  previous turn is indistinguishable from a plain conversational reply to
  every downstream LLM call (intent classifier, SQL generator, why-planner),
  which causes follow-up confusion. If you add a new response source in the
  future, tag it the same way.

`DashboardVisual` (a pinned tile) holds the answer's `sql_query`, `chart_config` (the VisualSpec) and `chart_data` (its last run) plus its place on the board: `position`, `size` (`s|w|m|l`, NULL = the default for its kind), `refreshed_at` and `refresh_error` (`changelogs/2026-10-20-dashboard-board.md`). A tile is a copy, not a reference: deleting the chat keeps it. Re-running one (`dashboard_service.refresh_visual`) is the only place a dashboard queries the source database; it is bounded by `DASHBOARD_REFRESH_CONCURRENCY` and runs the (synchronous) driver call in a worker thread (`visual.render.default_fetch`).

`User.preferences` (JSON, nullable; `answer_view` / `theme` / `number_format`, schema `UserPreferences`) and `Conversation.pinned_at` (nullable; a pinned chat lists first) came with `changelogs/2026-10-19-user-preferences.md`. **Always assign a new dict to a JSON column** (`crud_user.update_preferences` does): SQLAlchemy does not see an in-place change to `user.preferences[...]`.

Migrations: Alembic, `alembic/versions/`. Run `alembic upgrade head` after
pulling model changes; generate new ones with
`alembic revision --autogenerate -m "..."` and review the output before
committing (autogenerate is not perfect, especially for MySQL JSON columns).

---

## 7. LLM model taxonomy (`app/utils/llm_factory.py`)

**Exactly one Azure OpenAI deployment ("large llm") plus one optional Sonnet
override — never construct an `AzureChatOpenAI` or `AzureFoundryChatAnthropic`
directly anywhere else in the codebase.** Always go through one of:

| Factory function | Used for | Model |
|---|---|---|
| `get_structured_llm()` | SQL generation (`nl2sql_service`), why-planner | Sonnet if `USE_SONNET_MODEL=true`, else the large llm |
| `get_reasoning_llm()` | Intent classification + rewrite, chart config generation, why-reframe, why-synthesizer, per-step why-insights, conversation title generation | Always the large llm |
| `get_streaming_llm()` | Opening summary/insights, conversational replies, document-answer streaming | Always the large llm, `streaming=True` |

Config: `AZURE_OPENAI_LLM_DEPLOYMENT_NAME` (the large llm — this was
historically named `AZURE_OPENAI_SQL_DEPLOYMENT_NAME`, renamed because it was
never just for SQL), `AZURE_SONET_ENDPOINT`/`MODEL`/`API_KEY`,
`USE_SONNET_MODEL` (bool toggle). There used to be a separate "mini" model
for title generation — **removed**; title generation uses the large llm via
`get_reasoning_llm()` like everything else in that column.

**When adding a new LLM call site**: decide which of the three roles it fits
(does it need to be swappable to Sonnet? does it stream to the user?), then
call the matching factory function. Don't add a fourth factory function or a
new env var for a model choice unless there's a genuine new role — the
explicit goal established for this codebase is "as few models as possible."

---

## 8. API surface (routers, all under `/api/v1`)

| Prefix | Router file | Purpose |
|---|---|---|
| `/users` | `user.py` | Signup, login, refresh, Azure AD login, `/me`, `PATCH /me/preferences` (the user's UI preferences: answer view, theme, number format; send only the keys to change, `null` clears one), `POST /me/password` (a guest changing their own password; a wrong current password is a 400, never 401/403), logout. `/refresh` refuses an inactive user |
| `/chat` | `chat.py` | `/stream` (SSE, detached generation), `GET /messages/{id}` (recovery poll), `POST /messages/{id}/stop`, `/paginate/{message_id}` (page / limit + `search`, `sort_by`, `sort_dir`, `column_filters`), `/{message_id}/export`, `POST /{message_id}/refresh` (re-run the stored SQL, no LLM; owner only): each dispatches on the stored shape (§4.4) |
| `/conversations` | `conversation.py`, `conversation_action.py` | List (`?search=` title filter of 2+ chars, pinned first then newest; `total_count` follows the filter) / delete conversations, list messages, rename, `PUT /{id}/pin`, share links |
| `/context` | `context.py` | Legacy campaign/product dropdowns, document search proxy, `GET /messages/{id}` (on-demand context) |
| `/feedback` | `feedback.py` | Thumbs up/down on AI messages |
| `/admin` | `admin.py` | Admin-only views over users/conversations/feedback (requires `SUPERADMIN`), and the Users page: `GET /accounts` (all users, filter + search), `POST /guests` (allow a person by email + password), `POST /guests/{id}/password` (new password), `PATCH /accounts/{id}` (block / unblock). Logic in `services/user_access_service.py`. A **guest** = a password account with role `user` (no migration: Microsoft accounts have no password). A password is returned once, by create / reset only |
| `/dashboards` | `dashboard.py` | Dashboards of pinned answers. `GET /{id}/tiles` is the board (slim stored copy of each tile's last run, board order, limits: **no query**), `POST /{id}/visuals/{vid}/refresh` re-runs one tile and stores the numbers, `PUT /{id}/layout` order and sizes, `PATCH /{id}` and `/{id}/visuals/{vid}` rename, `POST /{id}/duplicate`, `POST /{id}/visuals` pins (own, finished answers only; one tile per answer; `DASHBOARD_MAX_TILES`), `GET /chart/{visual_id}` is the full card (takes the same table params as `/chat/paginate`). Logic is in `services/dashboard_service.py`; errors carry `detail: {code, message}` |
| `/periods` | `period.py` | `GET /options`: the period picker's choices, worked out with the organisation's calendar. (The edits are `PUT /chat/{id}/period` and `PUT /dashboards/{d}/visuals/{v}/period`.) |
| `/ppt` | `ppt.py` | `/generate`, `/edit`, `/scope` — deck generation/editing (§9) |
| (root) | `public_endpoints.py` | Unauthenticated share-link resolution for conversations and messages |

Auth dependency: `Depends(deps.get_current_user)` (JWT bearer). Admin routes
additionally use `Depends(deps.get_current_active_admin)`.

---

## 9. PPT generation subsystem (`app/services/ppt/`, `ppt_service.py`)

Ported from a standalone service (`tmp_ppt/`, safe to delete once confirmed
working). Pipeline: `parser.py` (conversation JSON → turns) → `deck_ir.py`
(turns → Deck IR, a plain JSON-serializable dict) → `slide_assembler.py`
(Deck IR → PPTX via `python-pptx`, native charts/tables, not images).
`llm_editor.py` + `deck_edits.py` implement a **scoped** natural-language edit
layer — the LLM can only call a fixed set of tool functions (title/headline
changes, chart type swap, recolor, rename label, table heading edit,
add/remove/reorder slides); anything else comes back as a warning, never
silently applied.

- `ppt_service.build_conversation_json_from_db()` builds the parser's
  expected input directly from the `conversations`/`messages` tables (via
  `crud_conversation`/`crud_feedback`) — the frontend only ever passes a
  `conversation_id`, never raw conversation JSON.
- A visual-snapshot answer (`chart_data.version == 2`, §4.4) is drawn from its stored facts by
  `ppt/visual_mapper.py` (`map_snapshot`: answer -> metric cards, ranking -> horizontal bars, trend -> lines,
  comparison -> bars, breakdown -> pie up to 8 parts) and its appendix table is the snapshot's table; a
  `table_only` answer gets the insights and the table. `deck_ir.slide_ir_from_turn` is where the two shapes
  are told apart; the older mapping (`chart_mapper.py`) is unchanged. A chart spec with `options.keepOrder`
  (and every `line`) keeps its category order instead of being sorted by value.
- `title`/`subtitle` are **required** request fields with no hardcoded
  client-specific defaults (this was deliberately removed during porting —
  don't reintroduce a hardcoded brand name here).
- Blob upload (`app/utils/blob_storage.py`) silently no-ops if
  `AZURE_STORAGE_CONNECTION_STRING` isn't configured — callers must check for
  the presence of `download_url`/`blob` in the response, never assume they exist.
- `llm_editor.py` reuses the app's large-llm config (§7) — do not add a
  separate Azure OpenAI resource for this.

---

## 10. Coding practices for this repo

### 10.1 Keep the pipeline domain-agnostic
Prompts, examples, and defaults must not hardcode a specific client's
terminology, KPIs, or branding (this was actively removed from
`query_rewriter_system.md` and the PPT deck defaults during this codebase's
evolution — it started as a PVR/cinema-specific tool and was generalized).
When writing a new prompt or example, use generic stand-ins (revenue,
region, category, department) not domain-specific ones (ROAS, cinema names,
"PVR INOX").

### 10.2 Prompts live in files, not Python strings
Every LLM system prompt's static text belongs in `app/prompts/<concern>/*.md`,
loaded via `PromptBuilderService._load()` (which caches by path) and
assembled by a `build_*_prompt()` method. Only genuinely dynamic, per-request
data (retrieved rows, chat history placeholders) gets inlined as an f-string
in the builder method — never inline static instructional text directly in
Python. Follow the existing subfolder convention (`router/`, `chart_v2/`,
`sql_generation/{1_base,2_rules,3_modules,5_correction}/`, `why/`,
`document_qa/`, `response/`, `conversational/`, `error_handling/`, `common/`).

### 10.3 One model taxonomy, one factory
See §7. Never `AzureChatOpenAI(...)`/`AzureFoundryChatAnthropic(...)` directly
in a node/service — always `app.utils.llm_factory`.

### 10.4 Nodes stay thin; services hold logic
Graph nodes (`app/graph/nodes.py`, `why_nodes.py`) should read state, call a
service function, and write state back. The actual algorithm (SQL
generation/correction loop, chart transformation, prompt assembly) lives in
`app/services/*`. `nl2sql_node.py` is the canonical example: ~30 lines,
entirely delegating to `nl2sql_service.run_nl2sql()`.

### 10.5 Defensive parsing of external API responses
This codebase calls one external service (the semantic layer) extensively.
When adding a new call:
- Never assume a response's exact nesting without checking a real example —
  see §5's gotchas, both of which were "worked in swagger but not in our
  code" bugs caused by wrong-level `.get()` calls that failed silently
  instead of raising.
- Prefer `.get(key, default)` for optional fields, but always verify what
  `key` actually resolves to against a real response body, not assumption.
- Never let an external response quirk crash the graph — wrap in `try/except`
  and degrade gracefully (empty list, placeholder string, `error_message` in
  state), matching the existing patterns in `semantic_layer_service.py` and
  `why_nodes.py`.

### 10.6 Adding a new SSE event
Add it as a `format_sse("event_name", {"v": ...})` yield (from `app.utils.sse`)
in the relevant handler (`app/services/handlers/*.py`), document it in this
guide (§4.3), and tell the frontend team the
exact payload shape — this backend has no OpenAPI-style contract for SSE, so
the doc comment is the source of truth.

### 10.7 Schema conventions
- One file per resource under `app/schemas/`, re-exported from
  `app/schemas/__init__.py` (import list, keep alphabetical-ish grouping by
  resource — don't scatter one resource's exports across the file).
- Response schemas that mirror an ORM model use `class Config: from_attributes = True`
  and are built via `Model.from_orm(row)` / direct return of the ORM object
  (FastAPI + pydantic handle the conversion).
- Keep large/optional fields (like `context`) out of list endpoints; add a
  dedicated by-id endpoint instead (see §6).

### 10.8 Verification workflow (what this repo actually uses, not aspirational)
There is no formal test suite yet. The verification pattern used throughout
this codebase's development, and expected for any non-trivial change:
1. `python -m py_compile <changed files>` — catches syntax errors fast.
2. Write a throwaway script under the scratch/temp directory that imports the
   changed module(s) directly and exercises the specific function with
   realistic mock data (`unittest.mock.patch`/`AsyncMock` for DB/HTTP calls) —
   run with `PYTHONPATH=. python <script>` from the repo root. This is how
   every fix in this codebase's history was actually verified before being
   called done, including the two semantic-layer gotchas in §5.
3. Full app import check: `python -c "import app.main; print('APP IMPORT OK')"`
   — catches wiring errors (bad imports, router registration, Settings
   validation) that unit tests on isolated functions won't. Expect this to
   take 1–3 minutes (LangGraph compiles both graphs at import time — see §10.9).
4. For anything touching the DB schema, also confirm the Alembic migration
   applies cleanly.
5. After ANY change to `prompts/response/format_classifier.md`, `prompts/visual/*`, `ResponseFormatDecision`
   or the visual spec (`visual/spec.py`, `profile.py`, `validate_spec`), run the matching eval from the repo
   root: `python app/evals/response_format_eval.py [runs]` (38 short calls per run) or
   `python app/evals/visual_spec_eval.py [runs]` (one call per case). They call the real configured LLM,
   so they cost tokens: do not loop them. Add a case whenever a real answer is shaped badly.
Never claim a fix works from code review alone when it's this cheap to
actually run.

### 10.9 Module-level singletons load at import time, not at request time
`get_source_db()` (DB engine), `main_graph`/`why_graph` (LangGraph compile),
and the LLM clients previously built at module scope all execute their setup
work when the module is first imported, not lazily per-request. This is why
`uvicorn --reload` appears to "start twice" in the logs — its supervisor
process imports the app once to determine what to watch, then the actual
worker process imports it again from scratch. This is expected `--reload`
behavior, not a bug, and doesn't happen without `--reload` (e.g. in
production). If you need to eliminate the double-init even in dev, the real
fix is moving this setup into a FastAPI `lifespan`/`startup` handler instead
of module scope — that's a larger refactor, not something to casually change
per file.

### 10.10 Git practice
Never commit unless explicitly asked. When asked, create new commits rather
than amending, even to fix a just-created commit's hook failure. Don't
`--no-verify`.

---

## 11. Known dead code / legacy areas (don't be confused by these)

- **`chat_history_with_metadata`** — built in `chat_service._format_chat_history()`
  alongside `chat_history_with_sql_query`, but never consumed by any prompt
  (`grep` for `MessagesPlaceholder("chat_history_with_metadata")` — zero
  hits). Left over from before the semantic-layer pipeline. Safe to remove
  in a dedicated cleanup, not incidentally.
- **`app/graph/parsers.py`**: `CinemaEntities`, `IntentOutput`,
  `ModuleIntentOutput`, `TableSelection` are leftovers from the old
  `module_intent_classifier` + `intent_table_selector` pipeline that
  `query_rewriter_intent` replaced (see its docstring). Only `RewriterOutput`
  and `ChartConfiguration`/`RechartsData` are live.
- **`AZURE_OPENAI_CHAT_DEPLOYMENT_NAME`** in `config.py` — defined, never
  referenced anywhere else in the codebase.
- **`app/services/azure_ai_search_service.py`** — feedback-example vector
  search; `nl2sql_service.py` has its call commented out ("re-enable when
  feedback index is populated"). Not currently in the live path.
- **`tmp_ppt/`** — the original standalone PPT service this was ported from.
  Kept as reference during the port; safe to delete once the integrated
  version (`app/services/ppt/`) is confirmed working in your environment.

---

## 12. Environment variables reference

See `app/core/config.py` for the authoritative list with defaults; the
notable groups:

- **App DB**: `DB_HOST/PORT/USER/PASSWORD/NAME`, `DATABASE_SSL_CERT_PATH`
- **Auth**: `SECRET_KEY`, `ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`
- **Source DB (MSSQL)**: `SOURCE_CONNECTION_STRING`, `SOURCE_SCHEMA`
- **Azure OpenAI**: `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_API_BASE`, `AZURE_OPENAI_LLM_DEPLOYMENT_NAME`, `AZURE_OPENAI_MODEL_API_VERSION`
- **Sonnet override**: `AZURE_SONET_ENDPOINT/MODEL/API_KEY`, `USE_SONNET_MODEL`
- **Semantic layer**: `SEMANTIC_LAYER_BASE_URL`, `WORKSPACE_ID`, `SEMANTIC_LAYER_EMAIL/PASSWORD`
- **PPT / Blob storage**: `AZURE_STORAGE_CONNECTION_STRING` (or `ACCOUNT_URL`+`ACCOUNT_KEY`), `AZURE_BLOB_CONTAINER`, `AZURE_BLOB_PUBLIC`, `AZURE_SAS_EXPIRY_HOURS`
- **Chat stream** (all optional, defaults in `config.py`): `LLM_REQUEST_TIMEOUT_S`, `LLM_SQL_REQUEST_TIMEOUT_S`, `CHAT_GENERATION_TIMEOUT_S`, `CHAT_GRAPH_TIMEOUT_S`, `CHAT_HEARTBEAT_S`, `CHAT_STALE_AFTER_S`, `CHAT_FLUSH_INTERVAL_S`, `CHAT_TOUCH_INTERVAL_S`, `CHAT_MAX_ACTIVE_PER_USER`, `CHAT_MAX_ACTIVE_GLOBAL`, `CHAT_SHUTDOWN_GRACE_S`
- **Answer shape** (§4.4): `RESPONSE_FORMAT_MODE` (`dynamic` | `fixed` = today's text, classifier not called), `RESPONSE_FORMAT_TIMEOUT_S`, `VISUAL_MODE` (`legacy` | `v2`), `VISUAL_SPEC_ATTEMPTS`, `VISUAL_SPEC_TIMEOUT_S`
- **Time periods** (§4.5): `ENABLE_TIME_PERIOD`, `TIME_PERIOD_TIMEOUT_S`, `CALENDAR_CACHE_TTL_S`, and the fallback calendar `CALENDAR_TIMEZONE`, `CALENDAR_FISCAL_YEAR_START_MONTH`, `CALENDAR_FISCAL_YEAR_NAMING`, `CALENDAR_FISCAL_YEAR_LABEL`, `CALENDAR_QUARTER_LABEL`, `CALENDAR_WEEK_START`, `CALENDAR_DATA_LAG_DAYS`, `CALENDAR_YEAR_BASIS` (used only while the semantic layer has no calendar for the workspace)
- **Misc**: `SQL_RESULT_MAX_LENGTH` (default row cap per query, why-pipeline overrides to 500 for analysis accuracy)

---

## 13. Quick orientation for an AI agent making a change

1. Read this file first, then the specific module(s) you're touching in full
   — don't guess field shapes from memory, especially anything crossing the
   semantic-layer HTTP boundary (§5).
2. Identify which of the "three roles" (§7) any new LLM call belongs to
   before writing `AzureChatOpenAI(...)` — it almost certainly shouldn't be
   written directly.
3. If touching prompts, check whether the change reintroduces
   domain-specific content (§10.1) or an un-guarded optional-text
   concatenation (§5 Gotcha #3).
4. Verify with the workflow in §10.8 before reporting the change as done —
   this codebase's actual bugs were caught exactly that way, not by
   inspection.
5. Update this guide if the change affects architecture, the API surface, the
   model taxonomy, or introduces a new gotcha worth recording.
