# app/services/handlers/document_query_handler.py
"""
Handles successful unstructured (document-grounded) data query responses.

Counterpart to data_query_handler.py's SQL flow, but simpler: the semantic
layer already did retrieval (documents + citation-labelled chunks) inside
semantic_context_retriever, so there's no further graph node to run — this
handler just grounds a single streamed LLM answer in those chunks and emits
the raw context + a citations event so the frontend can render sources.
"""
import logging
from typing import AsyncGenerator

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers.string import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder

from app.services.prompt_builder import PromptBuilderService
from app.utils.llm_retry import astream_text
from app.utils.sse import format_sse as _format_sse

log = logging.getLogger(__name__)

builder = PromptBuilderService()


def _build_citations(chunks: list, documents: list) -> list[dict]:
    """
    Builds a compact citations payload keyed by citation_id, for the UI to
    render inline reference cards next to the streamed answer.
    """
    doc_lookup = {d.get("document_id"): d for d in documents}
    citations = []
    for chunk in chunks:
        doc = doc_lookup.get(chunk.get("document_id"), {})
        citations.append({
            "citation_id":  chunk.get("citation_id"),
            "document_id":  chunk.get("document_id"),
            "filename":     chunk.get("filename") or doc.get("filename"),
            "page":         chunk.get("page"),
            "score":        chunk.get("score"),
            "doc_type":     doc.get("doc_type"),
        })
    return citations


async def handle_document_query(
    final_state: dict,
    request_question: str,
    streaming_llm,
) -> AsyncGenerator[str, None]:
    """
    Streams the document-grounded answer in two phases:
      Phase 1 — response_source signal (emitted once)
      Phase 2 — Streamed answer, followed by a citations event

    Only called when retrieval returned excerpts (chat_service dispatches a
    document turn with no excerpts to handle_conversational, which has the
    model explain that nothing relevant was found).

    Yields SSE-formatted strings.
    """
    # ------------------------------------------------------------------ #
    # Phase 1 — Emit response_source right away so the frontend knows     #
    # this is a doc-sourced answer before the message is even persisted.  #
    # The full context (documents/chunks with excerpt text) is NOT        #
    # streamed inline — it can be large. Fetch it on demand via           #
    # GET /api/v1/context/messages/{message_id} once message_id arrives.  #
    # ------------------------------------------------------------------ #
    if final_state.get("context"):
        yield _format_sse("response_source", {"v": final_state.get("response_source")})

    unstructured_documents = final_state.get("unstructured_documents") or []
    unstructured_chunks = final_state.get("unstructured_chunks") or []

    # ------------------------------------------------------------------ #
    # Phase 2 — Stream the grounded answer                                #
    # ------------------------------------------------------------------ #
    qa_prompt = builder.build_document_qa_prompt(
        unstructured_documents=unstructured_documents,
        unstructured_chunks=unstructured_chunks,
        context_vars=final_state,
    )
    chain = (
        ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        | streaming_llm
        | StrOutputParser()
    )

    # Transient LLM failures are retried only before the first chunk; a failure
    # after text has streamed propagates (partial text kept, turn failed).
    async for chunk in astream_text(chain, {
        "question": request_question,
        "chat_history_for_narrative": final_state.get("chat_history_for_narrative", []),
    }):
        yield _format_sse("delta", {"v": chunk})

    citations = _build_citations(unstructured_chunks, unstructured_documents)
    yield _format_sse("citations", {"v": citations})
