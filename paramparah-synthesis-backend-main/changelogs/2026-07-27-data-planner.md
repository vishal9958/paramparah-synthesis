# Data Planner — "both" answers are now N-way plans, not a fixed 2-way split

> **Superseded 2026-10-16** by `2026-10-16-remove-data-planner.md`: the planner, `plan_ready` / `section_marker`, `data_plan` / `data_sections` and `section_id` are removed.

**Date:** 2026-07-27
**Type:** Additive / backward-compatible for `"db"` and `"doc"` turns. **Behavioral + shape change for `"both"` turns** — see below, this supersedes part of the `2026-07-23-auto-endpoint-both-source.md` changelog for `"both"` specifically.
**Backend files touched:** `app/graph/data_planner_nodes.py` (new), `app/prompts/data_planner/system_role.md` (new), `app/services/handlers/planned_query_handler.py` (new, replaces `app/services/handlers/hybrid_query_handler.py` — deleted), `app/utils/message_sections.py` (new), `app/graph/builder.py`, `app/graph/state.py`, `app/services/chat_service.py`, `app/models/conversation.py`, `app/schemas/chat.py`, `app/schemas/chart.py`, `app/crud/crud_conversation.py`, `app/crud/crud_chart.py`, `app/api/endpoints/chat.py`, new Alembic migration.

---

## Why this changed

The previous `"both"` implementation (see the 2026-07-23 changelog) hardcoded exactly two sections: one structured, one document. That worked for the common case but broke down when a question needed **more than one independent database query** — e.g. two unrelated KPIs from tables with no join path between them. There was no way to represent that; everything structured got crammed into one SQL query.

`"both"` turns are now handled by a **planner** that looks at everything the semantic layer already retrieved (schema, business rules, table relationships, matched KPIs, document chunks) and decides how many independent steps the question actually needs — 1 structured + 1 unstructured is still the common outcome, but it can now be more. Nothing changes for plain `"db"` or `"doc"` turns.

---

## 1. `response_source` values are unchanged

Still exactly `"db" | "doc" | "both"` — no new value. `"both"` still means "this answer draws on structured and unstructured sources together."

## 2. New SSE event: `plan_ready`

Fires once, early in a `"both"` turn, right after context retrieval and before any answer content streams:

```
event: status       {"v": "Planning..."}
event: plan_ready   {
  "goal": "Classify acquired customers by early behavior and summarize YouTube SEE guidance from your documents.",
  "steps": [
    {"id": "s1", "rationale": "Classify customers using the Routine Builder / Coupon Chaser rules", "source": "structured"},
    {"id": "s2", "rationale": "Summarize YouTube SEE strategy guidance from your documents", "source": "unstructured"}
  ]
}
```

This is the "here's what I'm doing" moment — same idea as `why_plan_ready` if you've already built UI for the why/diagnostic investigation feature (reuse that component if you have one; the shape is intentionally similar: `goal` + `steps[].rationale`).

`steps` can be **1, 2, or more** entries now — do not assume exactly 2.

## 3. Chart widget marker is now step-tagged

Previously the marker embedded in message text was a fixed `:::CHART_WIDGET:::`, and a `"both"` message could only ever contain one chart. Now, if a plan has multiple structured steps, a message can contain **multiple charts**, so the marker carries the step id:

```
:::CHART_WIDGET:s1:::
:::CHART_WIDGET:s2:::
```

The `chart_widget_marker` SSE event itself now also carries the id: `{"id": "s1"}`. Plain `"db"` turns (not `"both"`) are unaffected — they still emit `{}` with no id, and you can keep treating that as "the one chart in this message."

**Action needed:** update your marker-replacement logic to match `:::CHART_WIDGET(:.*)?:::` instead of the exact literal string, and use the `chart_data` event that immediately preceded each tagged marker to know which chart goes where.

## 4. New: `section_marker` event + `:::SECTION:sN:::` content token

