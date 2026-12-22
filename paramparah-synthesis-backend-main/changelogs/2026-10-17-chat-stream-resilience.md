# Chat stream resilience and Stop: a turn no longer depends on the HTTP connection

**Date:** 2026-10-17
**Type:** Additive on the happy path (every existing SSE event and field keeps its name, payload and order). New events, two new endpoints and new fields the UI should handle; **one DB migration must run before the code deploys** (see "Deploy order"). Ported from the pvrinox instance (`pvrinox-backend/changelogs/2026-10-03-chat-stream-resilience.md` and `2026-10-05-stop-generation.md`), minus its management-cinema toggle, RLS and module-access parts, which do not exist here.
**Backend files:** new `app/services/chat_runner.py`, `app/utils/{sse,chat_errors,llm_retry}.py`, `app/prompts/response/empty_document_result.md`, `alembic/versions/e7a3b5c9d1f4_added_status_to_message.py`; rewritten `app/services/chat_service.py` (`stream_response` is now `prepare_turn` + `run_turn`), `app/crud/crud_conversation.py`; edited `app/api/endpoints/{chat,conversation,public_endpoints}.py`, `app/schemas/{chat,__init__}.py`, `app/models/conversation.py`, `app/main.py`, `app/core/config.py`, `app/graph/{nodes,why_nodes}.py`, `app/services/{nl2sql_service,prompt_builder,ppt_service,chat_history_service}.py`, `app/services/handlers/{conversational,data_query,document_query}_handler.py`, `app/utils/{llm_factory,azure_foundry_llm}.py`.

---

## Why this changed
Two failure modes of `POST /api/v1/chat/stream`:

1. **A network drop on the user's side** cancelled the generation (the answer was only saved at the very end), so the user came back to an empty response, and there was no way to stop a running answer.
2. **A backend error** either tore the stream down with no information, or was swallowed into a made-up answer: any exception in the graph became `error_message: "An unexpected error occurred during processing."`, which `handle_conversational` then had the (possibly broken) LLM narrate; a semantic-layer outage was narrated as a SQL problem; a failed investigation (`why`) streamed "Sorry, I encountered an error during the investigation" and **saved that as the answer**.

Both had the same root cause: generation was welded to the HTTP connection. Now it runs in a detached task that survives the client disconnecting, progress and the final answer are persisted as it goes, every failure is reported in-band as a structured `error` event, and Stop is an explicit call.

---

## 1. New first event: `meta`
```
event: meta
data: {"v": {"conversation_id": "…", "message_id": "…", "human_message_id": "…", "is_new_conversation": true}}
```
**Store `message_id` and `conversation_id` immediately.** `message_id` is the AI reply: what you poll (§5) and stop (§6). The same ids are in the response headers `X-Conversation-ID`, `X-Message-ID`, `X-Human-Message-ID` (now readable cross-origin), which arrive before the first byte, so they are the earliest source. A new conversation's id used to arrive only at the very end.

## 2. New terminal event: `error`
```
event: error
data: {"v": {"code": "llm_unavailable", "message": "The AI service is temporarily unavailable. Please try again.",
             "retryable": true, "message_id": "…", "conversation_id": "…", "partial": false}}
```
- **Always followed by exactly one `end`.** `end` is the last event of every stream, success or failure. The HTTP status is still `200` (the stream had started).
- `message` is a fixed, user-safe string: show it as is. It never contains exception text.
- `partial: true` means answer text had already streamed: **keep showing it** and render the error under it. The partial text is saved too.
- `retryable: true` → offer **Retry** (send the same question again as a normal new turn). The failed turn stays in the conversation as `status: "failed"`; hide it once the user retries. The backend ignores failed turns when building the next turn's history.
- On `error`, stop the status indicator ("Generating SQL…").

| `code` | meaning | `retryable` |
|---|---|---|
| `llm_rate_limited` | AI service busy (429) | yes |
| `llm_unavailable` | AI service 5xx / connection failure | yes |
| `llm_timeout` | AI service too slow | yes |
| `context_service_unavailable` | the semantic layer could not be reached (or rejected the request) | yes |
| `generation_timeout` | the turn exceeded its time budget | yes |
| `generation_interrupted` | the server restarted mid-answer | yes |
| `stopped_by_user` | the user pressed Stop (§6; **not an error**) | yes |
| `content_filtered` | blocked by the content filter | **no** |
| `internal_error` | anything else | yes |

