# app/evals/time_period_eval.py
"""
Eval suite for the time-period extractor, app.services.period.extract.extract_period -- calls the REAL configured LLM
(get_reasoning_llm()) through the REAL prompt file (app/prompts/time_period/system_role.md) and the REAL guards and
resolver (app.services.period), and checks the DATES the question ends up with, for each kind of time expression.

The model only describes the period ("year to date", "the last 7 days"); the dates come from the deterministic resolver.
So a case does not pin the structure the model must return (several structures give the same dates): it lists the spec
a correct reading means, resolves it with the same resolver, and requires the model's answer to resolve to the same
dates. A question with no time reference must return no period at all (the hard gate): an invented "today" fails.

The calendar and the reference date are FIXED here (an April fiscal year, Monday weeks, today = Tuesday 15 Sep 2026), so
the expected dates never drift and the eval does not depend on the workspace's real calendar.

Run it after ANY change to time_period/system_role.md, the grammar (app/services/period/grammar.py), the phrase guard,
or the query rewriter's time wording rule. It costs one small LLM call per case per run.

Usage (from the paramparah-backend directory, any shell):
    python app/evals/time_period_eval.py            # each case once
    python app/evals/time_period_eval.py 3          # each case 3x; passes only if ALL runs pass
    python app/evals/time_period_eval.py 3 id1,id2  # only these case ids
    (or: python -m app.evals.time_period_eval)

LLM output varies from run to run: a single passing run is not evidence. Add an EvalCase whenever a real question is
read badly.
"""
import asyncio
import sys
from dataclasses import dataclass
from datetime import date
from pathlib import Path

# Running this file directly only puts app/evals on sys.path, not the repo root.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from app.services.period import model  # noqa: E402
from app.services.period.calconfig import CalendarConfig  # noqa: E402
from app.services.period.extract import extract_period  # noqa: E402
from app.services.period.grammar import parse_spec  # noqa: E402
from app.services.period.resolve import resolve_spec  # noqa: E402
from app.services.period.runtime import start_from_extraction  # noqa: E402

REFERENCE = date(2026, 9, 15)  # a Tuesday, in the April-March fiscal year FY-27, Q2
CALENDAR = CalendarConfig(timezone="Asia/Kolkata", fiscal_year_start_month=4, week_start="monday", year_basis="fiscal")


@dataclass
class EvalCase:
    id: str
    question: str
    # The specs a correct reading means, in the order the question mentions them; [] = the question has no period.
    expect: list[dict]


def _c(id: str, question: str, *expect: dict) -> EvalCase:
    return EvalCase(id=id, question=question, expect=list(expect))


def rel(unit, offset=0, to_date=False, basis=None):
    spec = {"type": "relative", "unit": unit, "offset": offset, "to_date": to_date}
    if basis:
        spec["basis"] = basis
    return spec


def trailing(n, unit, include_current=False):
    return {"type": "trailing", "n": n, "unit": unit, "include_current": include_current}


def shift(of, by, unit):
    return {"type": "shift", "of": of, "by": by, "unit": unit}


