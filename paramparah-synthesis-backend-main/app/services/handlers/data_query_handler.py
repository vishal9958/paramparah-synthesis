# app/services/handlers/data_query_handler.py
"""
Handles a successful structured ("db") data query: one SQL query ran in
nl2sql_node (app/graph/nl2sql_node.py) and returned rows. This handler only
renders that already-complete result — no planning or execution decisions
happen here.

SSE order: response_source → response_format → opening summary → generating_chart → chart_data
→ chart_widget_marker → insights (only when the result has numeric values and the response plan wants some).

The SHAPE of the answer follows the response plan (app.services.response_format): no/brief/full insights,
0-2 follow-ups and which tab the card opens on. The visual is either the v2 snapshot (an LLM-written spec of what
the result means + facts and a table computed from it in code, app.services.visual) or, with VISUAL_MODE=legacy,
the generic chart widget's payload exactly as before.

Sets final_state["chart_data"] / ["chart_config"] directly as the chart
completes, which app.crud.crud_conversation.create_message persists onto the
singular Message columns (next to sql_query, which nl2sql_node already put in
the state).

Empty results and SQL failures never reach this handler: chat_service sends
them to handle_conversational, which explains them.
"""
import asyncio
import logging
from typing import AsyncGenerator

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers.string import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from app.core.config import settings
from app.graph.nodes import chart_generator, has_numeric_values
from app.services.prompt_builder import PromptBuilderService
from app.services.response_format import finalize_plan
from app.services.visual.generate import generate_spec
from app.services.visual.render import render_visual
from app.services.visual.spec import table_only_spec
from app.services.period import model as period_model
from app.services.period.calconfig import today_in
from app.services.period.provider import get_calendar
from app.utils.datetime_utils import calendar_now, get_current_financial_year
from app.utils.llm_retry import astream_text
from app.utils.sse import format_sse as _format_sse

log = logging.getLogger(__name__)

builder = PromptBuilderService()

# Shown instead of the opening summary when the data was fetched but the model
# could not write it (LLM unavailable, nothing streamed yet). Static on purpose —
# the model is exactly what's unavailable. The chart and insights stages still run.
SUMMARY_UNAVAILABLE_TEXT = (
    "I retrieved the data for your question, but couldn't generate a written "
    "summary right now."
)


def _period_view(final_state: dict, chart_config: dict | None) -> dict | None:
    """The client's view of the answer's period (names, dates, whether it can be edited); None for a question with none."""
    tp = final_state.get("time_period")
    if not tp:
        return None
    try:
        cfg = get_calendar()
        return period_model.public_view(tp, cfg, today_in(cfg), chart_config)
    except Exception as exc:  # a period is never worth failing an answer
        log.warning("time period: could not build the view (%s: %s)", type(exc).__name__, exc)
        return None


def _period_sentence(final_state: dict) -> str | None:
    """"This financial year to date (1 Apr - 18 Oct 2026)" for the opening summary, only when the SQL really applies it."""
    view = _period_view(final_state, None)
    if not view or view.get("status") != "bound":
        return None
    return "; ".join(f"{p['name']} ({p['range_text']})" for p in view["periods"])


async def _build_visual(final_state: dict, plan, question: str) -> dict:
    """
    The visual of this answer (app.services.visual): the LLM writes a spec of what the result means, the code checks
    it and computes the exact facts and the table from the rows already in hand. Stored as `chart_config` (the spec)
    and `chart_data` (the snapshot), so any later refresh needs no LLM call.
    """
    rows = final_state.get("result") or []
    sql = final_state.get("sql_query", "")
    spec, tokens = await generate_spec(question, sql, rows, hint=plan.format, state=final_state)
    snapshot = await render_visual(
        spec, sql, now=calendar_now(), current_period=get_current_financial_year(),
        rows=rows, pagination=final_state.get("pagination"),
        period=_period_view(final_state, spec.model_dump()),
    )
    return {"chart_data": snapshot, "chart_config": spec.model_dump(), **tokens}


async def _build_visual_with_timeout(final_state: dict, plan, question: str) -> dict | None:
    """_build_visual, degrading to the table alone (no LLM) on a timeout or an error: an answer always has its table."""
    try:
        return await asyncio.wait_for(_build_visual(final_state, plan, question), timeout=settings.VISUAL_SPEC_TIMEOUT_S)
    except asyncio.TimeoutError:
        log.warning("Visual spec timed out after %.0fs: showing the table only", settings.VISUAL_SPEC_TIMEOUT_S)
    except Exception as e:
        log.error("Visual build failed: %s: showing the table only", e)
    try:
        rows = final_state.get("result") or []
        if not rows:
            return None
        spec = table_only_spec(rows, (question or "Results").strip()[:60])
        snapshot = await render_visual(
            spec, final_state.get("sql_query", ""), now=calendar_now(), current_period=get_current_financial_year(),
            rows=rows, pagination=final_state.get("pagination"),
            period=_period_view(final_state, spec.model_dump()),
        )
        return {"chart_data": snapshot, "chart_config": spec.model_dump()}
    except Exception as e:
        log.error("Table-only fallback failed too: %s", e)
        return None


async def _generate_chart_with_timeout(final_state: dict, timeout: float = 40.0) -> dict:
    """
    Runs chart_generator with a timeout.
    Returns chart result dict or None on timeout/error.
    """
    try:
        return await asyncio.wait_for(
            chart_generator(final_state),
            timeout=timeout,
        )
    except asyncio.TimeoutError:
        log.warning("Chart generation timed out after %.0fs", timeout)
        return None
    except Exception as e:
        log.error("Error during chart generation: %s", e)
        return None