Transient failures (rate limit, 5xx, timeouts) are retried automatically on the backend first (a `status` event "The AI service is slow to respond, retrying…" may appear), so an `error` event means the retries are already used up.

## 3. Heartbeat comment lines
After 15 s of silence the server sends `: ping`. **The stream parser must ignore any line starting with `:`** or pings will break a JSON parser. They keep proxies / the Azure front end (~230 s idle limit) from dropping a long answer.

## 4. Real HTTP statuses before the stream opens
JSON `{"detail": …}` bodies, *before* any SSE:

| status | when |
|---|---|
| `400` | empty question |
| `404` | `conversation_id` does not exist / is not yours |
| `429` | too many answers being generated for this user right now (`Retry-After: 5`) |
| `503` | database unavailable, or the server is restarting (`Retry-After: 5`) |

## 5. Network drop → poll `GET /api/v1/chat/messages/{message_id}`
When the stream ends **without an `end` event**, or the fetch/reader throws, and you have `message_id` from `meta`/the headers: the answer is still being generated (or is done). Poll (auth as usual; `Cache-Control: no-store`):

```json
{
  "id": "…", "conversation_id": "…", "role": "ai",
  "status": "generating",              // "generating" | "complete" | "failed"
  "content": "text so far…",           // grows while generating
  "chart_data": null, "sql_query": null, "response_source": null,
  "why_plan": null, "why_findings": null, "why_synthesis": null, "why_stage": null,
  "error_code": null, "error": null,   // error = {code, message, retryable} when status == "failed"
  "created_at": "…", "updated_at": "…"
}
```
- It is the same shape as one message of `GET /conversations/{id}/messages`, so a recovered answer renders exactly like a reloaded one. While `generating` only `content` is filled in; the payload arrives with `complete`. A `failed` row keeps whatever existed.
- Poll every ~2 s, backing off to ~5 s. Stop on `complete` / `failed`, on `404`, or after ~5 minutes ("taking longer than usual").
- `content` of a data answer contains the same `:::CHART_WIDGET:::` marker as the messages list.
- On `401`, refresh the token and continue. Do not compute staleness client-side: a dead producer's row flips to `failed` / `generation_interrupted` on its own (lazily, on the next read).
- Documents' `citations` are not part of the row (they never were); the Sources panel keeps using `GET /context/messages/{id}`.

## 6. Stop: `POST /api/v1/chat/messages/{message_id}/stop`
After a disconnect the server **keeps generating on purpose** (that is what makes recovery work), so aborting the fetch does not stop the work or the LLM spend. The Stop button:
1. `abortController.abort()` on the stream fetch (the UI stops updating at once).
2. `POST /chat/messages/{message_id}/stop` (no body) with the id from `meta`/the headers.
3. Keep the partial text on screen and mark it **stopped**. No polling afterwards.

