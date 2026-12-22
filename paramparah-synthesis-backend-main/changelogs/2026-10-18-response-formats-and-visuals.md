# Response formats and the visual answer card: the question decides the shape, the code computes every number

**Date:** 2026-10-18
**Type:** Feature (answer shape + a new `chart_data` shape) + one new SSE event + one new `messages` column + one new endpoint. **One DB migration must run before the code deploys** (see "Release order"). Ported from the pvrinox instance (`pvrinox-backend/changelogs/2026-10-12-dynamic-response-formats.md` and `2026-10-15-visual-spec.md`), without its management-cinema, RLS, web-search, `lead` and v1-facts parts, which do not exist here.
**Frontend files** (`paramparah-frontend`, 1.4.0): new `src/components/chat/formats/*` (portable visuals), `src/components/chat/answerCard/*` (`FormatCard`, `FormatActions`, `RefreshControl`, `answerKind`, `cardView`), `src/utils/{snapshot,responseFormat,exportCsv,messageId}.ts`; edited `src/components/charts/{ChartTable,Chart,Visualchartcard,chart.types}`, `src/components/chat/{TypeWriter,ChatMessage}.tsx`, `src/pages/{ChartDetailPage,SharedChartPage}.tsx`, `src/store/{chatStore,chartStore,Visualchartcache}.ts`, `src/services/chatService.ts`, `src/types.ts`, `src/types/sse.ts`, `src/index.css` (`--viz-*` tokens), `src/hooks/useVersionCheck.ts` + `public/meta.json`, `CODEBASE.md`.
**Backend files:** new `app/services/response_format.py`, `app/services/visual/*` (`spec`, `profile`, `compute`, `table`, `render`, `generate`), `app/services/legacy/refresh.py`, `app/services/ppt/visual_mapper.py`, `app/utils/chart_payload.py`, `app/prompts/response/format_classifier.md`, `app/prompts/visual/*`, `app/evals/{response_format,visual_spec}_eval.py`, `alembic/versions/f2b8c4d6e9a1_added_response_format_to_messages.py`; edited `app/graph/{nodes,parsers,state}.py`, `app/services/{prompt_builder,chart_transformer,chat_history_service}.py`, `app/services/handlers/data_query_handler.py`, `app/services/ppt/{deck_ir,slide_assembler}.py`, `app/api/endpoints/{chat,chart,dashboard}.py`, `app/crud/crud_conversation.py`, `app/schemas/chat.py`, `app/models/conversation.py`, `app/utils/query_parser.py`, `app/core/config.py`, `CODEBASE.md`.

---

## Why
Every data answer had the same shape: a scope sentence, the generic chart / table widget, "Key Insights", two follow-ups, whatever was asked. A one-figure lookup, a top-5 ranking and a monthly trend looked alike. And the widget's numbers came from an LLM-written chart config guessed per question: tiles, rankings and trends could not be told apart, nothing could be refreshed except pinned cards, and the table could only page.

## What changed

### 1. Response formats (the shape of the text)
A small classifier picks one of six formats from the question, **concurrently with the semantic-layer call** (no added latency; one short extra LLM call per data question). `finalize_plan` checks it against the real result and turns it into four knobs:

| format | typical question | insights | follow-ups | card opens on |
|---|---|---|---|---|
| `answer` | one figure / lookup / yes-no | none | 1 | UI default |
| `ranking` | top / bottom / highest N | brief (1-2 sentences, no header) | 2 | chart |
| `trend` | over time, 3+ points | full ("Key Insights") | 2 | chart |
| `comparison` | A vs B | full | 2 | UI default |
| `breakdown` | "by region", broad asks | full | 2 | UI default |
| `listing` | list / show records | none | 0 | table |
| `legacy` | classifier failed / `RESPONSE_FORMAT_MODE=fixed` | full | 2 | UI default |

- **Explicit asks win:** `no_insights`, `no_followups`, `brief`, `detailed`, `view_table`, `view_chart` ("just the number", "only the table", "as a pie chart").
- **Guards on the real result:** 1 row -> `answer`; no numeric value -> `listing`; `trend` needs 3+ rows (2 -> `comparison`).
- The opening is unchanged: the scope summary (what is shown, for which period and filters). The insights prompt gets an output spec appended (depth, follow-up count, follow-ups name things in words, a running period is "so far", never a drop). A `legacy` plan appends nothing: its prompt is **byte-identical** to the previous one (checked against the committed prompt).
- `listing` and `answer` skip the insights call when they have nothing to say.

