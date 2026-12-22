# app/evals/response_format_eval.py
"""
Eval suite for the response-format classifier,
app.services.response_format.classify_format -- calls the REAL configured LLM
(get_reasoning_llm()) through the REAL prompt file
(app/prompts/response/format_classifier.md) and the REAL
app.graph.parsers.ResponseFormatDecision schema, and checks the `format` it
picks (and the explicit `overrides` it extracts) for each kind of question the
formats are meant to separate.

This covers the classifier only. The guards that adjust the format against the
real result (1 row -> answer, no numeric values -> listing, ...) are
deterministic and live in app.services.response_format.finalize_plan.

Run it after ANY change to format_classifier.md or ResponseFormatDecision.
It costs one small LLM call per case per run.

Usage (from the paramparah-backend directory, any shell):
    python app/evals/response_format_eval.py          # each case once
    python app/evals/response_format_eval.py 4        # each case 4x; passes only if ALL runs pass
    python app/evals/response_format_eval.py 4 id1,id2   # only these case ids
    (or: python -m app.evals.response_format_eval)

A case lists the ACCEPTABLE formats: where two formats are both reasonable for
a question (a "which channel is cheapest" is a ranking or a single answer), both
are listed. `overrides` are the ones that must be extracted; anything beyond
them fails (a classifier that invents "no_insights" for a plain question is a
failure too) unless the case lists it as `optional` (it changes nothing there).

Add an EvalCase whenever a real question is classified badly.
"""
import asyncio
import sys
from dataclasses import dataclass, field
from pathlib import Path

# Running this file directly only puts app/evals on sys.path, not the repo root.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from app.services.response_format import classify_format  # noqa: E402


@dataclass
class EvalCase:
    id: str
    question: str
    formats: tuple[str, ...]                      # acceptable formats
    overrides: frozenset[str] = field(default_factory=frozenset)   # must all be present
    # Allowed in addition, because they change nothing for this format (e.g. view_table on a
    # listing, which already opens on the table). Anything beyond overrides + optional fails.
    optional: frozenset[str] = field(default_factory=frozenset)


def _c(id: str, question: str, formats: str, overrides: tuple[str, ...] = (), optional: tuple[str, ...] = ()) -> EvalCase:
    return EvalCase(id=id, question=question, formats=tuple(formats.split("|")),
                    overrides=frozenset(overrides), optional=frozenset(optional))


