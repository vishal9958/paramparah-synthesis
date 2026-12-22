# app/services/handlers/conversational_handler.py
"""
Handles all non-data, non-why response types:
  - conversational_qa
  - ambiguous_query
  - error states
  - empty data results
  - fallback

Extracted from chat_service.stream_response — behaviour is identical.
"""
import logging
from typing import AsyncGenerator

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers.string import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder

from app.services.prompt_builder import PromptBuilderService
from app.services.semantic_layer_service import fetch_ontology_terms
from app.services.why_semantic_layer import format_terms_for_conversational
from app.utils.llm_retry import astream_text
from app.utils.sse import format_sse as _format_sse

log = logging.getLogger(__name__)

builder = PromptBuilderService()


async def _fetch_terms_text() -> str | None:
    """
    Fetches ontology terms and formats them for the conversational prompt.
    Non-fatal.

    Uses format_terms_for_conversational (definition + formula + notes,
    same richness why_planner gets, minus table_mappings — internal schema
    that shouldn't surface in a user-facing chat answer) rather than the
    thinner why_reframe-tier formatter — this branch needs to answer
    "How is X calculated?" questions, which requires the formula.
    """
    try:
        terms = await fetch_ontology_terms()
        return format_terms_for_conversational(terms) if terms else None
    except Exception as e:
        log.warning("conversational_handler: could not fetch ontology terms — %s", e)
        return None


async def handle_conversational(
    final_state: dict,
    request_question: str,
    streaming_llm,
) -> AsyncGenerator[str, None]:
    """
    Single entry point for all conversational/error/ambiguous responses.

    Determines which prompt to build based on final_state content,
    streams the response via SSE delta events, and returns
    (full_response_text, output_tokens_used).

    Yields SSE-formatted strings.
    Returns nothing — caller reads yielded chunks.
    """
    intent = final_state.get("intent")
    chain_to_use = None

    # Fetch terms once — used by conversational_qa and fallback paths
    terms_text = await _fetch_terms_text() if intent == "conversational_qa" else None

    # ------------------------------------------------------------------ #
    # 0. Document search found nothing relevant — the semantic layer       #
    #    routed to the documents (response_source "doc") but returned no   #
    #    excerpts. Written by the model, not a canned line; the empty-     #
    #    result prompt below is about SQL filters and would misdescribe it. #
    # ------------------------------------------------------------------ #
    if (
        intent in ("data_query", "analytical_query")
        and final_state.get("response_source") == "doc"
        and not final_state.get("unstructured_chunks")
    ):
        qa_prompt = builder.build_empty_document_result_prompt(
            current_date_time=final_state.get("current_date_time", ""),
            document_name=final_state.get("document_name"),
        )
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        chain_to_use = prompt | streaming_llm | StrOutputParser()

    # ------------------------------------------------------------------ #
    # 1. Empty data result — data_query ran but returned nothing          #
    #    Only when the query actually ran: a FAILED query (nl2sql_node    #
    #    sets result=None AND error_message) is not "no data" — it falls  #
    #    through to the error branch (4) below. Without this exclusion    #
    #    the real error was never used and every failure was narrated as  #
    #    "no data found".                                                 #
    # ------------------------------------------------------------------ #
    elif (
        intent in ("data_query", "analytical_query")
        and not final_state.get("result")
        and not final_state.get("error_message")
    ):
        clean_sql_context = final_state.get("sql_query_context", "")

        qa_prompt = builder.build_empty_result_prompt(
            clean_sql_context,
            current_date_time=final_state.get("current_date_time", ""),
        )
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        chain_to_use = prompt | streaming_llm | StrOutputParser()

    # ------------------------------------------------------------------ #
    # 2. Conversational QA                                                #
    # ------------------------------------------------------------------ #
    elif intent == "conversational_qa":
        qa_prompt = builder.build_general_chat_prompt(final_state, terms_text=terms_text)
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        chain_to_use = prompt | streaming_llm | StrOutputParser()

    # ------------------------------------------------------------------ #
    # 3. Ambiguous query — explain why we can't answer                    #
    # ------------------------------------------------------------------ #
    elif intent == "ambiguous_query":
        qa_prompt = builder.build_clarification_prompt(
            ambiguity_reason=final_state.get("ambiguity_reason", "No reason provided."),
            context_vars=final_state,
        )
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        chain_to_use = prompt | streaming_llm | StrOutputParser()

    # ------------------------------------------------------------------ #
    # 4. SQL / graph error                                                #
    # ------------------------------------------------------------------ #
    elif final_state.get("error_message"):
        qa_prompt = builder.build_error_prompt(
            error_message=final_state.get("error_message", "No error message provided."),
            sql_query=final_state.get("sql_query", ""),
            context_vars=final_state,
        )
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        chain_to_use = prompt | streaming_llm | StrOutputParser()

    # ------------------------------------------------------------------ #
    # 5. Pre-formed final_response (e.g. RBAC denial, clarification ask) #
    # ------------------------------------------------------------------ #
    elif final_state.get("final_response"):
        yield _format_sse("delta", {"v": final_state.get("final_response")})
        return  # nothing more to do — no chain to stream

    # ------------------------------------------------------------------ #
    # 6. Fallback — should rarely be hit                                  #
    # ------------------------------------------------------------------ #
    else:
        log.warning("conversational_handler: no matching intent/state — using fallback prompt.")
        qa_prompt = builder.build_general_chat_prompt(final_state, terms_text=None)
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=qa_prompt),
            MessagesPlaceholder(variable_name="chat_history_for_narrative"),
            ("human", "{question}"),
        ])
        chain_to_use = prompt | streaming_llm | StrOutputParser()

    # ------------------------------------------------------------------ #
    # Stream the chain                                                     #
    # ------------------------------------------------------------------ #
    # Transient LLM failures are retried only before the first chunk; any
    # failure that still gets through propagates to the caller (no fake
    # "answer" is written here — the turn is failed with an `error` event).
    if chain_to_use:
        async for chunk in astream_text(chain_to_use, {
            "question": request_question,
            "chat_history_for_narrative": final_state.get("chat_history_for_narrative", []),
        }):
            yield _format_sse("delta", {"v": chunk})