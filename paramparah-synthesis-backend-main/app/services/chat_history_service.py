# app/services/chat_history_service.py
"""
Owns ALL cross-turn conversation history construction. This is the single
place to look to answer "what history does node X get and why" — every
consumer's need is a named, documented method on ConversationHistoryViews,
not a generic variant reused ambiguously across unrelated nodes.

Three genuinely distinct needs were found by tracing every consumer in
app/graph/ and app/services/ against what it's actually trying to do:

  - for_sql_generation — full fidelity (SQL + rows + chart type). The only
    consumer that legitimately needs raw data.
  - for_planning — scope + table continuity, no row data. The why-planner
    deciding how to investigate doesn't require seeing data values.
  - for_narrative — the natural-language answer + a short data anchor, no
    SQL syntax. For resolving references ("what about the East region")
    and source-aware follow-up scoping — SQL text is noise for these,
    but *some* data anchor is required (message.content alone only carries
    whatever 2-3 figures an insights LLM chose to narrate).

A message's underlying SQL/chart data lives in its normal columns
(sql_query / chart_data / chart_config / selected_tables / response_source):
one data query per message, plus the document answer for a "doc" message.
"""
import re
import logging

from langchain_core.messages import AIMessage, HumanMessage, BaseMessage
from sqlalchemy.orm import Session

from app import crud
from app.utils.chart_payload import table_rows, visual_description
from app.utils.csv_formatter import format_csv_style

log = logging.getLogger(__name__)

# Strips the chart-widget marker (plain, or step-tagged like :::CHART_WIDGET:s1:::
# on a row the backfill script has not reached yet) so a view that doesn't care
# about where the chart sat just sees natural text.
_MARKER_RE = re.compile(r"\n\n:::(CHART_WIDGET|SECTION)(:[^:]*)?:::\n\n")


def _strip_markers(content: str) -> str:
    return _MARKER_RE.sub("\n\n", content or "")


def _message_source(msg) -> dict | None:
    """
    The one source behind an AI message, read from its normal columns, or None
    when the message carries no data (a plain conversational answer).

    {source, sql_query, chart_data, chart_config, table_names}; `source` is
    "structured" when the message ran a SQL query, otherwise "unstructured"
    (a document answer).
    """
    sql_query = getattr(msg, "sql_query", None)
    if not sql_query and getattr(msg, "response_source", None) not in ("doc", "both"):
        return None
    return {
        "source": "structured" if sql_query else "unstructured",
        "sql_query": sql_query,
        "chart_data": getattr(msg, "chart_data", None),
        "chart_config": getattr(msg, "chart_config", None),
        "table_names": getattr(msg, "selected_tables", None) or [],
        "time_period": getattr(msg, "time_period", None),
    }


def _period_line(chart_data) -> str | None:
    """"**Period applied:** This financial year to date (1 Apr - 18 Oct 2026)" from the answer's stored period view, so
    a follow-up ("by region") keeps the period the answer SHOWS, including one the user edited."""
    view = (chart_data or {}).get("time_period") if isinstance(chart_data, dict) else None
    if not isinstance(view, dict) or view.get("status") != "bound" or not view.get("periods"):
        return None
    parts = "; ".join(f"{p.get('name')} ({p.get('range_text')})" for p in view["periods"])
    return f"**Period applied:** {parts}" + (" (changed by the user)" if view.get("edited") else "")


def _sql_for_history(source: dict) -> str:
    """The SQL the next question's prompt sees: the TEMPLATE (with its period tokens) when the answer has one, so the
    LLM copies the structure and not the old dates; otherwise the SQL as it ran."""
    period = source.get("time_period")
    if isinstance(period, dict) and period.get("status") == "bound" and period.get("sql_template"):
        return period["sql_template"]
    return source["sql_query"]


class ChatHistoryService:
    """Single entry point: fetches the raw recent messages once per turn."""

    def __init__(self, db: Session):
        self.db = db

    def load(self, conversation_id: str, limit: int = 3) -> "ConversationHistoryViews":
        messages = crud.crud_conversation.get_conversation_messages(
            db=self.db, conversation_id=conversation_id, limit=limit
        )
        return ConversationHistoryViews(messages, max_messages=limit * 2)