### 2. The visual snapshot (what the card draws)
One LLM call after the SQL writes a **`VisualSpec`**: what the result *means* (layout, and per column its role, kind, aggregation, polarity, period groups, time grain). The prompt carries a column profile computed from the real rows. The code validates the spec against the rows, asks once for a repair, and otherwise falls back to `table_only`, so **an answer always has its table**. The model never writes a figure: `compute_facts` (pure, stdlib only, no keyword matching, no caps) computes every number from the spec and the rows.

The stored `chart_config` is the spec; the stored `chart_data` is one snapshot, `{version: 2, title, layout, as_of, facts, table, default_view?, refreshed_at?}`:

- `table`: `{layout: "standard" | "vertical", rows, schema, pagination}`. Same row / schema shape as the old `table_data` / `table_schema` (`schema[].type` is `string | number | currency | percentage | ratio | date | mixed`).
- `facts` (or `null` for `table_only`): `{version: 2, format, ...}`, by `format`:
  - `answer`: `tiles: [{key, label, kind, aggregation, polarity, value}]`
  - `ranking`: `metric`, `order`, `items: [{rank, label, value, pct_of_max, extras?}]`, `shown`, `total`, `gap_to_next_pct`
  - `trend`: `series: [{metric, points: [{label, value, in_progress}], peak, low, change}]`, or `layout: "overlay"` (periods side by side): `labels`, `periods`, `measures: [{metric, series: [{period, values}], change, ahead}]`, `range`, `in_progress`
  - `comparison`: `layout: "grouped"` (`metric`, `series` = periods, `categories: [{label, values, delta, delta_pct}]`) or `layout: "measures"` (`entities`, `measures: [{key, label, kind, values, delta, delta_pct, direction, steps_pct}]`)
  - `breakdown`: `metric`, `items: [{label, value, share_pct}]`, `total`, `top_share_pct`, `top3_share_pct`
  - all: `omitted_metrics` (named when a measure is not drawn; nothing is dropped silently)
- `default_view` (`"chart"` | `"table"`): which tab the card opens on, from the plan.

`VISUAL_MODE=legacy` keeps today's generic chart widget payload (`chart_type`, `chart_data`, `table_data`, ...) for **new** answers too; the new `response_format` event and the text knobs still apply.

### 3. One refresh for every answer: `POST /api/v1/chat/{message_id}/refresh`
Re-runs the stored SQL and returns / stores the fresh `chart_data` (`refreshed_at` stamped), **no LLM call**. A snapshot is recomputed from its stored spec; an answer in the older shape is refreshed in place and keeps its old look (`app/services/legacy/refresh.py`). The written text and the spec are never changed. Owner only. `404` unknown / not yours, `409` an answer with no SQL or no chart config. Response: `{message_id, chart_data, refreshed_at}`.

### 4. Server-side table: search, sort, column filters
`GET /chat/paginate/{message_id}`, `GET /charts/{chart_id}` and `GET /dashboards/chart/{visual_id}` take `search`, `sort_by`, `sort_dir` (`asc` | `desc`, else `400`) and `column_filters` (a JSON object string `{"Region": "West"}`, else `400`) next to `page` / `limit`, applied to the **whole** result by rewriting the stored SQL (`app/utils/query_parser.py`: WHERE with `LIKE` on `LOWER(CAST(... AS NVARCHAR(MAX)))` over the string columns, an outer ORDER BY, OFFSET / FETCH; values are escaped, column names are checked against the answer's own columns and never interpolated). `total_rows` / `total_pages` describe the filtered set. A snapshot answer returns only `{version: 2, table}` for these calls (the facts describe the whole result, so they are not recomputed). On a saved chart (`GET /charts/{id}`) the plain page 1 is the whole visual and is stored; a later page, a search, a sort or a filter is only the table and is never stored (pvrinox's saved-chart endpoint ignored the search / sort / filter parameters, so the table's search box did nothing there). Export (`/chat/{id}/export`, `/charts/{id}/export`) writes the whole result with the spec's headers.

### 5. PowerPoint
A snapshot answer is drawn on its slide from its stored facts (`app/services/ppt/visual_mapper.py`; no LLM, nothing recomputed), the appendix table is the snapshot's table: `answer` -> metric cards, `ranking` -> horizontal bars, `trend` -> lines (one per measure of the first measure's kind; periods side by side for an overlay, months still to come left blank), `comparison` -> bars, `breakdown` -> pie (up to 8 parts, else bars). `table_only` and anything without a faithful chart get the insights and the table only. Older answers map exactly as before. Two renderer fixes ride along: a `line` chart used to be re-sorted by value (time order lost) and drawn with an invisible line; it now keeps its order and has a visible line.

