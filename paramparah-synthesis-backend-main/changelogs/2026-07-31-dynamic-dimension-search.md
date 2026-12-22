# Dynamic dimension search — "@mention" picker is no longer hardcoded to Campaign/Product

**Date:** 2026-07-31
**Type:** Breaking for the two endpoints it replaces — `GET /campaigns` and `GET /products` are **removed**, not deprecated. No other endpoint is affected.
**Backend files touched:** `app/services/context_service.py` (rewritten), `app/schemas/context.py`, `app/api/endpoints/context.py`, `app/services/semantic_layer_service.py`, `app/core/config.py`, `app/db/source_db.py`.

---

## Why this changed

The "@mention" smart-suggestions picker (autocomplete for things like Campaign/Product names in chat) was hardcoded end to end: one endpoint per dimension (`/campaigns`, `/products`), each backed by a bespoke function pointed at one specific table/column (`dbo.DimCampaign.CampaignName`, `dbo.DimProduct.ProductName`). Adding a third searchable dimension meant writing a third hardcoded endpoint on our side, plus a third hardcoded picker entry on yours — for every tenant, even though which dimensions are searchable is workspace-specific.

Which dimensions are searchable — and what table/column backs each one — now comes from the semantic layer (`GET /api/workspaces/{workspace_id}/dimensions/searchable`). Our backend fetches that metadata and executes the actual search against the source warehouse (the frontend still never talks to the semantic layer directly). The picker is now driven entirely by data, not by a fixed Campaign/Product list.

---

## 1. `GET /campaigns` and `GET /products` are removed

No replacement at those paths. Any frontend code calling them directly needs to move to the two new endpoints below before this ships.

## 2. New: `GET /api/v1/context/dimensions`

Lists every dimension currently searchable in this workspace — this is what should drive the picker's list of entries (e.g. the `[CAMPAIGN]` / `[PRODUCT]` badges in the current UI screenshot) instead of a hardcoded array.

```json
{
  "dimensions": [
    { "key": "campaign", "label": "Campaign" },
    { "key": "product", "label": "Product" },
    { "key": "channel", "label": "Channel" }
  ]
}
```

- `key` — stable identifier; pass this to the values endpoint below.
- `label` — display text for the picker entry.

The list can grow, shrink, or reorder over time as the workspace's semantic layer configuration changes — **do not assume `campaign`/`product` are always present, and do not hardcode a fixed set of keys.** Build the picker's dimension list entirely from this response.

## 3. New: `GET /api/v1/context/dimensions/{dimension_key}/values`

Replaces both `/campaigns?search=...` and `/products?search=...` with one generic endpoint, parameterized by whichever `key` came from `GET /dimensions`.

```
GET /api/v1/context/dimensions/campaign/values?search=Spring
```

```json
{
  "dimension": "campaign",
  "values": ["Spring Sale 2026", "Spring Clearance"]
}
```

- `search` is optional — omit it to get a default list (same "first 30, alphabetical" behavior the old endpoints had with no search term).
- Results are capped at 30 values, same as before.
- `values` is a flat list of strings now, not a list of `{campaign_name: "..."}` / `{product_name: "..."}` objects — one less level of nesting to unwrap, and it's the same shape regardless of which dimension you're querying.

**Error responses:**
- `404` — `dimension_key` isn't one of the keys `GET /dimensions` returned (e.g. stale/cached picker state after the workspace's searchable dimensions changed).
- `502` — the semantic layer or source warehouse couldn't be reached.

## 4. Migration mapping (old → new)

| Old | New |
|---|---|
| `GET /campaigns?search=X` | `GET /dimensions/campaign/values?search=X` |
| `GET /products?search=X` | `GET /dimensions/product/values?search=X` |
| Hardcoded picker entries (`CAMPAIGN`, `PRODUCT`) | `GET /dimensions` response, rendered dynamically |

**Action needed:** replace the picker's hardcoded dimension list with a call to `GET /dimensions` (cache it client-side for the session — it changes rarely), and swap `/campaigns`/`/products` calls for `GET /dimensions/{key}/values`, passing whichever `key` the user selected from that list.

## 5. What did *not* change (no action needed)

- Response format for a successful values lookup is the same shape as before, minus the per-dimension object wrapper (see §3) — still a simple list, still capped at 30.
- Auth — both new endpoints require the same bearer token as everything else under `/context`.
- No new request fields anywhere else in the app; this only affects the picker's data source.

---

## Backend implementation notes (for reference, not required reading for frontend work)

- New semantic-layer client function `fetch_searchable_dimensions()` (`app/services/semantic_layer_service.py`), backed by a new `SEMANTIC_LAYER_SEARCHABLE_DIMENSIONS_URL` config property — same GET + query-param-auth pattern as `fetch_ontology_terms()`/`fetch_why_rules()`, including defensive handling of a bare-array vs. `{"dimensions": [...]}` envelope.
- `app/services/context_service.py` was rewritten from two bespoke functions (`get_campaign_names`, `get_products`) into two generic ones (`list_searchable_dimensions`, `search_dimension_values`). Along the way, two real bugs in the old code were fixed:
  - The old campaign search built its `LIKE` clause via raw f-string interpolation of the search term — a SQL-injection-shaped bug. The new code binds the search term as a real SQL parameter (`sqlalchemy.text` with `:search`).
  - The old product search had no row cap at all. The new code caps every query at 30 rows, matching the campaign endpoint's existing behavior.
  - Table/column names still come from an external API response (the semantic layer), so they can't be parameter-bound — they're validated against a strict identifier allowlist before being used to build SQL, and rejected (with a `502`, not a silent bad query) if they ever don't match.
- New `get_source_engine()` accessor (`app/db/source_db.py`) — exposes the raw SQLAlchemy engine so this feature can use genuine bound-parameter execution, rather than the LangChain `SQLDatabase.run()` wrapper the rest of the app uses for LLM-facing SQL.
- Dimension metadata is cached for 1 hour (rarely changes); search results are cached per `(dimension_key, search)` pair, also 1 hour — same TTL the old per-dimension caches used.