class ConversationHistoryViews:
    """
    Built once per turn from the raw DB rows. Every method is a named,
    purpose-built view — see the module docstring for which node(s)
    consume each one and why. Human turns are identical across all views
    (their own stripped text); only AI-turn content density differs.
    """

    def __init__(self, messages: list, max_messages: int | None = None):
        # A human row not immediately followed by an AI row is the orphan of
        # a turn that failed or is still generating (its AI row is excluded
        # upstream - see crud_conversation.get_conversation_messages). Drop
        # it, so a Retry of the same question doesn't show up twice.
        kept = [
            msg for i, msg in enumerate(messages)
            if not self._is_human(msg)
            or (i + 1 < len(messages) and self._is_ai(messages[i + 1]))
        ]
        # get_conversation_messages over-fetches to survive the filtering
        # above; trim back to the intended window.
        self._messages = kept[-max_messages:] if max_messages else kept

    @staticmethod
    def _is_human(msg) -> bool:
        return msg.role.lower().strip() in ("human", "user")

    @staticmethod
    def _is_ai(msg) -> bool:
        return msg.role.lower().strip() in ("ai", "assistant")

    def _human_message(self, msg) -> HumanMessage:
        return HumanMessage(content=_strip_markers(msg.content or ""))

    def for_sql_generation(self) -> list[BaseMessage]:
        """
        Consumed by: nl2sql_node -> nl2sql_service.run_nl2sql (SQL
        generation prompt).

        Full fidelity — executed SQL + up to 20 result rows + chart type.
        This is the only consumer that legitimately needs raw data: a
        follow-up query should match prior computation and column style,
        which requires seeing the actual prior SQL.
        """
        out: list[BaseMessage] = []
        for msg in self._messages:
            if self._is_human(msg):
                out.append(self._human_message(msg))
                continue
            if not self._is_ai(msg):
                continue

            source = _message_source(msg)
            blocks = []
            if source and source["source"] == "structured":
                block = (
                    "**[Source: Database]**\n"
                    f"**Executed SQL Query:**\n```sql\n{_sql_for_history(source)}\n```"
                )
                chart_data = source.get("chart_data") or {}
                period_line = _period_line(chart_data)
                if period_line:
                    block += f"\n{period_line}"
                table_data = table_rows(chart_data)
                if table_data:
                    csv_preview = format_csv_style(table_data[:20])
                    block += f"\n\n**Result Preview (First 20 rows):**\n{csv_preview}"
                shown = visual_description(chart_data)
                if shown:
                    block += f"\n\n**Chart shown:** {shown}"
                blocks.append(block)

            content = _strip_markers(msg.content or "")
            out.append(AIMessage(content="\n\n".join(blocks) if blocks else content))
        return out

    def for_planning(self) -> list[BaseMessage]:
        """
        Consumed by: why_planner.

        Scope + table continuity — source and which tables were used per
        prior turn. No row data: deciding how to investigate doesn't require
        seeing data values, only prior structure.
        """
        out: list[BaseMessage] = []
        for msg in self._messages:
            if self._is_human(msg):
                out.append(self._human_message(msg))
                continue
            if not self._is_ai(msg):
                continue

            source = _message_source(msg)
            blocks = []
            if source:
                if source["source"] == "structured":
                    block = "**[Source: Database]**"
                    tables = source.get("table_names") or []
                    if tables:
                        block += f"\n**Tables used:** {', '.join(tables)}"
                else:
                    block = "**[Source: Document]**"
                blocks.append(block)

            content = _strip_markers(msg.content or "")
            out.append(AIMessage(content="\n\n".join(blocks) if blocks else content))
        return out

    def for_narrative(self) -> list[BaseMessage]:
        """
        Consumed by: query_rewriter_intent, why_reframe,
        handle_conversational, document_query_handler.

        The natural-language text actually shown to the user, tagged by
        source, plus a short (5-row) data preview for structured turns — for
        pronoun/reference resolution and source-aware follow-up scoping.
        message.content alone only carries whatever 2-3 figures an insights
        LLM chose to narrate, which isn't enough to resolve a reference like
        "what about the East region" if that figure wasn't one of them; the
        5-row preview covers that without the full 20-row block
        for_sql_generation carries. No SQL syntax — genuinely irrelevant to
        writing or resolving an English question.
        """
        out: list[BaseMessage] = []
        for msg in self._messages:
            if self._is_human(msg):
                out.append(self._human_message(msg))
                continue
            if not self._is_ai(msg):
                continue

            text = _strip_markers(msg.content or "")
            chunk = text.strip()
            source = _message_source(msg)

            blocks = []
            if source and chunk:
                if source["source"] == "structured":
                    table_data = table_rows(source.get("chart_data"))
                    preview = ""
                    if table_data:
                        csv_preview = format_csv_style(table_data[:5])
                        preview = f"\n\n**Data Preview (First 5 rows):**\n{csv_preview}"
                    period_line = _period_line(source.get("chart_data"))
                    scope = f"\n{period_line}" if period_line else ""
                    blocks.append(f"**[Source: Database]**\n{chunk}{scope}{preview}")
                else:
                    blocks.append(f"**[Source: Document]**\n{chunk}")

            out.append(AIMessage(content="\n\n".join(blocks) if blocks else text))
        return out
