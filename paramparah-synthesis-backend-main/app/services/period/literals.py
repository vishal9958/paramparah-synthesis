# app/services/period/literals.py
"""
The safety net for an LLM that wrote the period's dates as literals instead of tokens.

The SQL prompt hands the LLM the exact dates, so it normally copies them. When it wrote them as '2026-10-01',
'20261001' or 20261001 instead of {{p1.start}}, this module finds those literals and turns them back into tokens,
so the answer is still editable. It is deliberately conservative:

  * literals are found with the T-SQL TOKENIZER (positions only), so comments and identifiers are never touched and the
    original text is spliced, not re-printed;
  * only a literal whose date is EXACTLY a boundary of a period is converted, and when two boundaries share a date
    (this month's `next` is next month's `start`) the comparison operator in front of it decides;
  * the result is accepted only if rendering it gives back the original SQL byte for byte.

sqlglot is imported lazily: if it is missing or cannot read the SQL, nothing is converted and the answer is simply not
editable ("unbound"); it never breaks a turn.
"""
import logging
import re
from dataclasses import dataclass
from datetime import date
from typing import Mapping

from .template import Bounds, DATE_FIELDS, TemplateError, render

log = logging.getLogger(__name__)

_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_COMPACT = re.compile(r"^(\d{4})(\d{2})(\d{2})$")


@dataclass(frozen=True)
class Conversion:
    template: str
    count: int


def _as_date(year: str, month: str, day: str) -> date | None:
    try:
        return date(int(year), int(month), int(day))
    except ValueError:
        return None


def _literal_date(token_type: str, text: str) -> tuple[date, str | None] | None:
    """The date a literal stands for and the token format that reproduces it, or None if it is not a plain date."""
    if token_type == "STRING":
        iso = _ISO.match(text)
        if iso and (value := _as_date(*iso.groups())):
            return value, "iso"
        compact = _COMPACT.match(text)
        if compact and (value := _as_date(*compact.groups())):
            return value, None
    elif token_type == "NUMBER":
        compact = _COMPACT.match(text)
        if compact and (value := _as_date(*compact.groups())):
            return value, "int"
    return None


def _field_for(role: str | None, fields: list[str]) -> str | None:
    if role in fields:
        return role
    return None


def convert(sql: str, bounds: Mapping[str, Bounds]) -> Conversion | None:
    """The SQL with the boundary literals replaced by tokens, or None when nothing could be converted safely."""
    try:
        from sqlglot.dialects.tsql import TSQL
        tokens = TSQL.Tokenizer().tokenize(sql)
    except Exception as exc:  # missing dependency, or SQL the tokenizer cannot read
        log.info("period literals: not converted (%s: %s)", type(exc).__name__, exc)
        return None

    # date -> every (period, field) that has that date as a boundary
    by_date: dict[date, list[tuple[str, str]]] = {}
    for pid, period in bounds.items():
        values = {"start": period.start, "next": period.next, "end": period.end}
        for field in DATE_FIELDS:
            if values[field] is not None:
                by_date.setdefault(values[field], []).append((pid, field))

    edits: list[tuple[int, int, str]] = []
    last_op: str | None = None       # the comparison in front of the literal: ">=", "<", ...
    between: str | None = None       # BETWEEN <first> AND <second>
    for tok in tokens:
        kind = tok.token_type.name
        if kind in ("GTE", "GT"):
            last_op = "start"
        elif kind == "LT":
            last_op = "next"
        elif kind == "LTE":
            last_op = "end"
        elif kind == "EQ":
            last_op = "any"
        elif kind == "BETWEEN":
            between, last_op = "first", None
        elif kind == "AND":
            if between == "second_wait":
                between = "second"
            else:
                last_op = None
                between = None
        elif kind in ("OR", "SELECT", "FROM", "WHERE", "ON", "HAVING", "GROUP_BY") and between is None:
            last_op = None

        if kind not in ("STRING", "NUMBER"):
            continue
        literal = _literal_date(kind, tok.text)
        role = last_op
        if between == "first":
            role, between = "start", "second_wait"
        elif between == "second":
            role, between = "end", None
        if literal is None:
            continue
        value, fmt = literal
        candidates = by_date.get(value)
        if not candidates:
            continue
        if len(candidates) == 1:
            pid, field = candidates[0]
            # The operator must not contradict the boundary ("< <a period's start>" is some other bound of the query).
            if role not in (None, "any", field):
                continue
        else:
            fields = [field for _, field in candidates]
            wanted = _field_for(role, fields)
            if wanted is None and role == "any":
                wanted = "start" if "start" in fields else None
            if wanted is None:
                continue
            matches = [(pid, field) for pid, field in candidates if field == wanted]
            if len(matches) != 1:
                continue
            pid, field = matches[0]
        token_text = "{{" + f"{pid}.{field}" + (f"|{fmt}" if fmt else "") + "}}"
        edits.append((tok.start, tok.end + 1, token_text))

    if not edits:
        return None
    template = sql
    for start, end, text in sorted(edits, reverse=True):
        template = template[:start] + text + template[end:]
    try:
        if render(template, bounds) != sql:
            log.info("period literals: round trip failed, nothing converted")
            return None
    except TemplateError:
        return None
    return Conversion(template, len(edits))
