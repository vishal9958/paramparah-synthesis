# app/evals/visual_spec_eval.py
"""
Eval for the visual-spec LLM call (app/services/visual/generate.py, prompts in app/prompts/visual/).

The model only states what a result MEANS (a VisualSpec); the code computes every number. So this eval does not
compare wording: it runs the REAL configured LLM on realistic result shapes, computes the facts from the spec it
wrote, and checks them against numbers worked out here from the rows independently of the engine:

  - the layout is the one the data calls for (not silently degraded to `table_only` by a rejected spec),
  - every measure of the result is drawn (no tile / series / measure is dropped),
  - the headline numbers equal an independent sum / share / change,
  - the polarity of cost-like measures is `lower_better`, rates are `average`/`rate` and never summed.

Run it after ANY change to app/prompts/visual/*, VisualSpec (spec.py), the column profile (profile.py) or
`validate_spec`. It costs ONE LLM call per case per run (two when the first spec is rejected and repaired);
the prompt is ~3.5k tokens. Do not run it in a loop.

Usage (from the paramparah-backend directory, any shell):
    python app/evals/visual_spec_eval.py             # each case once
    python app/evals/visual_spec_eval.py 3           # each case 3x; passes only if ALL runs pass
    python app/evals/visual_spec_eval.py 1 id1,id2   # only these case ids
    (or: python -m app.evals.visual_spec_eval)

Add a case whenever a real answer gets a wrong visual. The rows can be pasted straight from the app's table.
"""
import asyncio
import sys
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Callable

# Running this file directly only puts app/evals on sys.path, not the repo root.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from app.services.visual.compute import Context, compute_facts  # noqa: E402
from app.services.visual.generate import generate_spec  # noqa: E402

TODAY = date(2026, 10, 14)


@dataclass
class EvalCase:
    id: str
    question: str
    sql: str
    rows: list[dict]
    hint: str                                   # the classifier's response format, as the handler passes it
    layout: str                                 # the layout the data calls for
    check: Callable[[dict, dict], list[str]]    # (facts, spec dict) -> problems; independent of the engine
    current_period: str | None = None
    notes: list[str] = field(default_factory=list)


def close(a, b, tol=0.02) -> bool:
    return a is not None and abs(a - b) <= tol * max(1.0, abs(b))


# ----------------------------------------------------------------------------- data (real shapes)
KPI_ROW = {"Impressions": 48_200_000, "Clicks": 1_205_000, "Spend": 31_200_000.5, "Leads": 84_300,
           "Conversions": 9_100, "CTR": 2.5, "CPL": 370.1, "CPA": 3_428.6, "ROAS": 3.4, "Net Margin": -240_000.0}

MONTHS = ["April", "May", "June", "July", "August", "September", "October"]
LEADS26 = [8887, 13344, 11646, 16257, 14859, 13200, 12100]
LEADS27 = [10973, 12496, 13036, 13243, 17018, 15500, 4100]                    # October still running
CPL26 = [433.6, 455.03, 465.64, 465.92, 465.46, 462.0, 458.0]
CPL27 = [390.38, 358.52, 369.88, 406.79, 326.16, 301.0, 297.0]


def _wide() -> list[dict]:
    return [{"MonthName": m, "Leads FY26": LEADS26[i], "Leads FY27": LEADS27[i], "CPL FY26": CPL26[i], "CPL FY27": CPL27[i]}
            for i, m in enumerate(MONTHS)]


# "Total bills a day this month, by amount range 0-100, 100-200, 200-300, 300+": the columns carry the user's bands.
BILL_DAYS = [f"2026-10-{d:02d}" for d in range(1, 18)]
BILL_BANDS = {"Bills_0_100": 128, "Bills_100_200": 54, "Bills_200_300": 21, "Bills_300_Plus": 30}


def _bills() -> list[dict]:
    rows = []
    for i, day in enumerate(BILL_DAYS):
        bands = {k: base + (i * 7 + len(k)) % 23 for k, base in BILL_BANDS.items()}
        rows.append({"invoice_date": day, "InvoiceCount": sum(bands.values()), **bands})
    return rows


CAMPAIGNS = [("Diwali Mega Sale", 12400, 4_200_000.5), ("Holi Burst", 9500, 3_100_000.0), ("Monsoon Push", 4100, 1_900_000.25),
             ("Eid Special", 3800, 1_500_000.0), ("Onam Fest", 3000, 1_100_000.0), ("New Year Kickoff", 2100, 800_000.0)]
CHANNELS = [("Paid Search", 5000), ("Social", 2500), ("Email", 1500), ("Organic", 1000)]