Every step's content (not just charts) needs an unambiguous position in `content` — most importantly so you know exactly where an unstructured step's citations belong. A `section_marker` event now fires right before each step's content starts, **only when the plan has 2+ steps**:

```
event: section_marker   {"id": "s2", "source": "unstructured"}
```

Its text form embedded in `content` (and in `GET /messages` history) is `:::SECTION:s2:::`. Treat it exactly like `:::CHART_WIDGET:sN:::` — strip it before rendering, but use its position to split `content` into per-step chunks. Each chunk, in order, corresponds 1:1 to `data_sections[i]` (same `id`). For an unstructured chunk, render `data_sections[i].citations` at the end of that chunk — that's the one thing the chart marker alone can't tell you.

## 5. New SSE event sequence for a `"both"` turn

Sections now render in plan order, one per step, each preceded by a `section_marker` + `### {rationale}` header **only when the plan has 2+ steps** (a 1-step plan — e.g. only the structured side survived — renders with no header/marker, identical to a plain single-source answer):

```
event: response_source     {"v": "both"}
event: status               {"v": "Planning..."}
event: plan_ready           {...}                          ← new, see #2
event: status               {"v": "Generating SQL query..."}
event: section_marker       {"id": "s1", "source": "structured"}     ← new, see #4
event: delta                "### Classify customers using the Routine Builder / Coupon Chaser rules\n\n"   ← step header, omitted if only 1 step
event: delta                (opening summary text for this step)
event: generating_chart     {...}
event: chart_data           {"v": {...}}
event: chart_widget_marker  {"id": "s1"}                    ← now carries an id, see #3
event: delta                (insights text, if numeric)
event: section_marker       {"id": "s2", "source": "unstructured"}
event: delta                "### Summarize YouTube SEE strategy guidance from your documents\n\n"      ← next step's header
event: delta                (document-grounded answer, scoped to just this step's sub-question)
event: citations            {"v": [...]}
```

Event vocabulary from before is unchanged (`delta`, `generating_chart`, `chart_data`, `chart_widget_marker`, `citations`) — `plan_ready` and `section_marker` are the only new event types. The other differences: the step header text is no longer the fixed `"## From your documents"`, it's the plan's own per-step `rationale`; and there can now be more than 2 sections.

**Graceful degradation is unchanged:** a step that failed or came back empty is simply skipped — no error section, no empty chart. If every step failed, you get one explanatory `delta` and nothing else, same as before.

## 6. Historical messages — two new fields on `MessageInfo`

`GET /api/v1/conversations/{id}/messages` now includes, for `"both"` messages only (`null` for `"db"`/`"doc"`):

```json
{
  "data_plan": {
    "goal": "Classify acquired customers by early behavior and summarize YouTube SEE guidance from your documents.",
    "steps": [
      {"id": "s1", "source": "structured", "question": "...", "rationale": "...", "table_names": [...], "status": "done"},
      {"id": "s2", "source": "unstructured", "question": "...", "rationale": "...", "table_names": [], "status": "done"}
    ]
  },
  "data_sections": [
    {"id": "s1", "source": "structured", "rationale": "...", "sql_query": "...", "chart_data": {...}, "chart_config": {...}, "citations": null, "status": "done", "error": null},
    {"id": "s2", "source": "unstructured", "rationale": "...", "sql_query": null, "chart_data": null, "chart_config": null, "citations": [...], "status": "done", "error": null}
  ]
}
```

