# app/services/period/grammar.py
"""
What a time period can be. The extraction LLM fills in one of these small structures from the user's words and never
computes a date: app.services.period.resolve turns the structure into dates with the organisation's calendar.

  relative   a unit counted from today:           this month, last quarter, yesterday, this year to date
  trailing   the last N completed units:          last 7 days, last 3 months, last 5 years
  range      explicit dates (or today / open):    1 Jan to 15 Mar 2026, since 1 April, until today
  month / quarter / year   a named unit:          August 2025, Q2 FY-26, FY-26, 2025
  span       from one named unit to another:      Jan to Mar, Q1 to Q3 of FY-26
  shift      another period moved by N units:     the same period last year

A spec with a year left out means "the latest one that has started" (Q2 -> the latest Q2; August -> the latest August).
Grain words ("daily", "month wise") are never periods.
"""
import re
from datetime import date
from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, field_validator, model_validator

from .calconfig import Basis, Unit

MIN_YEAR, MAX_YEAR = 2000, 2100
MAX_PERIODS = 4
# The most units a trailing window may reach back, per unit.
MAX_TRAILING = {"day": 3660, "week": 520, "month": 120, "quarter": 40, "year": 30}


class _Spec(BaseModel):
    # An LLM may add keys; they are dropped, not trusted.
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class Relative(_Spec):
    type: Literal["relative"]
    unit: Unit
    basis: Basis | None = None
    # 0 = the current unit, -1 = the previous one, 1 = the next one.
    offset: int = Field(0, ge=-60, le=12)
    # Only up to the same point of the unit that today is at (this year to date, last year to date).
    to_date: bool = False

    @model_validator(mode="after")
    def _to_date_makes_sense(self):
        if self.to_date and (self.unit == "day" or self.offset > 0):
            raise ValueError("to_date applies to a week, month, quarter or year that has started")
        return self


class Trailing(_Spec):
    type: Literal["trailing"]
    n: int = Field(ge=1)
    unit: Unit
    basis: Basis | None = None
    # The unit that is still running counts (and ends today).
    include_current: bool = False

    @model_validator(mode="after")
    def _n_within_cap(self):
        if self.n > MAX_TRAILING[self.unit]:
            raise ValueError(f"at most {MAX_TRAILING[self.unit]} {self.unit}s")
        return self


def _bound(value: str | None) -> str | None:
    if value is None:
        return None
    if value == "today":
        return value
    try:
        parsed = date.fromisoformat(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{value!r} is not an ISO date (YYYY-MM-DD) or 'today'") from exc
    if not MIN_YEAR <= parsed.year <= MAX_YEAR:
        raise ValueError(f"year {parsed.year} is out of range")
    return parsed.isoformat()


class Range(_Spec):
    type: Literal["range"]
    # ISO date, "today", or null for an open end ("since 1 April" has no end).
    start: str | None = None
    end: str | None = None

    @field_validator("start", "end")
    @classmethod
    def _valid_bound(cls, value):
        return _bound(value)

    @model_validator(mode="after")
    def _ordered(self):
        if self.start is None and self.end is None:
            raise ValueError("a range needs a start or an end")
        if self.start not in (None, "today") and self.end not in (None, "today") and self.start > self.end:
            raise ValueError("the range ends before it starts")
        return self


class Month(_Spec):
    type: Literal["month"]
    year: int | None = Field(None, ge=MIN_YEAR, le=MAX_YEAR)
    month: int = Field(ge=1, le=12)


class Quarter(_Spec):
    type: Literal["quarter"]
    basis: Basis | None = None
    # The year as it is printed: for a fiscal quarter, the fiscal year's own label (FY-26 -> 2026).
    year: int | None = Field(None, ge=MIN_YEAR, le=MAX_YEAR)
    quarter: int = Field(ge=1, le=4)


class Year(_Spec):
    type: Literal["year"]
    basis: Basis | None = None
    year: int | None = Field(None, ge=MIN_YEAR, le=MAX_YEAR)


Ref = Annotated[Union[Month, Quarter, Year], Field(discriminator="type")]


class Span(_Spec):
    type: Literal["span"]
    from_: Ref = Field(alias="from")
    to: Ref


class Shift(_Spec):
    type: Literal["shift"]
    # The id of an EARLIER period (p1, p2...) that is moved.
    of: str = Field(pattern=r"^p[1-9][0-9]?$")
    by: int = Field(ge=-60, le=60)
    unit: Unit

    @field_validator("by")
    @classmethod
    def _moves(cls, value: int) -> int:
        if value == 0:
            raise ValueError("a shift moves the period by at least one unit")
        return value


Spec = Annotated[
    Union[Relative, Trailing, Range, Month, Quarter, Year, Span, Shift],
    Field(discriminator="type"),
]
_SPEC = TypeAdapter(Spec)


def parse_spec(data: dict) -> "Spec":
    return _SPEC.validate_python(data)


def dump_spec(spec) -> dict:
    return spec.model_dump(mode="json", by_alias=True, exclude_none=True)


class ExtractedPeriod(BaseModel):
    model_config = ConfigDict(extra="ignore")

    role: Literal["primary", "comparison"] = "primary"
    # The words of the question that name the period; it must appear in the question.
    phrase: str = Field(min_length=1)
    spec: Spec


# ── guards ───────────────────────────────────────────────────────────────────────────────────────────────────────

_WORDS = re.compile(r"[^0-9a-z]+")


def _normalise(text: str) -> str:
    return " " + _WORDS.sub(" ", text.lower()).strip() + " "


def phrase_in_question(phrase: str, question: str) -> bool:
    """The phrase is made of the question's own words, whatever the spacing or punctuation. This is what stops a
    period from being invented (a "today" fallback for a question that never mentioned time)."""
    needle = _normalise(phrase).strip()
    return bool(needle) and f" {needle} " in _normalise(question)


def validate_extraction(raw: object, question: str) -> tuple[list[tuple[str, ExtractedPeriod]], list[str]]:
    """
    `raw` is what the LLM returned ({"periods": [...]}) after JSON parsing. Returns the periods that survive the guards
    as (id, period), and why the others were dropped. One bad period does not spoil the others. A period's id is its
    position in what the LLM returned (p1, p2...), so a shift's `of` means what the LLM meant; a dropped period leaves
    a gap. A shift must name an earlier period that survived.
    """
    items = raw.get("periods") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        return [], ["the answer has no list of periods"]
    kept: list[tuple[str, ExtractedPeriod]] = []
    dropped: list[str] = []
    for index, item in enumerate(items, start=1):
        pid = f"p{index}"
        try:
            period = ExtractedPeriod.model_validate(item)
        except ValidationError as exc:
            first = exc.errors()[0]
            dropped.append(f"{pid}: {'.'.join(str(p) for p in first['loc'])}: {first['msg']}")
            continue
        if len(kept) >= MAX_PERIODS:
            dropped.append(f"{pid}: more than {MAX_PERIODS} periods")
            continue
        if not phrase_in_question(period.phrase, question):
            dropped.append(f"{pid}: {period.phrase!r} is not in the question")
            continue
        if isinstance(period.spec, Shift) and period.spec.of not in {kept_id for kept_id, _ in kept}:
            dropped.append(f"{pid}: shifts {period.spec.of}, which is not an earlier period")
            continue
        kept.append((pid, period))
    return kept, dropped