CASES: list[EvalCase] = [
    # --- answer: one figure / lookup / yes-no ---
    _c("answer_single_figure", "What was the total spend on the Diwali campaign in FY-26?", "answer"),
    _c("answer_count", "How many leads did the Google Ads channel generate last month?", "answer"),
    _c("answer_relative_day", "What was the CTR of the Meta campaign yesterday?", "answer"),
    _c("answer_yes_no", "Is the email open rate above 20% this month?", "answer"),
    _c("answer_total_period", "Total impressions last week", "answer"),
    # The literal trigger phrases from format_classifier.md. A loose "Just give me the total
    # spend" (never says "the number") is read as brevity -- its overrides vary run to run
    # and the resulting answer is still fine, so it is deliberately not asserted here.
    _c("answer_just_the_number", "What is the total spend for FY-27? Just the number.", "answer", ("no_insights", "no_followups")),
    # "breakdown" is accepted for a single-figure lookup: with one result row finalize_plan's
    # single_row guard turns it into "answer" anyway.
    _c("answer_only_the_data", "Leads from the Diwali campaign yesterday, only the data please", "answer|breakdown", ("no_insights", "no_followups")),
    _c("listing_only_the_table", "Only the table of campaigns running in Pune", "listing", ("no_insights", "no_followups"), optional=("view_table",)),
    _c("answer_no_followups", "Total leads for FY-27, and don't suggest follow-up questions", "answer", ("no_followups",)),

    # --- ranking ---
    _c("ranking_top_n", "Top 10 campaigns by leads this month", "ranking"),
    _c("ranking_which_highest", "Which channel has the highest CPL in FY-27?", "ranking|answer"),
    _c("ranking_bottom_n", "Bottom 5 campaigns by conversion rate last quarter", "ranking"),
    _c("ranking_best_regions", "Best performing regions by ROAS", "ranking"),
    _c("ranking_lowest", "Show the 3 lowest CPA channels", "ranking"),
    _c("ranking_no_insights", "Top 5 campaigns by conversions, no insights", "ranking", ("no_insights",)),

    # --- trend ---
    _c("trend_monthly", "Monthly leads for the last 6 months", "trend"),
    _c("trend_weekly", "How did spend move week by week in September?", "trend"),
    _c("trend_daily", "Daily impressions for the first 2 weeks of the Diwali campaign", "trend"),
    _c("trend_last_n_years", "Spend for the last 5 years", "trend|comparison"),
    _c("trend_years_in_table", "Show spend ytd for FY 2024, FY 2025, FY 2026 and FY 2027 in a single table",
       "trend|comparison", ("view_table",)),
    _c("trend_as_table", "Show monthly leads for FY-26 as a table", "trend", ("view_table",)),

    # --- comparison ---
    _c("comparison_vs", "Compare spend of FY-27 vs FY-26", "comparison"),
    _c("comparison_two_campaigns", "How does the Diwali campaign compare with the Holi campaign on conversion rate?", "comparison"),
    # A yes/no about two periods: "answer" ("Yes, X vs Y") and "comparison" are both good shapes.
    _c("comparison_yoy", "Is this year's CPL higher than last year?", "comparison|answer"),
    _c("comparison_against", "ROAS for FY-27 against FY-26 for the West region", "comparison"),

    # --- listing ---
    _c("listing_campaigns", "List all campaigns in Mumbai", "listing"),
    _c("listing_email", "Which email campaigns launched this quarter?", "listing"),
    _c("listing_adsets", "Show the ad sets of the Diwali campaign with their budgets", "listing"),
    _c("listing_owner", "List the campaigns managed by Priya this year", "listing"),
    _c("listing_launched", "Give me the campaigns launched in FY-27", "listing"),

    # --- breakdown ---
    _c("breakdown_by_channel", "Spend by channel for FY-27", "breakdown"),
    _c("breakdown_by_format", "Impressions split by ad format this quarter", "breakdown"),
    _c("breakdown_kpis_one_entity", "Show spend, leads, conversions and ROAS for the Diwali campaign", "breakdown|answer"),
    _c("breakdown_broad", "How is the West region performing?", "breakdown"),
    _c("breakdown_by_source", "Leads by source", "breakdown"),

    # --- explicit asks ---
    _c("override_pie_chart", "Spend by channel as a pie chart", "breakdown", ("view_chart",)),
    _c("override_brief", "Briefly, how is CTR by channel?", "breakdown", ("brief",)),
    _c("override_detailed", "Give me a detailed analysis of spend by region", "breakdown", ("detailed",)),
]


async def run_case(case: EvalCase, runs: int) -> tuple[bool, list[str]]:
    results = await asyncio.gather(*[classify_format(case.question) for _ in range(runs)])
    failures = []
    for i, r in enumerate(results, 1):
        tag = f"run {i}: " if runs > 1 else ""
        if r is None:
            failures.append(f"{tag}classifier returned None (LLM error/timeout/unparseable output)")
            continue
        if r["format"] not in case.formats:
            failures.append(f"{tag}format {r['format']!r}, expected {' or '.join(case.formats)}")
        got = frozenset(r["overrides"])
        if not case.overrides <= got or not got <= case.overrides | case.optional:
            failures.append(f"{tag}overrides {sorted(got)}, expected {sorted(case.overrides)}"
                            + (f" (+ optionally {sorted(case.optional)})" if case.optional else ""))
    return (not failures), failures


async def main():
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    only = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None
    cases = [c for c in CASES if only is None or c.id in only]
    print(f"Running {len(cases)} response-format eval cases x{runs} against the real configured LLM...\n")

    passed = 0
    failed_ids = []
    for case in cases:
        ok, failures = await run_case(case, runs)
        print(f"[{'PASS' if ok else 'FAIL'}] {case.id} — {case.question!r}")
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
