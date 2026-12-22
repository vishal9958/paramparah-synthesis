# Time periods: resolved by code, shown on the answer, editable, rolling on dashboards

**Date:** 2026-10-22
**Type:** Additive. New endpoints, a new field in every new answer's `chart_data`, new settings; **one DB migration must run before the code deploys** (see "Deploy order"). One new dependency (`sqlglot==30.17.0`), and one prompt rule changed (the query rewriter no longer converts relative time to dates).
**Backend files:** new `app/services/period/*`, `app/services/period_service.py`, `app/api/endpoints/period.py`, `app/schemas/period.py`, `app/prompts/time_period/system_role.md`, `app/prompts/sql_generation/3_modules/time_period.md`, `app/evals/time_period_eval.py`, `alembic/versions/a7c3e9f1b5d2_added_time_period.py`; edited `app/graph/{state,nodes,nl2sql_node}.py`, `app/services/{nl2sql_service,prompt_builder,chat_service,chat_history_service,dashboard_service,semantic_layer_service}.py`, `app/services/handlers/data_query_handler.py`, `app/services/visual/render.py`, `app/api/endpoints/{chat,chart,dashboard,feedback}.py`, `app/crud/*`, `app/models/*`, `app/schemas/*`, `app/utils/datetime_utils.py`, `app/core/config.py`, `app/prompts/router/query_rewriter_system.md`, `requirements.txt`.

---

## Why
Nothing resolved a time period. The query rewriter turned "last month" into words and the SQL-writing LLM invented the dates and wrote them as literals. The SQL was stored, so every refresh, saved chart and dashboard tile re-ran the same old dates; the user never saw which period was applied and could not change it. A pinned "daily sales trend for this year till today" stayed frozen on the day it was asked.

## How it works now
1. The rewriter keeps the user's time wording. 2. One small LLM call (beside the semantic-layer call) turns the question into a structure ("year to date", "last 7 days", "FY-26"); it never computes a date. 3. Code resolves it with the organisation's calendar. 4. The SQL is written with tokens (`{{p1.start}}`, `{{p1.next}}`) that are rendered with the dates before the query runs. 5. The answer stores the period and a SQL template; a rolling period is re-resolved whenever the answer runs again.

The calendar (fiscal-year start, timezone, week start, year basis, data lag...) is a **workspace setting in the semantic layer**: `GET /api/workspaces/{id}/calendar` returns `{configured, calendar: {...}}`. Until a workspace has one (or while the endpoint does not exist) the `CALENDAR_*` settings are used, with neutral defaults (UTC, January, Monday) and a logged warning.

## Public contract
- **`chart_data.time_period`** on every new data answer (and on each tile's slim copy): `{v, status: "bound"|"unbound", editable, reason, edited, text_range, summary_range, periods: [{id, role, phrase, name, label, range_text, start, end, mode: "rolling"|"fixed", can_roll}]}`. `unbound` = the query does not use the period (it runs as written; not editable). `summary_range` is the range the written summary was produced for. Answers made before this have no `time_period`.
- **`GET /api/v1/periods/options`** -> `{today, timezone, calendar_source, fiscal_year_differs, limits: {max_span_days, max_future_days}, groups: [{id, label, items: [{id, label, range_text, rolling}]}]}`.
- **Edit** (`PUT /api/v1/chat/{message_id}/period`, `PUT /api/v1/charts/{chart_id}/period`, `PUT /api/v1/dashboards/{dashboard_id}/visuals/{visual_id}/period`), body `{period_id?: "p1", choice: {kind: "preset", id} | {kind: "range", start, end} | {kind: "reset"} | {kind: "mode"}, mode?: "rolling"|"fixed"}`. No LLM call; the new answer is stored only if the query worked. Responses: chat `{message_id, chart_data, refreshed_at}` (as `/refresh`); chart `{id, chart_data, chart_data_updated_at}`; tile `{tile, chart}`. Errors: 404; **409** `period_not_editable`; **422** `invalid_period` / `cannot_roll`; **502** `query_failed` (nothing changed). `detail` is `{code, message}`.
- **Pin**: `POST /dashboards/{id}/visuals` accepts `period_mode: "rolling"|"fixed"` (default: rolling for a relative period).
- **Tiles**: `DashboardTile.period_stale` is true for a rolling period whose dates would be different today; the client re-runs such a tile however recently it was refreshed.
- **Refresh** (`POST /chat/{id}/refresh`, tile refresh, opening a saved chart or a tile) now runs a rolling period for today.

## Behaviour notes
- Editing is single-period in v1: an answer with several periods, period groups or a series of periods is read-only (it still rolls).
- The written summary is not rewritten when the period is edited.
- `ENABLE_TIME_PERIOD=false` stops new extraction and binding only; a stored template is always rendered.
- `sql_query` is the last rendered SQL; the template and the specs are in `time_period` (not in any API response).
- Chat history shows the next question the template and a `Period applied:` line, so a follow-up keeps the period the answer shows, including an edited one.

## Settings
`ENABLE_TIME_PERIOD` (true), `TIME_PERIOD_TIMEOUT_S` (20), `CALENDAR_CACHE_TTL_S` (300), and the fallback calendar `CALENDAR_TIMEZONE` (UTC), `CALENDAR_FISCAL_YEAR_START_MONTH` (1), `CALENDAR_FISCAL_YEAR_NAMING` (end_year), `CALENDAR_FISCAL_YEAR_LABEL` (`FY-{yy}`), `CALENDAR_QUARTER_LABEL` (`Q{n}`), `CALENDAR_WEEK_START` (monday), `CALENDAR_DATA_LAG_DAYS` (0), `CALENDAR_YEAR_BASIS` (fiscal).

## Deploy order
1. Semantic layer: migrate, deploy, and **set the workspace calendar** (see its changelog). 2. `alembic upgrade head` (adds nullable JSON `time_period` to `messages`, `saved_charts`, `dashboard_visuals`). 3. Backend. 4. Frontend. An old frontend ignores the new field. Until step 1 is done, set `CALENDAR_*` in `.env` as a stopgap (for an April fiscal year in India: `CALENDAR_TIMEZONE=Asia/Kolkata`, `CALENDAR_FISCAL_YEAR_START_MONTH=4`).
`API_Endpoint_Documentation.docx` needs the endpoints above added by hand.

## Evals
`python app/evals/time_period_eval.py [runs] [ids]` (real LLM, ~43 cases, fixed date and calendar). Re-run after any change to `time_period/system_role.md`, the grammar, the phrase guard, or the rewriter's time rule.
