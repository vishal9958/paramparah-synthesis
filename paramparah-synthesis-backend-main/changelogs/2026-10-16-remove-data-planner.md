# Data planner removed: one question, one SQL query again

**Date:** 2026-10-16
**Type:** Breaking API change for the frontend (see "API contract") + DB migration with a data backfill script. Supersedes `2026-07-27-data-planner.md` and the "both" part of `2026-07-23-auto-endpoint-both-source.md`.
**Backend files:** new `app/graph/nl2sql_node.py`, `scripts/backfill_planner_messages.py`, `alembic/versions/c4f1d2a9b7e3_drop_data_plan_and_data_sections.py`; rewritten `app/services/handlers/data_query_handler.py` (`handle_data_query` is back), `app/services/chat_history_service.py`; edited `app/graph/{builder,nodes,state}.py`, `app/services/{chat_service,prompt_builder}.py`, `app/models/conversation.py`, `app/crud/{crud_conversation,crud_chart,dashboard}.py`, `app/schemas/{chat,context,chart,dashboard}.py`, `app/api/endpoints/{chat,context,dashboard}.py`; deleted `app/graph/data_planner_nodes.py`, `app/services/handlers/planned_query_handler.py`, `app/utils/message_sections.py`, `app/prompts/data_planner/`, `app/prompts/document_qa/hybrid_mode.md`.

## Why
The planner existed to split a compound question into several steps, driven by the semantic layer's `asks` decomposition. That decomposition is gone from the semantic layer, so every question is one query again. The planner also cost a storage shape (everything in `messages.data_plan` / `messages.data_sections`, the normal columns left NULL) and a UI contract (`plan_ready`, `section_marker`, `section_id`).

## What changed
- **Graph:** `query_rewriter_intent -> semantic_context_retriever -> nl2sql_node -> END` (doc answers and errors end earlier). New guard: a structured turn with **no tables selected** ends there and is explained by `handle_conversational` (the planner used to return an empty plan in that case; a bare SQL node would have tried to write SQL with no schema).
- **No more `asks`:** `semantic_context_retriever` no longer reads it, `GraphState` no longer has `asks`, `data_plan`, `data_plan_goal`, `data_findings`. `source_used == "both"` no longer has a branch: it is treated as structured (the document half is ignored). `response_source` is `"db"` or `"doc"`.
- **Handlers:** `handle_data_query` renders the one result (summary, chart, insights); empty results and SQL failures go to `handle_conversational`, which already explained them.
- **Persistence:** a message stores its SQL / chart / table names in `sql_query`, `chart_config`, `chart_data`, `selected_tables` again. `chat_service` writes the plain `:::CHART_WIDGET:::` marker.
- **History for the LLM:** `chat_history_service` reads the normal columns; its output is byte-identical to the pre-planner code for every message shape (checked against the original code from git).
- **Save chart / pin to dashboard / paginate / export** read the message's own columns again.

## API contract (what the frontend must follow)
Removed: SSE events `plan_ready` and `section_marker`; `MessageInfo.data_plan` / `data_sections`; `MessageContextResponse.data_plan` / `data_sections`; the `section_id` parameter of `GET /chat/paginate/{id}`, `GET /chat/{id}/export`, `POST /charts` and the add-visual body (a client that still sends it is ignored).
Changed: `chart_widget_marker` is always `{}`; the content marker is always the untagged `:::CHART_WIDGET:::` (after the backfill also on old messages); `sql_query` / `chart_data` are populated on `MessageInfo` and `MessageContextResponse` again.
Unchanged: `response_source` accepts `"both"` only so old rows still serialize (the frontend must tolerate it); the why pipeline; the document flow; saved charts and dashboard visuals (they keep their own copies of SQL / config / data).
`paramparah-frontend` files that read the old contract: `components/charts/Chart.tsx`, `components/chat/{ChatMessage,SourcesModal,TypeWriter}.tsx`, `services/chatService.ts`, `store/{chartStore,chatStore}.ts`, `types/sse.ts`, `types.ts`. **Ship the backend and the migrated frontend together**: for every planner-era message the normal columns are NULL until the backfill ran.

## Data: backfill script, then migration
`scripts/backfill_planner_messages.py` (the `scripts/` folder is in `.gitignore`: add the file with `git add -f`) moves each planner-era message into the normal shape: the first *structured* section becomes `sql_query` / `chart_config` / `chart_data` (+ `selected_tables` from the plan step when empty; existing values are never overwritten), `content` keeps all its text with the first chart's marker made plain and every other step-tagged marker and `:::SECTION:..:::` token removed. Later steps' SQL / charts are dropped from the DB; the **full original of every changed row (including `data_plan` and `data_sections`) goes to a JSONL backup file first**. Modes: dry run (default), `--apply --backup-file X`, `--verify`; idempotent; `--database-url` / `--limit` / `--batch-size`.
Migration `c4f1d2a9b7e3` drops the two columns (`downgrade` re-creates them empty).

**Runbook:** 1. database snapshot. 2. dry run on a staging copy, read the counts and samples. 3. `--apply --backup-file backup.jsonl` (bulk, before the deploy). 4. deploy the new backend + migrated frontend. 5. `--apply` again (rows the old code wrote meanwhile), then `--verify` must exit 0. 6. `alembic upgrade head`. 7. keep the backup file as long as you may need to go back.

## Verification
No test suite exists in this repo, so deterministic checks with fakes (no source DB, no LLM, no network): graph routing and `nl2sql_node`; the retriever with `asks` / `both` payloads; `handle_data_query` SSE sequence and persisted state; `chat_service` dispatch (data / empty / error / no tables / doc / conversational / why); persistence, save chart and dashboard visual on SQLite; paginate / export; history views against the original code; the backfill script on SQLite (single step, three steps, unstructured first, document only, failed step, bare-list plan, already normal, markers at the ends, idempotence, verify, backup contents); Alembic offline DDL (single head, upgrade and downgrade). **Not done:** a live run (LLM, source DB, real messages). After the deploy, try a data question (SSE, persisted columns, reload, follow-up), a document question, a why question, save chart, pin to dashboard, paginate / export, and run the script's dry run on a staging copy.

## Left as it was (harmless, not part of this change)
`routing_reasoning` still exists as an unused parameter of `run_nl2sql` / `build_semantic_sql_prompt`, and the SQL prompt keeps its "Partial questions" bullet written for compound questions; changing prompt text was out of scope. `API_Endpoint_Documentation.docx` still describes the old contract and needs a manual update.