**How to use these when loading conversation history:**
1. Parse `content` (unchanged — it's still one markdown blob).
2. If `data_sections.length > 1`, split `content` on `:::SECTION:sN:::` tokens — each resulting chunk maps 1:1, in order, to `data_sections[i]`. If `data_sections.length === 1`, skip this step; there are no markers and the whole `content` is that one section.
3. Within each chunk, splice the chart widget wherever you find `:::CHART_WIDGET:sN:::`, using that same `data_sections[i]`.
4. If `data_sections[i].source === "unstructured"`, render its `citations` array (same citation-card component you already built for the plain `"doc"` case) at the end of that chunk.

`data_plan` is optional to use — it's there if you want a "show the plan" collapsible (reuse the why-investigation plan UI if you have one). It's deliberately the same `{goal, steps}` shape as the `plan_ready` SSE event (§2) — no separate parsing logic needed for the live vs. historical case.

**No backward-compat bridge — read `data_sections` exclusively for planned messages.** The singular `chart_data`/`chart_config`/`sql_query` fields on `MessageInfo` are `null` for every `"both"` message (there's no single first-section fallback anymore — an earlier draft of this feature backfilled the first structured section into those fields, but that made a "both" message look identical to a `"db"` message with one chart, silently hiding every other step). Plain `"db"`/`"doc"` messages are unaffected — those fields work exactly as before.

## 7. Pagination, export, and save-chart now take a `section_id`

A planned message can have **multiple independent structured sections**, each with its own SQL/chart — `GET /paginate/{message_id}`, `GET /{message_id}/export`, and `POST /charts` previously all read the message's singular `sql_query`/`chart_config` directly, so they could only ever operate on one chart per message. All three now accept an optional `section_id`:

```
GET  /api/v1/chat/paginate/{message_id}?page=2&limit=50&section_id=s3
GET  /api/v1/chat/{message_id}/export?section_id=s3
POST /api/v1/charts   { "title": "...", "message_id": "...", "section_id": "s3" }
```

**When `section_id` is required:** only when the message has 2+ structured sections (i.e. `data_sections` has more than one entry with `"source": "structured"`) — pass the `id` of whichever section's chart the user is interacting with (paginating a table, exporting, or clicking "save chart" on a specific section's widget). **When it's safe to omit:** plain `"db"` messages, and `"both"` messages with exactly one structured section — both resolve automatically, same as before.

**If you omit it when it's actually required:** the endpoint returns `400` with a message telling you to pass `section_id` (rather than silently picking the wrong chart or returning nothing) — so this fails loud and early during your integration, not as a subtle wrong-chart bug in production. **If you pass an `id` that doesn't exist on the message:** also `400`, with a message naming the bad id.

## 8. What did *not* change (no action needed)

- No new request fields on `POST /stream` — same as before, `source_type: "auto"` (the default) is what makes `"both"` possible.
- No new SSE event types besides `plan_ready` and `section_marker`.
- `routing_reasoning`/`routing_confidence` behave the same as before.
- Plain `"db"` and `"doc"` turns are completely unaffected — same events, same marker format, same schema fields, same pagination/export/save-chart behavior (no `section_id` needed) as always.

---

## Backend implementation notes (for reference, not required reading for frontend work)

- New graph nodes `data_planner_node` → `data_executor_node` (`app/graph/data_planner_nodes.py`) replace the old direct `nl2sql_node` routing for `response_source == "both"` only. `"db"` still routes straight to `nl2sql_node`, unchanged.
- New handler `app/services/handlers/planned_query_handler.py` replaces `app/services/handlers/hybrid_query_handler.py` (deleted).
- New `Message` columns `data_plan` (JSON) and `data_sections` (JSON), migration `a1b2c3d4e5f6_add_data_plan_and_data_sections_to_.py`. Both nullable — existing `"db"`/`"doc"` rows are unaffected.
- New `app/utils/message_sections.py` — `resolve_message_sql_and_config(message, section_id)`, the single place `/paginate`, `/export`, and `POST /charts` resolve which chart a request means, shared so the three don't drift.
- `chat_service._format_chat_history` now builds one `[Source: ...]` block per `data_sections` entry for planned messages, instead of describing only the (now-null) singular `sql_query`/`chart_data` columns — otherwise every step but one would silently vanish from the model's memory on the very next turn. Each unstructured step's answer text is recovered from `content` via the `:::SECTION:sN:::` markers (§4).
