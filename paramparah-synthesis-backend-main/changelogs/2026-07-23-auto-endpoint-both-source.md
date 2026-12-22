# `/auto` dual-source ("both") support

> **No longer produced as of 2026-10-16** (see `2026-10-16-remove-data-planner.md`): the semantic layer no longer routes a question to both sources, so the backend has no "both" branch. The value still exists on old rows.

**Date:** 2026-07-23
**Type:** Additive / backward-compatible — no breaking changes, but frontend has an implicit assumption that needs updating (see below).
**Backend files touched:** `app/graph/nodes.py`, `app/graph/builder.py`, `app/services/chat_service.py`, `app/services/handlers/hybrid_query_handler.py` (new), `app/schemas/chat.py`, `app/schemas/context.py`, `app/api/endpoints/context.py`, `app/graph/state.py`, `app/models/conversation.py`

---

## What changed upstream (semantic layer)

The semantic layer's `POST /api/mcp/context/auto` can now route a question to **both** structured and unstructured sources at once, instead of always picking exactly one. This only happens when a question genuinely can't be fully answered from a single source (conservative — most questions still resolve to one source, unchanged).

- `source_used` can now be `"structured"`, `"unstructured"`, **or `"both"`** (new).
- When `"both"`, both `structured_context` and `unstructured_context` are populated simultaneously in the semantic layer's response (previously exactly one was always non-null, the other always null).

This backend already fully absorbs that change — see below for what's now different in **our own** API surface.

---

## What changed in this backend's API

### 1. `response_source` has a new possible value: `"both"`

Every place `response_source` appears now allows three values instead of two:

```
"db" | "doc" | "both"
```

This affects:

| Where | Field |
|---|---|
| `POST /api/v1/chat/stream` SSE — `response_source` event | `{"v": "db" \| "doc" \| "both"}` |
| `GET /api/v1/conversations/{id}/messages` — each message | `MessageInfo.response_source` |
| `GET /api/v1/context/messages/{message_id}` | `MessageContextResponse.response_source` |

**What `"both"` means:** the answer combines structured (SQL/chart) findings and document-grounded findings into **one AI message**, presented as two sections. We do not send them as two separate messages.

### 2. New SSE shape for `"both"` answers (`POST /api/v1/chat/stream`)

When a turn resolves to `response_source: "both"`, the event sequence is the **union** of the existing structured-answer and document-answer sequences, in this order, all within the same message/turn:

```
event: response_source     {"v": "both"}
event: delta                (opening summary text, structured section)
event: generating_chart     {"step": "chart_generation", "message": "Visualizing data..."}
event: chart_data           {"v": {...}}                 ← only if a chart was produced
event: chart_widget_marker  {}
event: delta                (insights text, if the result had numeric values)
event: delta                "\n\n## From your documents\n\n"   ← section separator, only when BOTH sections render
event: delta                (document-grounded answer text)
event: citations            {"v": [...]}                 ← same shape as the existing doc-answer citations event
```

This is **exactly the same event vocabulary you already handle** for `"db"` and `"doc"` answers individually — nothing new to parse, just now both sequences can appear back-to-back in one turn. No new SSE event types were introduced.

**Important — graceful degradation:** if only one side of a `"both"` decision actually produced results (e.g. SQL generation failed but document retrieval succeeded, or vice versa), you will only see that side's events. `response_source` will still say `"both"` (that's what the router decided), but e.g. no `chart_data`/`generating_chart` events will appear if the structured side didn't produce anything, or no `citations` event if the document side didn't. If *both* sides come back empty, you'll just get a single `delta` with an explanatory message and nothing else — no chart, no citations.

**⚠️ The stop-assuming-mutually-exclusive rule applies to your rendering logic too:** don't build your event handling around "either I get chart-related events OR I get citations, never both in the same turn." That assumption no longer holds.

### 3. What you need to change in the frontend

1. **Stop treating `response_source` as strictly binary.** Anywhere you currently do `if (response_source === "db") { ... } else { ... }` (implying "doc" is the only other option), add explicit handling for `"both"`.
2. **Render `"both"` as one message with two visual sections**, not two separate chat bubbles:
   - Section 1: the existing structured-answer UI (summary text + chart widget + insights) — reuse your existing `"db"` rendering path.
   - Section 2: the existing document-answer UI (answer text + citation cards) — reuse your existing `"doc"` rendering path, mounted right after section 1.
   - The `"## From your documents"` header text arrives as a literal `delta` chunk — you can either render it as-is (it's plain markdown, your existing markdown renderer should handle the `##`) or detect it and use it as a section-break signal in your own UI instead of rendering the literal heading. Either is fine; the backend doesn't require special client handling here.
3. **Handle the case where one section is simply absent** for a `"both"` turn (graceful degradation, see above) — don't render an empty chart card or an empty citations panel if those events never arrived. Same defensive handling you'd already want for a `"db"` turn where the chart legitimately has no data.
4. **Source badge/icon:** if you show a small icon/badge indicating "answered from database" vs "answered from documents" on a message, add a third state for `"both"` (e.g. both icons, or a combined icon) — same idea as items 1–2, just for whatever UI affordance you use to indicate source.
5. **Historical messages:** `GET /messages` and `GET /context/messages/{id}` both now return `"both"` as a possible `response_source` for past messages too — same handling applies when rendering conversation history, not just live streaming.

### 4. What did *not* change (no action needed)

- No new SSE event types — `"both"` reuses `response_source`, `delta`, `generating_chart`, `chart_data`, `chart_widget_marker`, `citations` exactly as they already behave individually.
- No new request fields — `source_type: "auto"` in your `POST /stream` request body already opts into this; you don't need to pass anything new to enable `"both"`. If you're explicitly forcing `source_type: "structured"` or `"unstructured"`, you'll never see `"both"` (it's only possible when the request uses `"auto"`, the default).
- `routing_reasoning` / `routing_confidence` (if you already surface these anywhere) behave the same as before, they just now sometimes describe a `"both"` decision instead of a single-source one.
- No schema fields were added or removed — this is a behavioral change on existing optional fields becoming simultaneously non-null, not a breaking schema change.

---

## Backend implementation notes (for reference, not required reading for frontend work)

- New handler: `app/services/handlers/hybrid_query_handler.py` — combines the existing structured and document answer flows into one streamed message with graceful per-side degradation.
- `response_source` persists as `"both"` on the `Message` row (`String(10)` column, no migration needed).
- `GET /api/v1/context/messages/{id}` strips `selected_tables` from the structured half of a `"both"` context the same way it already does for `"db"` — no extra frontend handling needed there, it's just as compact as before.