CASES: list[EvalCase] = [
    # --- no period: the hard gate ---
    _c("none_ranking", "top 10 customers by revenue"),
    _c("none_breakdown_words", "monthly revenue trend by product"),
    _c("none_daily_trend", "show me the daily sales trend"),
    _c("none_latest_word", "what is the latest order status for customer 42"),
    _c("none_over_time", "how has the conversion rate changed over time"),
    _c("none_metric_with_year_word", "revenue per year by region"),
    # --- relative units ---
    _c("today", "how many orders came in today", rel("day")),
    _c("yesterday", "sales yesterday by store", rel("day", -1)),
    _c("this_week", "orders this week", rel("week")),
    _c("last_week", "revenue last week by region", rel("week", -1)),
    _c("this_month", "total sales this month", rel("month")),
    _c("last_month", "orders by region last month", rel("month", -1)),
    _c("month_to_date", "sales month to date", rel("month", 0, True)),
    _c("this_quarter", "revenue this quarter", rel("quarter")),
    _c("last_quarter", "revenue last quarter by product", rel("quarter", -1)),
    _c("this_year_to_date", "show me daily sales trend for this year till today", rel("year", 0, True)),
    _c("ytd_word", "YTD revenue by region", rel("year", 0, True)),
    _c("last_year", "total sales last year", rel("year", -1)),
    _c("last_year_to_date", "sales last year so far", rel("year", -1, True)),
    _c("this_calendar_year", "revenue for this calendar year", rel("year", 0, False, "calendar")),
    # --- trailing windows ---
    _c("last_7_days", "revenue for the last 7 days", trailing(7, "day")),
    _c("last_30_days", "how many signups in the past 30 days", trailing(30, "day")),
    _c("last_3_months", "sales for the last 3 months", trailing(3, "month")),
    _c("last_5_years", "revenue for the last 5 years", trailing(5, "year")),
    _c("last_7_days_including_today", "orders for the last 7 days including today", trailing(7, "day", True)),
    # --- named units ---
    _c("fy_label", "total sales in FY-26", {"type": "year", "year": 2026, "basis": "fiscal"}),
    _c("fy_words", "revenue for financial year 2026", {"type": "year", "year": 2026, "basis": "fiscal"}),
    _c("quarter_of_fy", "sales for Q2 FY-26", {"type": "quarter", "quarter": 2, "year": 2026, "basis": "fiscal"}),
    _c("bare_quarter_latest", "revenue in Q1", {"type": "quarter", "quarter": 1}),
    _c("month_with_year", "new customers in August 2025", {"type": "month", "month": 8, "year": 2025}),
    _c("month_no_year", "new customers in August", {"type": "month", "month": 8}),
    _c("calendar_year", "orders in calendar year 2025", {"type": "year", "year": 2025, "basis": "calendar"}),
    # --- explicit ranges ---
    _c("explicit_range", "bookings from 1 April 2025 to 15 June 2025", {"type": "range", "start": "2025-04-01", "end": "2025-06-15"}),
    _c("since", "revenue since April 2025", {"type": "range", "start": "2025-04-01"}),
    _c("until", "orders until 31 March 2026", {"type": "range", "end": "2026-03-31"}),
    _c("single_day", "sales on 4 July 2026", {"type": "range", "start": "2026-07-04", "end": "2026-07-04"}),
    _c("span_months", "sales from January to March", {"type": "span", "from": {"type": "month", "month": 1}, "to": {"type": "month", "month": 3}}),
    _c("span_quarters", "revenue from Q1 to Q2 of FY-26", {"type": "span", "from": {"type": "quarter", "quarter": 1, "year": 2026}, "to": {"type": "quarter", "quarter": 2, "year": 2026}}),
    # --- comparisons ---
    _c("same_period_last_year", "sales this year versus the same period last year", rel("year", 0, True), shift("p1", -1, "year")),
    _c("two_fiscal_years", "compare FY-25 and FY-26 revenue", {"type": "year", "year": 2026, "basis": "fiscal"}, {"type": "year", "year": 2025, "basis": "fiscal"}),
    _c("month_vs_previous", "revenue this month compared to last month", rel("month"), rel("month", -1)),
    # --- wording that must not be confused ---
    _c("this_year_not_ytd", "revenue by region for this year", rel("year")),
    _c("last_n_is_not_last_unit", "orders for the last 2 quarters", trailing(2, "quarter")),
]


def _dates(spec: dict, earlier: dict) -> tuple[str | None, str | None]:
    parsed = parse_spec(spec)
    res = resolve_spec(parsed, CALENDAR, REFERENCE, earlier)
    return (res.start.isoformat() if res.start else None, res.end.isoformat() if res.end else None)


def _expected(case: EvalCase) -> list[tuple[str | None, str | None]]:
    resolved: dict = {}
    out = []
    for index, spec in enumerate(case.expect, start=1):
        parsed = parse_spec(spec)
        res = resolve_spec(parsed, CALENDAR, REFERENCE, resolved)
        resolved[f"p{index}"] = res
        out.append((res.start.isoformat() if res.start else None, res.end.isoformat() if res.end else None))
    return out


def _got(tp: dict | None) -> list[tuple[str | None, str | None]]:
    if not tp:
        return []
    return [(p["resolved"]["start"], p["resolved"]["end"]) for p in tp["periods"]]


async def run_case(case: EvalCase, runs: int) -> tuple[bool, list[str]]:
    raws = await asyncio.gather(*[extract_period(case.question, CALENDAR, REFERENCE) for _ in range(runs)])
    expected = _expected(case)
    failures = []
    for i, raw in enumerate(raws, 1):
        tag = f"run {i}: " if runs > 1 else ""
        if raw is None:
            failures.append(f"{tag}the extractor returned None (LLM error, timeout or no JSON)")
            continue
        tp, audit = start_from_extraction(raw, case.question, CALENDAR, REFERENCE)
        got = _got(tp)
        if got != expected:
            failures.append(f"{tag}got {got or 'no period'}, expected {expected or 'no period'}  (raw: {raw}; audit: {audit})")
    return (not failures), failures


async def main():
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    only = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None
    cases = [c for c in CASES if only is None or c.id in only]
    print(f"Running {len(cases)} time-period eval cases x{runs} against the real configured LLM "
          f"(today = {REFERENCE}, April fiscal year)...\n")

    passed = 0
    failed_ids = []
    for case in cases:
        ok, failures = await run_case(case, runs)
        print(f"[{'PASS' if ok else 'FAIL'}] {case.id} - {case.question!r}")
        if not ok:
            for f in failures:
                print(f"    - {f}")
            failed_ids.append(case.id)
        else:
            passed += 1

    print(f"\n{passed}/{len(cases)} passed.")
    if failed_ids:
        print(f"Failed: {', '.join(failed_ids)}")
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
