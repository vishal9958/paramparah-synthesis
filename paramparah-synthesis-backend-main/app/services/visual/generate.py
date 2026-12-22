# app/services/visual/generate.py
"""
The LLM part: have the model describe what a query result MEANS (a VisualSpec) from the SQL, the question and a
profile computed from the real rows. The model never touches a number; it only states structure (roles, kinds,
aggregation, polarity, period groups, layout), and the code checks that statement against the rows
(validate_spec). An inconsistent spec is sent back ONCE with the exact problems; if it is still inconsistent, or
the model is unavailable, the answer falls back to a deterministic `table_only` spec, so it always has its table.
"""
import json
import logging
from typing import Any

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate

from app.core.config import settings
from app.services.prompt_builder import PromptBuilderService
from app.utils.token_tracker import TokenCountingCallback, accumulate_tokens, log_token_usage

from .profile import profile_text
from .spec import VisualSpec, drop_labels_without_numbers, table_only_spec, validate_spec

log = logging.getLogger(__name__)

builder = PromptBuilderService()

# The response format chosen from the question (the classifier), as a suggestion for the layout.
_HINTS = {
    "answer": "metrics (one row of KPIs)",
    "ranking": "ranking",
    "trend": "trend",
    "comparison": "comparison",
    "breakdown": "breakdown",
    "listing": "table_only (a list of records)",
}

_default_llm = None


def _llm():
    global _default_llm
    if _default_llm is None:
        from app.utils.llm_factory import get_reasoning_llm
        _default_llm = get_reasoning_llm()
    return _default_llm


def _sample_text(rows: list[dict], n: int = 5) -> str:
    return json.dumps(rows[:n], default=str, ensure_ascii=False)


def _repair_block(previous: str, errors: list[str]) -> str:
    problems = "\n".join(f"- {e}" for e in errors)
    return (
        "**Your previous answer was rejected by the checker. Fix EVERY problem and return the complete JSON again.**\n"
        f"Problems:\n{problems}\n\nPrevious answer:\n{previous}\n\n"
    )


async def _ask(llm, prompt_text: str, state: dict) -> tuple[str, dict]:
    """One LLM call. Returns (completion text, accumulated token counts)."""
    prompt = ChatPromptTemplate.from_messages([SystemMessage(content=prompt_text)])
    callback = TokenCountingCallback()
    response = await (prompt | llm).ainvoke({}, config={"callbacks": [callback]})
    text = getattr(response, "content", None) or str(response)
    tokens = callback.get_tokens()
    log_token_usage("visual_spec", tokens)
    return text, accumulate_tokens(state, tokens)


async def generate_spec(
    question: str, sql: str, rows: list[dict] | None, *, hint: str | None = None, llm: Any = None, state: dict | None = None,
) -> tuple[VisualSpec, dict]:
    """
    (spec, token update). Never raises and always returns a VisualSpec that is valid for `rows`
    (`table_only` at worst), so the caller can render it unconditionally.
    """
    title = (question or "Results").strip()[:60] or "Results"
    if not rows or not isinstance(rows[0], dict):
        return table_only_spec(rows or [], title), {}

    llm = llm or _llm()
    parser = PydanticOutputParser(pydantic_object=VisualSpec)
    profile = profile_text(rows)
    sample = _sample_text(rows)
    token_update: dict = {}
    repair = ""
    last = ""

    for attempt in range(1, max(1, settings.VISUAL_SPEC_ATTEMPTS) + 1):
        prompt = builder.build_visual_spec_prompt(
            format_instructions=parser.get_format_instructions(), question=question, sql_query=sql,
            profile=profile, data_sample=sample, hint=_HINTS.get(hint or "", hint or "none"), repair=repair,
        )
        raw = ""
        try:
            raw, token_update = await _ask(llm, prompt, {**(state or {}), **token_update})
            spec = parser.parse(raw)
        except Exception as e:
            log.warning("visual spec attempt %d: unusable answer (%s: %s)", attempt, type(e).__name__, str(e)[:200])
            repair = _repair_block(raw or last, [f"The answer was not a valid spec JSON object ({type(e).__name__})."])
            last = raw or last
            continue
        errors = validate_spec(spec, rows)
        if not errors:
            spec.title = (spec.title or title).strip()[:120] or title
            dropped = drop_labels_without_numbers(spec)
            if dropped:
                log.warning("visual spec: labels that hid the numbers of their column were dropped: %s", ", ".join(dropped))
            return spec, token_update
        log.warning("visual spec attempt %d rejected: %s", attempt, "; ".join(errors)[:400])
        last = spec.model_dump_json()
        repair = _repair_block(last, errors)

    log.warning("visual spec: no valid spec, falling back to the table only")
    return table_only_spec(rows, title), token_update