# ----------------------------------------------------------------------------- checks
def check_kpis(facts: dict, spec: dict) -> list[str]:
    problems = []
    tiles = facts.get("tiles") or []
    if len(tiles) != len(KPI_ROW):
        problems.append(f"{len(tiles)} tiles for {len(KPI_ROW)} measures (omitted: {facts.get('omitted_metrics')})")
    by_key = {t["key"]: t for t in tiles}      # a tile carries its metric fields flat
    for key, want in KPI_ROW.items():
        t = by_key.get(key)
        if t is None:
            problems.append(f"no tile for {key!r}")
        elif not close(t.get("value"), want, 0.001):
            problems.append(f"{key}: tile value {t.get('value')} != {want}")
    margin = by_key.get("Net Margin")
    if margin and margin["polarity"] == "lower_better":
        problems.append("Net Margin (profit) marked lower_better")
    for cost in ("CPL", "CPA"):
        t = by_key.get(cost)
        if t and t["polarity"] != "lower_better":
            problems.append(f"{cost} (a cost per result) polarity is {t['polarity']!r}, expected lower_better")
    return problems


def check_overlay(facts: dict, spec: dict) -> list[str]:
    problems = []
    if facts.get("layout") != "overlay":
        return [f"facts layout {facts.get('layout')!r}, expected overlay (one measure drawn across FY26 and FY27)"]
    measures = facts.get("measures") or []
    if len(measures) != 2:
        problems.append(f"{len(measures)} measures, expected 2 (Leads, CPL)")
    if len(facts.get("labels") or []) != len(MONTHS):
        problems.append(f"{len(facts.get('labels') or [])} month labels, expected {len(MONTHS)}")
    for m in measures:
        label = m["metric"]["label"].lower()
        periods = {s["period"]: s["values"] for s in m["series"]}
        if len(periods) != 2:
            problems.append(f"{m['metric']['label']}: {len(periods)} periods, expected 2")
            continue
        want = LEADS26 if "lead" in label else CPL26 if "cpl" in label else None
        first = list(periods.values())[0]
        if want is not None and [round(v) if v is not None else None for v in first] != [round(v) for v in want]:
            problems.append(f"{m['metric']['label']}: the first period's values do not match the oldest year column")
    if facts.get("in_progress") is None:
        problems.append("October (the running month) not flagged in_progress")
    return problems


def check_ranking(facts: dict, spec: dict) -> list[str]:
    items = facts.get("items") or []
    if [i["label"] for i in items] != [s[0] for s in CAMPAIGNS]:
        return [f"items {[i['label'] for i in items]}"]
    problems = []
    if not close(items[0]["value"], CAMPAIGNS[0][1], 0.001):
        problems.append(f"top value {items[0]['value']} != {CAMPAIGNS[0][1]}")
    if facts["metric"]["key"] not in ("Leads",):
        problems.append(f"ranked by {facts['metric']['key']!r}, the question asks for leads")
    return problems


def check_breakdown(facts: dict, spec: dict) -> list[str]:
    items = facts.get("items") or []
    total = sum(p[1] for p in CHANNELS)
    problems = []
    if len(items) != len(CHANNELS):
        problems.append(f"{len(items)} items, expected {len(CHANNELS)}")
    if not close(facts.get("total"), total, 0.001):
        problems.append(f"total {facts.get('total')} != {total}")
    if items and not close(items[0].get("share_pct"), CHANNELS[0][1] / total * 100, 0.01):
        problems.append(f"top share {items[0].get('share_pct')} != {CHANNELS[0][1] / total * 100:.2f}")
    return problems


def check_comparison(facts: dict, spec: dict) -> list[str]:
    problems = []
    if facts.get("layout") != "measures":
        problems.append(f"facts layout {facts.get('layout')!r}, expected measures (two periods x two measures)")
    ents = facts.get("entities") or []
    if len(ents) != 2:
        problems.append(f"{len(ents)} entities, expected the 2 periods")
    if len(facts.get("measures") or []) != 2:
        problems.append(f"{len(facts.get('measures') or [])} measures, expected 2 (Spend, Revenue)")
    return problems


def _digit_runs(text: str) -> set[str]:
    runs, current = set(), ""
    for ch in text + " ":
        if ch.isdigit():
            current += ch
        elif current:
            runs.add(current)
            current = ""
    return runs


def check_bill_bands(facts: dict, spec: dict) -> list[str]:
    problems = []
    series = facts.get("series") or []
    if len(series) != 5:
        problems.append(f"{len(series)} series, expected 5 (the total and the four bands)")
    for s in series:
        key, label = s["metric"]["key"], s["metric"]["label"]
        lost = _digit_runs(key) - _digit_runs(label)
        if lost:
            problems.append(f"{key}: the label {label!r} dropped the number(s) {sorted(lost)} of its column: the reader cannot see which bills it counts")
    return problems


def check_table_only(facts: dict | None, spec: dict) -> list[str]:
    return [] if facts is None else [f"a list of records got facts of format {facts.get('format')!r}"]


