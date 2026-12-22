# app/services/semantic_layer_service.py
"""
Thin async client for the Cogitx Semantic Layer API.

Three context-retrieval endpoints, all workspace-scoped:
  /api/mcp/context/structured    — SQL/DB context (tables, schema, KPIs, rules)
  /api/mcp/context/unstructured  — document context (chunks, citations, summaries)
  /api/mcp/context/auto          — auto-routes to structured or unstructured

Plus a document listing/search endpoint:
  /api/mcp/documents/search

Plus searchable-dimension metadata (used by app.services.context_service to
back the generic /dimensions endpoints, replacing the old hardcoded
campaign/product search):
  /api/workspaces/{workspace_id}/dimensions/searchable

Configuration is read from app.core.config.settings:
  WORKSPACE_ID
  SEMANTIC_LAYER_STRUCTURED_URL / UNSTRUCTURED_URL / AUTO_URL / DOCUMENTS_SEARCH_URL
"""

import logging
import os
import httpx
from typing import Any, Dict, Optional

from app.core.config import settings

log = logging.getLogger(__name__)

# Timeout: semantic layer build can take a few seconds (context_build_time_ms in response)
_TIMEOUT_SECONDS = 60


def _workspace_id() -> str:
    default_workspace_id = "11111111-1111-1111-1111-111111111111"
    return (
        str(settings.WORKSPACE_ID or "").strip()
        or os.getenv("DEFAULT_WORKSPACE_ID", default_workspace_id).strip()
        or default_workspace_id
    )


def _context_payload(question: str, document_name: Optional[str] = None) -> Dict[str, Any]:
    payload = {
        "workspace_id": _workspace_id(),
        "question": question,
        "mcp_token": settings.SEMANTIC_LAYER_API_KEY,
    }
    if document_name:
        payload["document_name"] = document_name
    return payload


