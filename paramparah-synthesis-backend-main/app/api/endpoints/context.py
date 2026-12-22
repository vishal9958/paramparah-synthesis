# app/api/endpoints/context.py
import logging

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app import schemas, models
from app.api import deps
from app.crud import crud_conversation
from app.services import context_service
from app.services.semantic_layer_service import search_documents

log = logging.getLogger(__name__)

router = APIRouter()


def _strip_selected_tables(context: dict | None) -> dict | None:
    """
    Removes the `selected_tables` payload (full table schema/columns — the
    heaviest part of a structured context) before returning a message's
    context on demand. Handles both response shapes:
      - direct /context/structured response: {selected_tables, business_rules, ...}
      - /context/auto envelope: {..., structured_context: {selected_tables, ...}}
    Everything else (business_rules, matched_terms, matched_examples,
    tribal_knowledge, relationships, routing metadata) is left untouched.
    """
    if not isinstance(context, dict):
        return context

    cleaned = dict(context)
    cleaned.pop("selected_tables", None)

    structured_context = cleaned.get("structured_context")
    if isinstance(structured_context, dict):
        cleaned["structured_context"] = {
            k: v for k, v in structured_context.items() if k != "selected_tables"
        }

    return cleaned

@router.get("/dimensions", response_model=schemas.SearchableDimensionsResponse)
async def get_searchable_dimensions(
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Lists the dimensions the semantic layer has declared searchable (e.g.
    Campaign, Product), for the frontend to build its "@mention" picker
    dynamically instead of hardcoding one entry per dimension.
    """
    try:
        dimensions = await context_service.list_searchable_dimensions()
    except Exception as e:
        log.error("get_searchable_dimensions: semantic layer fetch failed — %s", e)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to retrieve searchable dimensions from the semantic layer.",
        )
    return {"dimensions": dimensions}

@router.get("/dimensions/{dimension_key}/values", response_model=schemas.DimensionValuesResponse)
async def get_dimension_values(
    dimension_key: str,
    search: str | None = Query(default=None, min_length=1),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Searches the given dimension's configured table/column for matching
    values (or returns a default list when `search` is omitted) — backs the
    "@mention" picker's autocomplete for whichever dimension the user
    selected.
    """
    try:
        values = await context_service.search_dimension_values(dimension_key, search=search)
    except KeyError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Unknown dimension: {dimension_key!r}",
        )
    except Exception as e:
        log.error("get_dimension_values: search failed for dimension=%r — %s", dimension_key, e)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to search dimension values.",
        )
    return {"dimension": dimension_key, "values": values}

@router.get("/documents", response_model=schemas.DocumentSearchResponse)
async def get_documents_context(
    query: str = Query(default="", description="Optional search term; empty returns all documents in the workspace."),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Lists/searches documents available in the semantic layer workspace, so the
    frontend can offer a document picker for unstructured/auto queries.
    """
    try:
        results = await search_documents(query=query)
    except Exception as e:
        log.error("get_documents_context: semantic layer document search failed — %s", e)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to retrieve documents from the semantic layer.",
        )
    return {"results": results}

@router.get("/messages/{message_id}", response_model=schemas.MessageContextResponse)
def get_message_context(
    message_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Fetches the semantic-layer context (+ SQL query, for structured answers)
    for a single message, on demand.

    This is intentionally split out from the /messages list endpoint — the
    raw context can be large (KPI/rules/examples/tables, or document chunks
    with full excerpt text), and including it on every message in a
    conversation would balloon that response. The frontend should call this
    only when the user opens the "sources"/"context" panel for a message.
    """
    message = crud_conversation.get_message(db=db, message_id=message_id, user_id=current_user.id)
    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found or access denied.",
        )

    context = message.context
    if message.response_source in ("db", "both"):
        context = _strip_selected_tables(context)

    return {
        "message_id": str(message.id),
        "response_source": message.response_source,
        "sql_query": message.sql_query,
        "context": context,
    }