CASES: list[EvalCase] = [
    EvalCase("kpi_row_ten_measures", "Show me the key marketing numbers for this year",
             "SELECT SUM(Impressions) AS Impressions, SUM(Clicks) AS Clicks, SUM(Spend) AS Spend, SUM(Leads) AS Leads /* ... */ FROM CampaignFact WHERE FinancialYear = 'FY-27'",
             [KPI_ROW], "answer", "metrics", check_kpis, current_period="FY-27"),
    EvalCase("two_measures_over_two_years_wide", "Monthly leads and CPL, FY26 against FY27",
             "SELECT MonthName, SUM(CASE WHEN FinancialYear='FY-26' THEN Leads END) AS [Leads FY26], SUM(CASE WHEN FinancialYear='FY-27' THEN Leads END) AS [Leads FY27] /* ... */ FROM CampaignFact GROUP BY MonthName, MonthNo ORDER BY MonthNo",
             _wide(), "trend", "trend", check_overlay, current_period="FY-27"),
    EvalCase("ranking_by_leads", "Top campaigns by leads", "SELECT Campaign, SUM(Leads) AS Leads, SUM(Spend) AS Spend FROM CampaignFact GROUP BY Campaign ORDER BY Leads DESC",
             [{"Campaign": s, "Leads": o, "Spend": r} for s, o, r in CAMPAIGNS], "ranking", "ranking", check_ranking),
    EvalCase("share_of_leads_by_channel", "How are our leads split by channel?", "SELECT Channel, SUM(Leads) AS Leads FROM CampaignFact GROUP BY Channel ORDER BY Leads DESC",
             [{"Channel": p, "Leads": u} for p, u in CHANNELS], "breakdown", "breakdown", check_breakdown),
    EvalCase("two_periods_by_two_measures", "Compare spend and revenue FY-26 vs FY-27",
             "SELECT FinancialYear, SUM(Spend) AS Spend, SUM(Revenue) AS Revenue FROM CampaignFact WHERE FinancialYear IN ('FY-26','FY-27') GROUP BY FinancialYear ORDER BY FinancialYear",
             [{"FinancialYear": "FY-26", "Spend": 2636.2e5, "Revenue": 7144.8e5}, {"FinancialYear": "FY-27", "Spend": 3026.8e5, "Revenue": 9325.4e5}],
             "comparison", "comparison", check_comparison, current_period="FY-27"),
    EvalCase("bills_by_amount_band", "show me total bills generated day wise this month, categories the bill by amount on this ranges 0-100, 100-200, 200-300, 300+",
             "SELECT invoice_date, COUNT(invoice_id) AS InvoiceCount, COUNT(CASE WHEN total >= 0 AND total < 100 THEN invoice_id END) AS [Bills_0_100], COUNT(CASE WHEN total >= 100 AND total < 200 THEN invoice_id END) AS [Bills_100_200], COUNT(CASE WHEN total >= 200 AND total < 300 THEN invoice_id END) AS [Bills_200_300], COUNT(CASE WHEN total >= 300 THEN invoice_id END) AS [Bills_300_Plus] FROM dbo.vw_sales_invoices WHERE invoice_date >= '20261001' AND invoice_date < '20261101' GROUP BY invoice_date ORDER BY invoice_date",
             _bills(), "trend", "trend", check_bill_bands),
    EvalCase("record_listing", "List the latest leads with name, source and city", "SELECT TOP 5 LeadId, Name, Source, City, CreatedOn FROM Leads ORDER BY CreatedOn DESC",
             [{"LeadId": 9000 + i, "Name": f"Lead {i}", "Source": s, "City": c, "CreatedOn": f"2026-10-{10 + i:02d}"}
              for i, (s, c) in enumerate([("Paid Search", "Mumbai"), ("Email", "Pune"), ("Social", "Delhi"), ("Organic", "Chennai"), ("Email", "Kochi")])],
             "listing", "table_only", check_table_only),
]


async def run_case(case: EvalCase, runs: int) -> tuple[bool, list[str]]:
    failures: list[str] = []
    for i in range(1, runs + 1):
        tag = f"run {i}: " if runs > 1 else ""
        try:
            spec, _ = await generate_spec(case.question, case.sql, case.rows, hint=case.hint)
        except Exception as e:
            failures.append(f"{tag}no spec: {type(e).__name__}: {e}")
            continue
        if spec.layout != case.layout:
            failures.append(f"{tag}layout {spec.layout!r}, expected {case.layout!r}")
            if spec.layout == "table_only" and case.layout != "table_only":
                failures.append(f"{tag}   (a rejected or unusable spec degrades to table_only: see the 'visual spec attempt' log lines)")
            continue
        facts = compute_facts(spec, case.rows, Context(as_of=TODAY, current_period=case.current_period, total_rows=len(case.rows)))
        if case.layout != "table_only" and facts is None:
            failures.append(f"{tag}the spec was accepted but no facts could be computed")
            continue
        problems = case.check(facts, spec.model_dump())
        failures += [f"{tag}{p}" for p in problems]
    return (not failures), failures


async def main():
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    only = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None
    cases = [c for c in CASES if only is None or c.id in only]
    print(f"Running {len(cases)} visual-spec eval cases x{runs} against the real configured LLM (1 call per run)...\n")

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