async def fetch_structured_context(
    question: str, document_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    POST the question to /api/mcp/context/structured and return the parsed JSON response.

    Returns the full response envelope: {question, workspace_id, structured_context: {...}}
    where structured_context contains selected_tables, matched_terms,
    business_rules, matched_examples, tribal_knowledge, relationships,
    tables_count, ontology_terms_count, context_build_time_ms.
    """
    payload = _context_payload(question, document_name)

    log.info(
        "semantic_layer_service: structured context for question=%r workspace_id=%s",
        question, _workspace_id(),
    )

    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.post(settings.SEMANTIC_LAYER_STRUCTURED_URL, json=payload)
        response.raise_for_status()

    data = response.json()
    structured_context = data.get("structured_context", {}) or {}

    log.info(
        "semantic_layer_service: received %d tables, %d terms, %d rules, "
        "%d examples, %d tribal entries — build_time=%dms",
        len(structured_context.get("selected_tables", [])),
        len(structured_context.get("matched_terms", [])),
        len(structured_context.get("business_rules", [])),
        len(structured_context.get("matched_examples", [])),
        len(structured_context.get("tribal_knowledge", [])),
        structured_context.get("context_build_time_ms", 0),
    )

    return data


async def fetch_unstructured_context(
    question: str, document_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    POST the question to /api/mcp/context/unstructured and return the parsed JSON response.

    Returns the full response envelope: {question, workspace_id, unstructured_context: {...}}
    where unstructured_context contains documents, chunks, tables, semantic_context,
    retrieval_meta, has_context.
    """
    payload = _context_payload(question, document_name)

    log.info(
        "semantic_layer_service: unstructured context for question=%r workspace_id=%s document_name=%s",
        question, _workspace_id(), document_name,
    )

    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.post(settings.SEMANTIC_LAYER_UNSTRUCTURED_URL, json=payload)
        response.raise_for_status()

    data = response.json()
    unstructured_context = data.get("unstructured_context", {}) or {}

    log.info(
        "semantic_layer_service: received %d documents, %d chunks (has_context=%s)",
        len(unstructured_context.get("documents", [])),
        len(unstructured_context.get("chunks", [])),
        unstructured_context.get("has_context"),
    )

    return data


async def fetch_auto_context(
    question: str, document_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    POST the question to /api/mcp/context/auto and return the parsed JSON response.

    Returns: {question, workspace_id, source_used, routing_reasoning,
              routing_confidence, structured_context, unstructured_context}
    `source_used` is "structured" or "unstructured" and tells the caller
    which of the two context dicts is populated.
    """
    payload = _context_payload(question, document_name)

    log.info(
        "semantic_layer_service: auto context for question=%r workspace_id=%s",
        question, _workspace_id(),
    )

    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.post(settings.SEMANTIC_LAYER_AUTO_URL, json=payload)
        if response.status_code == 404 or response.status_code >= 500:
            log.warning(
                "semantic_layer_service: auto context endpoint returned %d for workspace_id=%s",
                response.status_code,
                payload["workspace_id"],
            )
            return {}
        response.raise_for_status()

    data = response.json()

    log.info(
        "semantic_layer_service: auto-routed to source_used=%s confidence=%s",
        data.get("source_used"), data.get("routing_confidence"),
    )

    return data


async def search_documents(query: str = "") -> list[dict]:
    """
    POST to /api/mcp/documents/search to list/search documents available in the workspace.

    Returns the `results` list. Each item:
      {document_id, filename, source_id, doc_type, page_count}
    """
    payload = {
        "workspace_id": _workspace_id(),
        "query": query,
        "mcp_token": settings.SEMANTIC_LAYER_API_KEY,
    }

    log.info("semantic_layer_service: searching documents query=%r workspace_id=%s", query, payload["workspace_id"])

    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.post(settings.SEMANTIC_LAYER_DOCUMENTS_SEARCH_URL, json=payload)
        response.raise_for_status()

    data = response.json()
    results = data.get("results", [])
    log.info("semantic_layer_service: found %d documents", len(results))
    return results


async def fetch_ontology_terms() -> list[dict]:
    """
    GET the ontology terms (KPIs, dimensions, metrics) for the current session.

    Returns the `terms` list from the API response. Each term:
      {term, category, definition, formula, condition, synonyms,
       table_mappings, notes, is_active, ...}

    Raises on HTTP / network error (caller should handle / fall back).
    """
    url = settings.SEMANTIC_LAYER_TERMS_URL
    log.info("semantic_layer_service: fetching ontology terms from %s", url)
    
    
    

    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
            response = await client.get(url,params={"mcp_token": settings.SEMANTIC_LAYER_API_KEY})
            response.raise_for_status()

    data = response.json()
    # API returns a bare JSON array; also accept a {"terms": [...]} envelope
    # in case that ever changes.
    terms = data if isinstance(data, list) else data.get("terms", [])
    log.info("semantic_layer_service: received %d ontology terms", len(terms))
    return terms


async def fetch_searchable_dimensions() -> list[dict]:
    """
    GET the searchable-dimension metadata for the current workspace.

    Returns the `dimensions` list from the API response. Each entry:
      {key, label, table_name, column_name}

    Raises on HTTP / network error (caller should handle / fall back).
    """
    url = settings.SEMANTIC_LAYER_SEARCHABLE_DIMENSIONS_URL
    log.info("semantic_layer_service: fetching searchable dimensions from %s", url)


    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.get(url, params={"mcp_token": settings.SEMANTIC_LAYER_API_KEY})
        response.raise_for_status()

    data = response.json()
    # Accept both a bare JSON array and a {"dimensions": [...]} envelope —
    # same defensive unwrap as fetch_ontology_terms/fetch_why_rules.
    dimensions = data if isinstance(data, list) else data.get("dimensions", [])
    log.info("semantic_layer_service: received %d searchable dimensions", len(dimensions))
    return dimensions


async def fetch_calendar() -> dict | None:
    """
    GET the workspace's calendar rules (fiscal-year start, timezone, week start, ...).

    Returns the effective calendar as a dict, or None when the workspace has not configured one (the response says
    `configured: false`) or the deployment does not have the endpoint yet (404). Raises on any other HTTP / network
    error: the caller (app.services.period.provider) keeps the last good value and falls back to settings.
    """
    url = settings.SEMANTIC_LAYER_CALENDAR_URL
    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.get(url, params={"mcp_token": settings.SEMANTIC_LAYER_API_KEY})
    if response.status_code == 404:
        log.info("semantic_layer_service: no calendar endpoint at %s (404): using the fallback calendar", url)
        return None
    response.raise_for_status()

    data = response.json()
    if not isinstance(data, dict) or not data.get("configured", True):
        return None
    calendar = data.get("calendar", data)
    return calendar if isinstance(calendar, dict) else None


async def fetch_why_rules() -> list[dict]:
    """
    GET the why-investigation rules for the current session.

    Returns the `rules` list from the API response. Each rule:
      {id, session_id, rule_name, rule_description, added_by, ...}

    Raises on HTTP / network error (caller should handle / fall back).
    """
    url = settings.SEMANTIC_LAYER_WHY_RULES_URL
    log.info("semantic_layer_service: fetching why-rules from %s", url)
    

    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.get(url, params={"mcp_token": settings.SEMANTIC_LAYER_API_KEY})
        response.raise_for_status()

    data = response.json()
    # API returns a bare JSON array; also accept a {"rules": [...]} envelope
    # in case that ever changes.
    rules = data if isinstance(data, list) else data.get("rules", [])
    log.info("semantic_layer_service: received %d why-rules", len(rules))
    return rules