Response: `200`, the same shape as §5, normally `status: "failed"`, `error_code: "stopped_by_user"`, `error: {code, message: "You stopped this response.", retryable: true}`. `content` is what the server had flushed (up to ~1 s behind what the user saw): **keep rendering the text you have locally**.
- **Idempotent and race-safe.** If the message already finished you get it back unchanged: `status: "complete"` (the stop lost the race against the last token: show the full answer instead of "stopped") or `status: "failed"` with its original error. Calling it twice is fine.
- Errors: `404` unknown message / not yours; `400` not an AI message.
- `stopped_by_user` is **not a red error**: render the partial text with a small neutral "Stopped" label (and "Regenerate" if you like). It appears as the `error` SSE event to any client still attached (another tab), in `GET /messages/{id}`, and in the messages list, so a reload after a stop shows the partial text with the label.
- Server side: the row is closed first, then generation is cancelled: instantly if it runs in the process that got the request, otherwise within about a second (the producer's progress flush finds the row closed). During a long silent stage (SQL executing) a stop that lands on another worker can take up to `CHAT_TOUCH_INTERVAL_S` (10 s) to actually stop the work; the UI and any poller see "stopped" immediately.

## 7. The messages list
`GET /conversations/{id}/messages` now returns every message with **new fields** (all additive): `status` (`"generating" | "complete" | "failed"`; always `"complete"` for human messages and for old messages), `error_code`, `error` (`{code, message, retryable}` when failed) and `updated_at`.
- A `generating` row: render a loading state and poll it (§5). A `failed` row: render `content` (maybe partial or empty) and the `error` under it, with Retry if `error.retryable`.
- Shared conversations (`/shared-conversation/…`) and PPT exports only ever include `complete` messages. Feedback / actions make no sense on a failed message: hide them.

## 8. Behaviour changes worth knowing
- **Errors are reported, not narrated.** An exception in the graph, a semantic-layer outage, or an LLM outage that survives its retry now ends the turn with an `error` event and a `failed` row. There is no canned "unexpected error" text, and no LLM call is made to explain an LLM outage.
- **A failed SQL query is explained from its error, not reported as "no data"** (SQL invalid after the corrections, execution error). A query that genuinely returns zero rows is unchanged. These are normal `complete` answers, not `error` events.
- **A semantic-layer failure is `context_service_unavailable`**, after one retry. This includes a rejected request (4xx, e.g. a document scope the layer does not know), which used to be narrated as a SQL error.
- **A document search that finds no relevant excerpts** is explained by the model ("nothing relevant in the documents", scoped to the selected document if any) via a new small prompt, instead of reusing the SQL "0 rows" prompt. The old static line "I couldn't find any relevant document content…" in `document_query_handler` was unreachable and is removed. (The line "I couldn't find relevant data or document content…" lived in the planner's handler and went away with the planner on 2026-10-16.)
- **If the AI service fails while writing the summary of data that was already fetched**, the answer degrades: a short fixed line replaces the summary and the chart / insights are still delivered. If it fails *after* text has started streaming, the turn fails with the partial text kept (`partial: true`). A failing insights stage is skipped when no insight text had streamed.
- **Why investigation:** one check whose SQL generation fails (AI outage that survived the retry) is recorded as a failed step and the investigation carries on; a failure of the graph itself ends the turn with an `error` event. The plan and the findings gathered so far are saved with the failed turn; `why_stage` stays `NULL` so it is not mistaken for a pending reframe question. A stopped investigation behaves the same way.
- New conversations are created with the title "New Conversation"; the real title is generated concurrently with the answer and saved before `end`. Re-fetch the conversation list after `end` to show it. (Creating a conversation no longer blocks the request on an LLM call.)
- **Messages are ordered on ids, not on whole rows (a MySQL "Out of sort memory" fix).** `SELECT <all message columns> ... ORDER BY created_at` fails with MySQL error 1038 as soon as the conversation holds a message with a very large JSON column (a why-investigation's `why_findings` / `why_summary_rows`), because the server's `sort_buffer_size` is small (256 KB on the Azure server: the same query with the previous plain `ORDER BY created_at` failed too, so this was already latent). The result was a 500 on `GET /conversations/{id}/messages` and also on sending a new question in that conversation (the history window and the pending-why lookup have the same shape), on shared links, the PPT export, the admin conversation view and the feedback lookups. Now `get_all_conversation_messages`, `get_conversation_messages`, `get_last_why_message`, the new `get_previous_message` (used by feedback and the admin negative-feedback log) and the admin messages view sort **ids only** and then fetch the rows by id (`crud_conversation.messages_in_order`). Ordering is unchanged (time, human before AI on a tie). No migration. Raising `sort_buffer_size` on the server would also help but is not needed.
- `message_id` is always a real id now; the old `"error_saving_message"` sentinel is gone (a failed save becomes an `error` event).
- Generation continues on the server after the client disconnects, bounded by `CHAT_GENERATION_TIMEOUT_S`, so an abandoned question still costs an LLM call. Every LLM client now has a request timeout.

## 9. Config (all optional, defaults in `app/core/config.py`)
`LLM_REQUEST_TIMEOUT_S` (60), `LLM_SQL_REQUEST_TIMEOUT_S` (120), `CHAT_GENERATION_TIMEOUT_S` (300), `CHAT_GRAPH_TIMEOUT_S` (180), `CHAT_HEARTBEAT_S` (15), `CHAT_STALE_AFTER_S` (120), `CHAT_FLUSH_INTERVAL_S` (1), `CHAT_TOUCH_INTERVAL_S` (10), `CHAT_MAX_ACTIVE_PER_USER` (3), `CHAT_MAX_ACTIVE_GLOBAL` (40), `CHAT_SHUTDOWN_GRACE_S` (20). Starting values: calibrate from the logs. The two caps are per process.

---

## Deploy order
1. The planner-removal release (`2026-10-16-remove-data-planner.md`, migration `c4f1d2a9b7e3`) must already be live on the target database.
2. **Run `alembic upgrade head` first** (migration `e7a3b5c9d1f4`: `messages.status` with server default `'complete'`, `messages.error_code`, `messages.updated_at`). Additive and defaulted, so the *current* code keeps working against the new schema. The new code needs the columns, so migrate before deploying it. On MySQL ≥ 8.0.12 adding a column is instant; older versions rebuild the table, so run it off-peak.
3. Deploy the backend. The **current frontend keeps working** against it: it ignores unknown events (`meta`, `error`), `: ping` lines carry no `event:` line and are skipped, `message_id` / `end` still arrive; an `error` event simply ends the answer with the text that streamed. Reloading mid-answer shows the `generating` row as an empty answer until it completes.
4. Deploy the migrated frontend **last**; it must not go out before the backend (`/stop` and `/messages/{id}` would 404 and there would be no `meta`).
5. **If you ever roll the backend back**, first run `UPDATE messages SET status='failed' WHERE status='generating'`: the old code does not filter by status and would feed partial answers into history.

**Infra to confirm** (not visible in the repo): the Azure startup command / worker count / gunicorn `--timeout` (a call that blocks the event loop longer than the gunicorn timeout kills the worker and every in-flight generation on it), and `WEBSITES_CONTAINER_STOP_TIME_LIMIT` (how long the platform gives the app to drain on a restart). Stop works across workers through the database row, so no sticky routing is required.

## Verification
No test suite exists in this repo, so deterministic checks with fakes (no MySQL, no LLM, no semantic layer, no network):
- The real runner, service, crud and endpoint functions on a file-backed SQLite with a fake graph, fake handlers and a fake why graph: event order (`meta` first, `end` exactly once on success / failure / stop), headers, placeholder row before the first byte, disconnect mid-stream still finalizes, Stop on the same worker and through the database row only, Stop racing completion, Stop twice, unknown / human message, every `classify` mapping, graph exception / transient / persistent / hang, whole-turn timeout, heartbeats, the per-user and global caps (429, no rows created), shutdown (503 / interrupted rows), the recovery endpoint, conversational / document / why turns (clarification, investigation, failure keeping partial findings), title timing, history excluding failed turns and orphaned human rows, `only_complete`. Run six times in a row (it caught and I fixed a race where an in-flight progress write could revive a row the producer had just marked interrupted).
- The real nodes / `run_nl2sql` / handlers with scripted fake LLMs: retry before the first chunk vs. re-raise after text, summary / insights degradation, `ContextServiceError`, the rewriter's `retry_sync`, `run_nl2sql` raising an LLM outage while SQL-level failures stay results, per-step isolation in `why_executor`, the new document prompt.
- Alembic offline: single head, upgrade and downgrade DDL.
- **Not done:** a live run (real LLM, semantic layer, MySQL, browser). The MySQL-only reaper SQL (`NOW() - INTERVAL`) was compiled for the MySQL dialect and read, not executed. After the deploy: a data question, a document question, a why question; cut the network mid-answer and reload; press Stop mid-text and mid-chart; open the same conversation in two tabs and Stop from one.

## Left as it was
`API_Endpoint_Documentation.docx` still describes the old contract and needs a manual update (new endpoints and events, the `error` object). The static summary fallback line (`SUMMARY_UNAVAILABLE_TEXT`) is intentional: the data was fetched, only the model was unavailable.
