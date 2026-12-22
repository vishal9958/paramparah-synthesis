# app/services/context_service.py
"""
Generic, semantic-layer-driven dimension search — backs the "@mention"
smart-suggestions picker in the frontend. Replaces the old hardcoded
get_campaign_names()/get_products() (each a bespoke function tied to one
specific table/column) with two generic functions that work for whatever
dimensions the semantic layer's /dimensions/searchable endpoint declares.

The semantic layer supplies the *metadata* (which dimensions are
searchable, and which table/column backs each one) — this module executes
the actual search against the source warehouse using that metadata, since
the frontend never talks to the semantic layer directly.
"""
import logging
import re

from cachetools import TTLCache
from sqlalchemy import text

from app.db.source_db import get_source_engine
from app.services.semantic_layer_service import fetch_searchable_dimensions

log = logging.getLogger(__name__)

# Short TTL — dimension metadata is edited live in the semantic layer (adding
# a dimension, repointing a table/column) and those edits should show up
# without needing a backend restart. A 1-hour TTL was tried first but left
# edits looking "stuck" for up to an hour, which is worse than the small
# extra load of a re-fetch every minute.
_DIMENSION_CACHE_TTL_SECONDS = 60
_dimension_metadata_cache = TTLCache(maxsize=1, ttl=_DIMENSION_CACHE_TTL_SECONDS)
_METADATA_CACHE_KEY = "dimensions"

# Search results depend on metadata (table/column per key), so they're kept
# on the same short TTL — a metadata change (e.g. repointed column) can't
# leave a longer-lived stale result cache behind it.
_dimension_values_cache = TTLCache(maxsize=512, ttl=_DIMENSION_CACHE_TTL_SECONDS)

# Identifiers can't be bound as SQL parameters — table_name/column_name come
# from an external API response, so this allowlist is the safeguard against
# a malformed/compromised response injecting SQL via the identifier itself.
# Allows an optional single-level schema prefix, e.g. "dbo.DimCampaign".
_IDENTIFIER_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$")

_RESULT_LIMIT = 30


async def _load_dimension_metadata() -> dict[str, dict]:
    """
    Fetches + caches the searchable-dimension metadata, keyed by dimension
    key. Raises whatever fetch_searchable_dimensions raises on failure —
    callers should let that surface as a 502, matching how
    get_documents_context handles a semantic-layer failure.
    """
    cached = _dimension_metadata_cache.get(_METADATA_CACHE_KEY)
    if cached is not None:
        return cached

    dimensions = await fetch_searchable_dimensions()
    by_key = {d["key"]: d for d in dimensions if d.get("key")}
    _dimension_metadata_cache[_METADATA_CACHE_KEY] = by_key
    return by_key


async def list_searchable_dimensions() -> list[dict]:
    """
    Returns [{key, label}, ...] for every dimension the semantic layer
    declares searchable. table_name/column_name stay server-side — never
    exposed to the frontend.
    """
    by_key = await _load_dimension_metadata()
    return [{"key": d["key"], "label": d.get("label", d["key"])} for d in by_key.values()]


async def search_dimension_values(dimension_key: str, search: str | None = None) -> list[str]:
    """
    Searches the configured table/column for one dimension, returning
    matching distinct values (capped at 30, case-insensitive substring
    match when `search` is given, otherwise the first 30 alphabetically).

    Raises KeyError if dimension_key is unknown (-> 404 at the endpoint), or
    ValueError if the semantic layer's table_name/column_name for it fails
    identifier validation (-> 502, a semantic-layer data problem).
    """
    by_key = await _load_dimension_metadata()
    dimension = by_key.get(dimension_key)
    if dimension is None:
        raise KeyError(f"Unknown dimension key: {dimension_key!r}")

    table_name = dimension.get("table_name", "")
    column_name = dimension.get("column_name", "")
    if not _IDENTIFIER_RE.match(table_name) or not _IDENTIFIER_RE.match(column_name):
        log.error(
            "search_dimension_values: rejecting malformed identifier for dimension %r — table=%r column=%r",
            dimension_key, table_name, column_name,
        )
        raise ValueError(f"Invalid table/column metadata for dimension: {dimension_key!r}")

    cache_key = (dimension_key, search or "")
    if cache_key in _dimension_values_cache:
        return _dimension_values_cache[cache_key]

    # table_name/column_name are validated identifiers, safe to interpolate
    # directly (identifiers can't be bound as parameters); the search term
    # itself is properly bound via :search.
    if search:
        query = text(
            f"SELECT DISTINCT TOP {_RESULT_LIMIT} [{column_name}] FROM {table_name} "
            f"WHERE [{column_name}] IS NOT NULL AND LOWER([{column_name}]) LIKE :search "
            f"ORDER BY [{column_name}]"
        )
        params = {"search": f"%{search.lower()}%"}
    else:
        query = text(
            f"SELECT DISTINCT TOP {_RESULT_LIMIT} [{column_name}] FROM {table_name} "
            f"WHERE [{column_name}] IS NOT NULL ORDER BY [{column_name}]"
        )
        params = {}

    engine = get_source_engine()
    with engine.connect() as conn:
        rows = conn.execute(query, params).fetchall()

    values = [row[0] for row in rows]
    _dimension_values_cache[cache_key] = values
    return values
