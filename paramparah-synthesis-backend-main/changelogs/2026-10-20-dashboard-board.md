# Dashboard board: tile layout, stored runs, bounded re-runs, a hardened pin

**Date:** 2026-10-20
**Type:** Additive (every existing dashboard endpoint keeps its shape). New endpoints, new fields on the pin response and the list response, new limits; **one DB migration must run before the code deploys** (see "Deploy order"). Pinning now refuses what it used to accept (see section 4).
**Backend files:** new `alembic/versions/d9a4e6b2c8f1_added_layout_and_refresh_to_dashboard_visuals.py`, `app/services/dashboard_service.py`; edited `app/models/dashboard.py`, `app/schemas/dashboard.py`, `app/crud/dashboard.py`, `app/api/endpoints/dashboard.py`, `app/core/config.py`, `app/services/visual/render.py`.

---

## Why this changed
A dashboard was a column of full answer cards. Every open re-ran every tile's SQL (two queries per tile: a count and a page) and the driver call ran on the event loop, so a dashboard of a dozen tiles stalled the whole worker, chat streams included. Tiles could not be ordered, resized or renamed, a dashboard could not be renamed or copied, pinning an answer twice added it twice, and pinning accepted any message id (not only the caller's).

The dashboard is now a board: each tile keeps the numbers of its **last run** and the board is drawn from those with no query; a tile is re-run on demand (or in the background when its numbers are old), a few at a time, off the event loop.

---

## 1. The board: `GET /api/v1/dashboards/{id}/tiles`
Runs **no query** against the source database. Returns every tile in board order:

```json
{"dashboard_id": "…", "dashboard_name": "Sales board", "total": 7,
 "max_tiles": 12, "stale_after_seconds": 900, "refresh_concurrency": 3,
 "tiles": [{"id": "…", "chart_title": "Leads by month", "message_id": "…", "conversation_id": "…",
            "size": "m", "position": 0, "refreshed_at": "2026-10-20T09:14:02+00:00", "refresh_error": null,
            "added_at": "…", "legacy": false, "chart_data": { "version": 2, "title": "…", "layout": "trend", "as_of": "…",
              "facts": { … }, "table": {"layout": "standard", "schema": […], "rows": [first DASHBOARD_TILE_ROWS], "pagination": {…}} }}]}
```
- `chart_data` is a **slim copy**: the head of the snapshot, its `facts`, and only the first `DASHBOARD_TILE_ROWS` rows of the table (the stored answer is not trimmed). The whole table loads when a tile is opened (`GET /dashboards/chart/{id}`, unchanged).
- An answer stored in the older chart shape has `legacy: true` and `chart_data = {chart_type, title, table_data (first rows), table_schema, pagination}`.
- `conversation_id` is the chat the answer came from (`null` once that chat was deleted): "open in chat".
- `refreshed_at` is ISO with its zone (UTC). `null` = never re-run since it was pinned; use the snapshot's `as_of`.
- `GET /dashboards` (the list) gains `max_tiles`, and its per-dashboard counts are one grouped query instead of one per dashboard.

## 2. Re-running a tile: `POST /api/v1/dashboards/{id}/visuals/{visual_id}/refresh`
Re-runs the tile's stored query through its stored spec (no LLM; an older-shape answer goes through the old chart pipeline) and **stores** the result: `chart_data` (stamped `refreshed_at`, `default_view` carried), `refreshed_at`, and `refresh_error = null`. Returns the tile.

- **A failed run is still a 200** with the tile: its last numbers are kept and `refresh_error` is a short user-safe sentence ("Couldn't re-run this tile's query."). The cause goes to the log, never to the response. The next successful run clears it.
- At most `DASHBOARD_REFRESH_CONCURRENCY` re-runs query the source database at the same time (a process-wide semaphore); the rest wait.
- **The source query now runs in a worker thread** (`visual.render.default_fetch`): the driver is synchronous and used to block the event loop for the whole query. This also applies to `GET /dashboards/chart/{id}` and every table page / search / sort / filter. Chat generation is untouched.

## 3. Layout, names, copies
- `PUT /dashboards/{id}/layout` `{"tiles": [{"visual_id": "…", "size": "w"}, …]}`: every tile of the dashboard exactly once, in the order they now go (`position` = list index); `size` (`s`, `w`, `m`, `l`) only where it changes, omitted = keep. Anything else is a `422 layout_mismatch`. `size` is `null` until the user picks one (the frontend then uses the default for the kind of answer). 204.
- `PATCH /dashboards/{id}` `{"dashboard_name": "…"}` renames (trimmed, 1 to 255 characters; the same rule now applies when creating one). `PATCH /dashboards/{id}/visuals/{visual_id}` `{"chart_title": "…"}` retitles a tile.
- `POST /dashboards/{id}/duplicate` -> a new dashboard "<name> (copy)" with the same tiles, order, sizes and last numbers. A dashboard that was already over the cap copies whole.

## 4. Pinning is stricter: `POST /dashboards/{id}/visuals`
- The answer must be **the caller's own** (it used to accept any message id) and **finished** (`status == complete`).
- Pinning an answer that is already on the dashboard adds nothing: `201` with `already_pinned: true` and the existing tile's id.
- A dashboard takes `DASHBOARD_MAX_TILES` tiles (default 12). Over it: `409 {"code": "dashboard_full", "message": "…", "limit": 12}`. Dashboards that already hold more stay readable and can be copied; they cannot take more.
- A new tile goes last (`position = max + 1`).
- **Errors from this endpoint and the new ones carry `detail: {"code", "message", ...}`** (codes: `dashboard_not_found`, `message_not_found`, `answer_not_ready`, `no_query`, `dashboard_full`, `layout_mismatch`). The older endpoints keep their plain-sentence `detail`.

## 5. Settings (environment, all optional)
| setting | default | meaning |
|---|---|---|
| `DASHBOARD_MAX_TILES` | 12 | tiles one dashboard takes |
| `DASHBOARD_STALE_AFTER_S` | 900 | a tile whose last run is older is re-run in the background when its dashboard is opened (the client does it; this is the value it is told) |
| `DASHBOARD_TILE_ROWS` | 10 | rows of the table kept in a tile's payload |
| `DASHBOARD_REFRESH_CONCURRENCY` | 3 | tile re-runs against the source database at the same time, per process |

## 6. Schema
`dashboard_visuals` gains `position INT NULL`, `size VARCHAR(8) NULL`, `refreshed_at DATETIME NULL`, `refresh_error VARCHAR(255) NULL`. Existing tiles are numbered per dashboard in the order they were pinned (oldest first, so a new pin goes last; the old page listed the newest first).

---

## Deploy order
1. `alembic upgrade head` (revision `d9a4e6b2c8f1`, four `ADD COLUMN`s plus the numbering of existing tiles) **before** the new backend: the model selects the new columns, so the new code against the old schema fails on every dashboard call.
2. The backend. The previous frontend keeps working against it (the old endpoints are unchanged); its pin now gets real errors (a full dashboard, someone else's answer) where it used to get a success.
3. The frontend (version 1.5.0).

Rollback: the previous backend ignores the new columns, so the code can be rolled back with the migration applied. `alembic downgrade -1` drops the four columns (and with them the arrangement and the stored re-run times; the tiles themselves are kept).

## Not done on purpose
- A statement timeout on the source database (a pyodbc connection hook that would also affect chat).
- Global filters such as a date range: the stored SQL is an opaque string, so they need a parameterised query design first.
- Sharing or exporting a dashboard, scheduled (server-side) refresh.
- `API_Endpoint_Documentation.docx` needs the new endpoints added by hand.
