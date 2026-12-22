# app/services/period/extract.py
"""
The one LLM call of the period feature: the question -> the period(s) it names, as the small structures of
app.services.period.grammar. The model never computes a date; code resolves them (resolve.py).

A separate call, not a key in another prompt's output: the same lesson as the response-format classifier and as
pvrinox's extractor (adding keys to a wording-sensitive prompt degrades what it already does). It runs beside the
semantic-layer call, so it adds no latency. Any failure or timeout returns None, which the caller treats as "no period":
the turn goes on exactly as it did before this feature, never as an error.
"""
import asyncio
import json
import logging
from datetime import date

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from app.core.config import settings
from app.services.prompt_builder import PromptBuilderService
from app.utils.llm_factory import get_reasoning_llm
from app.utils.token_tracker import TokenCountingCallback

from .calconfig import CalendarConfig
from .runtime import extraction_facts

log = logging.getLogger(__name__)

_builder = PromptBuilderService()
_llm = None


def _get_llm():
    global _llm
    if _llm is None:
        _llm = get_reasoning_llm()
    return _llm


def build_prompt(cfg: CalendarConfig, today: date) -> str:
    """The system prompt: the rules file with the calendar facts filled in (str.replace: it is full of braces)."""
    text = _builder._load("time_period/system_role.md")
    for key, value in extraction_facts(cfg, today).items():
        text = text.replace(f"<<{key}>>", value)
    return text


def parse_reply(text: str) -> dict | None:
    """The JSON object in the model's reply (it may wrap it in a code fence or add a sentence); None if there is none."""
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(text[start:end + 1])
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


async def extract_period(
    question: str, cfg: CalendarConfig, today: date, token_callback: TokenCountingCallback | None = None,
) -> dict | None:
    """{"periods": [...]} as the model returned it (unvalidated), or None on any failure or timeout. Never raises."""
    try:
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=build_prompt(cfg, today)),
            ("human", "{question}"),
        ])
        chain = prompt | _get_llm() | StrOutputParser()
        config = {"callbacks": [token_callback]} if token_callback is not None else {}
        reply = await asyncio.wait_for(chain.ainvoke({"question": question}, config=config), timeout=settings.TIME_PERIOD_TIMEOUT_S)
        parsed = parse_reply(reply)
        if parsed is None:
            log.warning("period extraction: the reply had no JSON object (%r)", reply[:200])
        return parsed
    except Exception as exc:
        log.warning("period extraction failed (%s: %s): the turn goes on without a period", type(exc).__name__, exc)
        return None