async def handle_data_query(
    final_state: dict,
    request_question: str,
    streaming_llm,
) -> AsyncGenerator[str, None]:
    """
    Streams the answer for a single successful structured query:
    opening summary → chart → insights. Yields SSE-formatted strings.

    The SHAPE of each part follows the response plan (app.services.response_format): no/brief/full insights, 0-2
    follow-ups, and which tab the card opens on. The opening is always the scope summary (what is shown, for which
    period and filters; no claim about the data). A "legacy" plan (classifier failed, or RESPONSE_FORMAT_MODE=fixed)
    is exactly the fixed shape this handler always had. Sets final_state["response_format"]/["chart_data"]/
    ["chart_config"] directly as each stage completes (so a turn that fails later still persists what was already
    produced), which app.crud.crud_conversation persists onto the Message columns.

    Failure handling, per stage (the data is already in hand, so a failure
    in one narrative stage must not discard the rest):
      - summary/insights LLM fails BEFORE any text streamed: the transient
        failure was already retried (app.utils.llm_retry.astream_text); the
        summary degrades to a static line, insights are skipped.
      - summary/insights LLM fails AFTER text streamed: re-raised — the
        caller keeps the partial text and fails the turn (a retry here
        would duplicate text for the user).
      - chart: already degrades to empty on its own.
    The chart task is always cancelled on exit, however it happens.
    """
    result_rows = final_state.get("result") or []
    numeric_result = has_numeric_values(result_rows)
    plan = finalize_plan(final_state.get("response_decision"), len(result_rows), numeric_result)
    # Recorded before anything streams, so a turn that fails part-way still persists the format it was producing
    # (Message.response_format).
    final_state["response_format"] = plan.format
    if isinstance(final_state.get("context"), dict):
        final_state["context"]["response_plan"] = plan.audit()

    if final_state.get("context"):
        yield _format_sse("response_source", {"v": final_state.get("response_source")})
    yield _format_sse("response_format", {"v": plan.to_event()})

    question = final_state.get("rewritten_question") or request_question

    # The visual is built concurrently with the opening summary streaming.
    use_visual_v2 = settings.VISUAL_MODE == "v2"
    if use_visual_v2:
        chart_task = asyncio.create_task(_build_visual_with_timeout(final_state, plan, question))
    else:
        chart_task = asyncio.create_task(_generate_chart_with_timeout(final_state))

    try:
        summary_prompt = builder.build_opening_summary_prompt(
            sql_query=final_state.get("sql_query", ""),
            context_vars=final_state,
            period_text=_period_sentence(final_state),
        )
        summary_chain = (
            ChatPromptTemplate.from_messages([
                SystemMessage(content=summary_prompt),
                ("human", "{question}"),
            ])
            | streaming_llm
            | StrOutputParser()
        )
        summary_streamed = False
        try:
            async for chunk in astream_text(summary_chain, {"question": question}):
                summary_streamed = True
                yield _format_sse("delta", {"v": chunk})
        except Exception as e:
            if summary_streamed:
                raise
            log.error("handle_data_query: summary stage failed before any text — degrading: %s", e)
            yield _format_sse("delta", {"v": SUMMARY_UNAVAILABLE_TEXT})

        yield _format_sse("generating_chart", {
            "step": "chart_generation",
            "message": "Visualizing data...",
        })

        try:
            chart_result = await chart_task
            if chart_result and chart_result.get("chart_data"):
                if plan.default_view and isinstance(chart_result["chart_data"], dict):
                    # Which tab the card opens on for this format; persisted with chart_data.
                    chart_result["chart_data"]["default_view"] = plan.default_view
                    if plan.view_explicit:
                        # The question asked for it: a user's preferred view does not override this.
                        chart_result["chart_data"]["default_view_explicit"] = True
                final_state["chart_data"] = chart_result["chart_data"]
                final_state["chart_config"] = chart_result.get("chart_config")
                if use_visual_v2:
                    # generate_spec returns the turn's running totals including its own call.
                    for key in ("input_tokens", "output_tokens", "total_tokens"):
                        if key in chart_result:
                            final_state[key] = chart_result[key]
                yield _format_sse("chart_data", {"v": final_state["chart_data"]})
            else:
                yield _format_sse("chart_data", {"v": {}})
        except Exception as e:
            log.error("handle_data_query: error awaiting chart task: %s", e)
            yield _format_sse("chart_data", {"v": {}})

        yield _format_sse("chart_widget_marker", {})

        # `listing` and `answer` have nothing to add: no insights and no follow-ups means no LLM call at all.
        if numeric_result and (plan.is_legacy or plan.insights != "none" or plan.followups > 0):
            insights_prompt = builder.build_insights_prompt(
                user_query=question,
                sql_results_csv=final_state.get("sql_results_csv", ""),
                summary_context="",
                context_vars=final_state,
                plan=plan,
            )
            insights_chain = (
                ChatPromptTemplate.from_messages([SystemMessage(content=insights_prompt)])
                | streaming_llm
                | StrOutputParser()
            )
            insights_streamed = False
            try:
                async for chunk in astream_text(insights_chain, {}):
                    insights_streamed = True
                    yield _format_sse("delta", {"v": chunk})
            except Exception as e:
                if insights_streamed:
                    raise
                log.error("handle_data_query: insights stage failed before any text — skipping: %s", e)
    finally:
        # Never leave the chart task running if the stream ends early.
        if not chart_task.done():
            chart_task.cancel()
