# app/services/period/template.py
"""
The tokens that stand for a period's dates in SQL, and turning them back into literals.

The SQL-writing LLM is told to write the period filter with tokens:

    WHERE sale_date >= {{p1.start}} AND sale_date < {{p1.next}}

and the code renders the same text with the resolved dates before the query runs. The text with tokens is the TEMPLATE;
it is what makes a period changeable (and a rolling one move) without asking the LLM again.

  {{pN.start}}   the first day                      {{pN.end}}    the last day (inclusive)
  {{pN.next}}    the day after the last: the exclusive upper bound, safe for date and datetime columns alike
  {{pN.label}}   the period's short label, as a quoted string literal

A date renders as a complete SQL literal, in one of three closed formats:
  (default)  '20261001'    language-neutral for date, datetime and datetime2
  |iso       '2026-10-01'
  |int       20261001      for integer date keys
"""
import re
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Mapping

DATE_FIELDS = ("start", "next", "end")
FIELDS = (*DATE_FIELDS, "label")
FORMATS = ("iso", "int")

_TOKEN = re.compile(
    r"""(?P<q1>['"]?)\{\{\s*(?P<id>p[1-9][0-9]?)\.(?P<field>start|next|end|label)(?:\|(?P<fmt>iso|int))?\s*\}\}(?P<q2>['"]?)"""
)
# Functions that read the database clock: a period filter written with one cannot be edited or rolled.
_CLOCK = re.compile(r"\b(GETDATE|GETUTCDATE|SYSDATETIME|SYSUTCDATETIME|CURRENT_TIMESTAMP)\b", re.IGNORECASE)


class TemplateError(ValueError):
    """A token that cannot be rendered: unknown period, or a bound the period does not have (open ended)."""


@dataclass(frozen=True)
class Bounds:
    start: date | None
    end: date | None
    label: str = ""

    @property
    def next(self) -> date | None:
        return self.end + timedelta(days=1) if self.end else None


@dataclass(frozen=True)
class Token:
    id: str
    field: str
    fmt: str | None


@dataclass(frozen=True)
class Verification:
    ok: bool
    problems: list[str]
    warnings: list[str]


def _literal(value: date, fmt: str | None) -> str:
    if fmt == "iso":
        return f"'{value.isoformat()}'"
    if fmt == "int":
        return value.strftime("%Y%m%d")
    return f"'{value.strftime('%Y%m%d')}'"


def render_token(token: Token, bounds: Mapping[str, Bounds]) -> str:
    period = bounds.get(token.id)
    if period is None:
        raise TemplateError(f"{token.id} is not a period of this question")
    if token.field == "label":
        return "'" + period.label.replace("'", "''") + "'"
    value = {"start": period.start, "end": period.end, "next": period.next}[token.field]
    if value is None:
        raise TemplateError(f"{token.id}.{token.field} does not exist: the period is open ended")
    return _literal(value, token.fmt)


def has_tokens(sql: str) -> bool:
    return _TOKEN.search(sql) is not None


def find_tokens(sql: str) -> list[Token]:
    return [Token(m["id"], m["field"], m["fmt"]) for m in _TOKEN.finditer(sql)]


def render(template: str, bounds: Mapping[str, Bounds]) -> str:
    """The template with every token replaced by the period's date as a SQL literal. Raises TemplateError."""
    def replace(match: re.Match) -> str:
        rendered = render_token(Token(match["id"], match["field"], match["fmt"]), bounds)
        q1, q2 = match["q1"], match["q2"]
        # '{{p1.start}}' (the LLM quoted it): the token already renders its own quotes, so the pair is dropped.
        if q1 and q1 == q2:
            return rendered
        return q1 + rendered + q2

    return _TOKEN.sub(replace, template)


def verify(template: str, bounds: Mapping[str, Bounds]) -> Verification:
    """
    Does the SQL really carry every period? Each period needs its lower bound (and its upper bound when it has
    one and is longer than a day); an open end needs no token. Any token for an unknown period, or for a bound the
    period does not have, is a problem (it would fail at render time).
    """
    problems: list[str] = []
    tokens = find_tokens(template)
    seen: dict[str, set[str]] = {}
    for token in tokens:
        period = bounds.get(token.id)
        if period is None:
            problems.append(f"{token.id} is not a period of this question")
            continue
        seen.setdefault(token.id, set()).add(token.field)
        if token.field in DATE_FIELDS:
            value = {"start": period.start, "end": period.end, "next": period.next}[token.field]
            if value is None:
                problems.append(f"{token.id}.{token.field} does not exist: the period is open ended")

    for pid, period in bounds.items():
        fields = seen.get(pid, set())
        single_day = period.start is not None and period.start == period.end
        if period.start is not None and "start" not in fields and not (single_day and fields & set(DATE_FIELDS)):
            problems.append(f"{pid}: the SQL never uses {{{{{pid}.start}}}}")
        if period.end is not None and not single_day and not (fields & {"next", "end"}):
            problems.append(f"{pid}: the SQL never uses {{{{{pid}.next}}}} (or .end)")
        if period.start is None and period.end is None:
            problems.append(f"{pid}: the period has no dates")

    warnings = []
    if _CLOCK.search(template):
        warnings.append("the SQL reads the database clock (GETDATE and the like)")
    return Verification(not problems, problems, warnings)
