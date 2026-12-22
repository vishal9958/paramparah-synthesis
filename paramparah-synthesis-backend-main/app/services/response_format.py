# app/services/response_format.py
"""
Dynamic response formats: the question decides the SHAPE of a data answer
instead of every answer being "scope sentence -> table/chart -> Key Insights
-> 2 follow-ups".

Two stages (hybrid):

  1. classify_format — a small LLM call that reads only the question and picks
     one of six formats plus any presentation changes the user explicitly asked
     for ("just the number", "as a table"). It runs concurrently with the
     semantic-layer call (see app.graph.nodes.semantic_context_retriever), so
     it adds no latency. Kept as its own call, not a key in another prompt's
     output: the same lesson as the same-period classifier — adding keys to a
     wording-sensitive prompt degrades what that prompt already does.
  2. finalize_plan — deterministic, runs in the handler once the real result
     exists. It overrides the classifier where the data contradicts it (one
     row can't be a trend), applies the explicit overrides, and turns the
     format into concrete knobs: insights depth, follow-up count, default
     widget tab.

The opening of every answer is the scope summary (what was fetched, for which
period and filters, never a claim about the data): there is no per-format
opening style. The data speaks in the card and, where useful, the insights.

"legacy" is today's fixed answer. It is used when the classifier fails or
times out, and when RESPONSE_FORMAT_MODE=fixed — handlers treat it as "no
plan" so the prompts they build are exactly what they were before this module.
"""
import asyncio
import logging
from dataclasses import dataclass

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate

from app.core.config import settings
from app.graph.parsers import ResponseFormatDecision
from app.services.prompt_builder import PromptBuilderService
from app.utils.llm_factory import get_reasoning_llm
from app.utils.token_tracker import TokenCountingCallback

log = logging.getLogger(__name__)

builder = PromptBuilderService()
llm = get_reasoning_llm()

LEGACY = "legacy"


@dataclass(frozen=True)
class FormatSpec:
    # "none": no commentary. "brief": 1-2 plain sentences, no header.
    # "full": today's "Key Insights" bullets.
    insights: str
    followups: int
    # Which tab the widget should open on; None = leave it to the UI.
    default_view: str | None


FORMATS: dict[str, FormatSpec] = {
    "answer":     FormatSpec(insights="none",  followups=1, default_view=None),
    "ranking":    FormatSpec(insights="brief", followups=2, default_view="chart"),
    "trend":      FormatSpec(insights="full",  followups=2, default_view="chart"),
    "comparison": FormatSpec(insights="full",  followups=2, default_view=None),
    "breakdown":  FormatSpec(insights="full",  followups=2, default_view=None),
    "listing":    FormatSpec(insights="none",  followups=0, default_view="table"),
    LEGACY:       FormatSpec(insights="full",  followups=2, default_view=None),
}


@dataclass(frozen=True)
class ResponsePlan:
    format: str
    insights: str
    followups: int
    default_view: str | None
    # What the classifier said before the guards ran (None when it never ran or failed).
    classified: str | None = None
    overrides: tuple[str, ...] = ()
    # Why a guard changed the classifier's pick, if one did.
    guard: str | None = None
    # The question itself asked for a view ("as a table", "as a chart"), as opposed to the format's own default:
    # an explicit ask is kept when the UI applies the user's preferred view.
    view_explicit: bool = False

    @property
    def is_legacy(self) -> bool:
        return self.format == LEGACY

    def to_event(self) -> dict:
        """Payload of the early `response_format` SSE event."""
        return {
            "format": self.format,
            "insights": self.insights,
            "followups": self.followups,
            "default_view": self.default_view,
        }

    def audit(self) -> dict:
        """Stored in Message.context["response_plan"]: how the final format came about."""
        return {
            "classified": self.classified,
            "final": self.format,
            "overrides": list(self.overrides),
            "guard": self.guard,
        }


def legacy_plan(classified: str | None = None) -> ResponsePlan:
    spec = FORMATS[LEGACY]
    return ResponsePlan(
        format=LEGACY, insights=spec.insights,
        followups=spec.followups, default_view=spec.default_view, classified=classified,
    )


async def classify_format(
    question: str, token_callback: TokenCountingCallback | None = None,
) -> dict | None:
    """
    {"format": ..., "overrides": [...]} for the question, or None on any
    failure or timeout — callers treat None as "use the legacy format", never
    as an error. Never raises.
    """
    try:
        parser = PydanticOutputParser(pydantic_object=ResponseFormatDecision)
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=builder.build_format_classifier_prompt(parser.get_format_instructions())),
            ("human", "{question}"),
        ])
        chain = prompt | llm | parser
        config = {"callbacks": [token_callback]} if token_callback is not None else {}
        decision = await asyncio.wait_for(
            chain.ainvoke({"question": question}, config=config),
            timeout=settings.RESPONSE_FORMAT_TIMEOUT_S,
        )
        return decision.model_dump()
    except Exception as e:
        log.warning("response-format classifier failed (%s: %s) — using the legacy format", type(e).__name__, e)
        return None


def finalize_plan(
    decision: dict | None,
    n_rows: int,
    has_numeric: bool,
    mode: str | None = None,
) -> ResponsePlan:
    """
    Turns the classifier's decision into the concrete plan for this answer,
    given the real result (n_rows rows, has_numeric = any numeric value).

    mode defaults to settings.RESPONSE_FORMAT_MODE; anything but "dynamic",
    or no decision at all, gives the legacy plan.
    """
    mode = settings.RESPONSE_FORMAT_MODE if mode is None else mode
    if mode != "dynamic" or not decision:
        return legacy_plan(classified=(decision or {}).get("format"))

    classified = decision.get("format")
    overrides = tuple(decision.get("overrides") or ())
    fmt = classified if classified in FORMATS and classified != LEGACY else "breakdown"
    guard = None

    # Guards: the data contradicts the shape the question suggested.
    if n_rows == 1 and fmt != "answer":
        fmt, guard = "answer", "single_row"
    elif not has_numeric and fmt not in ("answer", "listing"):
        fmt, guard = "listing", "no_numeric_values"
    elif fmt == "trend" and n_rows < 3:
        fmt, guard = ("comparison" if n_rows == 2 else "answer"), "too_few_points"
    elif fmt in ("ranking", "comparison") and n_rows < 2:
        fmt, guard = "answer", "too_few_rows"

    spec = FORMATS[fmt]
    insights, followups, default_view = spec.insights, spec.followups, spec.default_view

    # Explicit asks win over the inferred format. Depth first, then "none" last
    # so a contradictory "detailed ... no insights" resolves to no insights.
    if "detailed" in overrides:
        insights = "full"
    if "brief" in overrides and insights == "full":
        insights = "brief"
    if "no_insights" in overrides:
        insights = "none"
    if "no_followups" in overrides:
        followups = 0
    if "view_table" in overrides:
        default_view = "table"
    if "view_chart" in overrides:
        default_view = "chart"

    return ResponsePlan(
        format=fmt, insights=insights, followups=followups,
        default_view=default_view, classified=classified, overrides=overrides, guard=guard,
        view_explicit="view_table" in overrides or "view_chart" in overrides,
    )