## Contract for the UI
- **New SSE event** `response_format`, right after `response_source`: `{"v": {"format", "insights", "followups", "default_view"}}`. `message.response_format` is returned by the messages list, shared chats and the stream-recovery poll (`MessageInfo`, `MessageStatusResponse`); `null` = an older message or a non-data answer: treat as `legacy`.
- The `chart_data` SSE event carries the snapshot when `VISUAL_MODE=v2`. **A client that cannot draw `version: 2` must not be served it** (see "Release order").
- `Message.context["response_plan"]` = `{classified, final, overrides, guard}`: why the final format is what it is.

## Old answers keep rendering (hard requirement)
Two `chart_data` shapes are told apart by `version === 2`. Every endpoint dispatches on whether `chart_config` is a v2 spec (`load_spec`); old rows keep the old chart pipeline. Nothing is converted. Refreshing an old answer refreshes it in place. `app/services/legacy/` and the frontend's old-shape readers are frozen; delete them only when no old-shape data remains. paramparah never stored the v1 "facts" pvrinox had, so there is no v1 facts engine here.

## Release order and switches
1. `alembic upgrade head` (`f2b8c4d6e9a1`: `ALTER TABLE messages ADD COLUMN response_format VARCHAR(32)`, additive and nullable; the previous backend keeps working against it). **Before** the new code: every `Message` query selects the column.
2. Deploy the backend with **`VISUAL_MODE=legacy`** (the code default for this release): new answers are drawn by today's chart pipeline and stored in today's shape, so the current frontend keeps working; only the text knobs change and the new event / field appear.
3. Deploy the new frontend (it draws both shapes).
4. Set **`VISUAL_MODE=v2`**.

Rollback is one setting each: `VISUAL_MODE=legacy` (new answers go back to the old widget), `RESPONSE_FORMAT_MODE=fixed` (the classifier is not called; today's text exactly). **Do not roll the frontend back once v2 answers exist**: the old frontend cannot draw a snapshot.

Settings: `RESPONSE_FORMAT_MODE` (`dynamic` default | `fixed`), `RESPONSE_FORMAT_TIMEOUT_S` (20), `VISUAL_MODE` (`legacy` default | `v2`), `VISUAL_SPEC_ATTEMPTS` (2), `VISUAL_SPEC_TIMEOUT_S` (60).

## Things that behave differently from before (outside the feature)
- **`query_parser` bracketed identifiers.** The three scanners that track quotes (`remove_order_by`, `split_cte_and_main`, `_has_top_level_union`) never *closed* a `[bracketed identifier]` (the closing `]` is not one of the characters they test for), so everything after the first `[Net Revenue]` was treated as quoted: the `ORDER BY` was not found, so the count query kept it inside a derived table (a SQL Server error, swallowed as `total_rows = 0`), and a CTE or UNION after a bracket was not seen. Fixed the same way pvrinox fixed it (commit `521d9cd`); the server-side search / sort depends on it. For queries without a `[` the SQL is byte-identical to before (checked on 255 wraps across every db type and page).
- The pagination-only path still has no branch for a query that already ends in its own `OFFSET ... FETCH` (pvrinox added one); not touched here.
- `ChartTransformer.transform(..., force_standard_layout=False)`: a single row that is there only because a search narrowed the table keeps the standard layout (the vertical layout hides the search box).
- `chart_generator` passes `search` / `sort_by` / `sort_dir` / `column_filters` through and never reuses a cached result for them; zero rows with a stored config is an empty table, not a failure.
- The classifier is cancelled with the turn (Stop, semantic-layer outage, a document answer): no task is left running.

## Verification
Deterministic scratch checks with stubs and fake models (no live LLM, no live database): plan / guard / override matrix and the retriever's concurrent classifier (started with the fetch, awaited only for a database answer, cancelled on outage / document answer / Stop); insights prompt byte-identical for no plan and a legacy plan; the visual engine, generator (repair once, then `table_only`) and handler in v2 / legacy / timeout modes; every endpoint with stub rows incl. old-row dispatch; `query_parser` against the committed version (255 wraps identical) and against pvrinox on 504 search / sort / filter cases; the table params through the real `chart_generator` with a fake source DB; a rendered `.pptx` per layout opened with python-pptx; Stop mid-visual; Alembic single head and offline DDL; both evals against fake models. **Not verified:** the LLM's classifier and spec quality on real traffic (no live calls were made), and the generated search / sort SQL against the real MSSQL source. Run `python app/evals/response_format_eval.py 4` and `python app/evals/visual_spec_eval.py` (38 short calls per run, and 6 calls) before relying on it; add a case whenever a real answer is shaped badly.

## Docs to update by hand
`API_Endpoint_Documentation.docx`: the new `response_format` event and message field, the `chart_data` snapshot shape, `POST /chat/{id}/refresh`, and the new parameters of `/chat/paginate/{id}` and `/dashboards/chart/{id}`.
