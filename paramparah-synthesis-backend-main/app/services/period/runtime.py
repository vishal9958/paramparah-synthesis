# app/services/period/runtime.py
"""
What the pipeline and the endpoints call. Everything here is pure (no LLM, no database): the extraction call is in
extract.py, the queries are run by the callers.

  period_block        the paragraph of the SQL prompt that tells the LLM which dates to write as tokens
  bind_sql            the SQL the LLM wrote -> the SQL to run + the template to store (or "not editable")
  prepare_run         a stored answer + today -> the SQL to run now (a rolling period is moved to today)
  apply_edit          the user's choice -> the new stored object + the SQL to run
"""
from dataclasses import dataclass
from datetime import date, timedelta

from . import model
from .calconfig import (
    CalendarConfig, WEEKDAY_NAMES, add_months, fiscal_quarter_number, fiscal_start_year, fiscal_year_label, quarter_name,
)
from .describe import MONTH_NAMES, describe
from .grammar import parse_spec, validate_extraction
from .literals import convert
from .presets import custom_range_spec, preset_spec
from .resolve import PeriodError, Resolved
from .template import TemplateError, has_tokens, render, verify


@dataclass(frozen=True)
class Bind:
    # The SQL to run (tokens rendered). None when the tokens were used wrongly: `problems` goes back to the LLM.
    sql: str | None
    # The SQL with tokens, to store; None when the query does not use the period (not editable).
    template: str | None
    how: str | None               # "tokens" | "converted"
    problems: tuple[str, ...] = ()
    reason: str | None = None     # why there is no template
    warnings: tuple[str, ...] = ()


def bind_sql(candidate: str, tp: dict, cfg: CalendarConfig, today: date) -> Bind:
    """
    Turns what the SQL LLM wrote into what runs and what is stored.
      * it used the tokens: they are verified and rendered;
      * it wrote the period's exact dates itself: they are converted into tokens when that can be done safely;
      * otherwise the SQL runs as written and the answer is simply not editable.
    """
    bounds = model.bounds_of(tp, cfg, today)
    if has_tokens(candidate):
        check = verify(candidate, bounds)
        if not check.ok:
            return Bind(None, None, None, problems=tuple(check.problems))
        try:
            return Bind(render(candidate, bounds), candidate, "tokens", warnings=tuple(check.warnings))
        except TemplateError as exc:
            return Bind(None, None, None, problems=(str(exc),))
    converted = convert(candidate, bounds)
    if converted is not None:
        check = verify(converted.template, bounds)
        if check.ok:
            return Bind(candidate, converted.template, "converted", warnings=tuple(check.warnings))
    return Bind(candidate, None, None, reason="the query writes its own dates instead of using the period")


def finish_binding(tp: dict, bind: Bind, cfg: CalendarConfig, today: date) -> dict:
    return model.with_binding(
        tp, template=bind.template, how=bind.how, reason=bind.reason, warnings=list(bind.warnings), cfg=cfg, today=today,
    )


@dataclass(frozen=True)
class Run:
    sql: str
    tp: dict | None
    # The dates moved, or the SQL differs from what is stored.
    changed: bool


def prepare_run(tp: dict | None, stored_sql: str, cfg: CalendarConfig, today: date) -> Run:
    """The SQL to run now for a stored answer. A rolling period is moved to today; a fixed one (or an answer without a
    template) runs exactly what is stored. Anything unreadable degrades to the stored SQL."""
    if not tp or tp.get("status") != "bound" or not tp.get("sql_template"):
        return Run(stored_sql, tp, False)
    try:
        new_tp, moved = model.reresolve(tp, cfg, today)
        sql = render(tp["sql_template"], model.bounds_of(new_tp, cfg, today))
    except (PeriodError, TemplateError, KeyError, ValueError, TypeError):
        return Run(stored_sql, tp, False)
    return Run(sql, new_tp, moved or sql != stored_sql)


def apply_edit(tp: dict, period_id: str, choice: dict, mode: str | None, cfg: CalendarConfig, today: date) -> Run:
    """
    The user's change: `choice` is {"kind": "preset", "id": ...}, {"kind": "range", "start": ..., "end": ...},
    {"kind": "reset"}, or {"kind": "mode"} (only freeze / roll again). Returns the new stored object and the SQL to run.
    Raises PeriodError.
    """
    kind = choice.get("kind")
    if kind == "preset":
        new_tp = model.change_period(tp, period_id, preset_spec(str(choice.get("id")), cfg, today), mode, cfg, today)
    elif kind == "range":
        new_tp = model.change_period(tp, period_id, custom_range_spec(choice.get("start"), choice.get("end")), "fixed", cfg, today)
    elif kind == "reset":
        new_tp = model.reset_period(tp, period_id, cfg, today)
    elif kind == "mode":
        if mode is None:
            raise PeriodError("invalid_period", "Say whether the period should roll or stay fixed.")
        new_tp = model.set_mode(tp, period_id, mode, cfg, today)
    else:
        raise PeriodError("invalid_period", "That is not a way to change the period.")
    try:
        sql = render(tp["sql_template"], model.bounds_of(new_tp, cfg, today))
    except TemplateError as exc:
        raise PeriodError("invalid_period", str(exc)) from exc
    return Run(sql, new_tp, True)


# ── the prompts ──────────────────────────────────────────────────────────────────────────────────────────────────

def start_from_extraction(raw: object, question: str, cfg: CalendarConfig, today: date) -> tuple[dict | None, dict]:
    """
    The stored object (not yet bound to any SQL) for what the extraction LLM returned, and an audit of what was kept
    and dropped. None when the question has no usable period. `raw` is the parsed JSON, or None if the call failed.
    """
    if raw is None:
        return None, {"outcome": "failed"}
    kept, dropped = validate_extraction(raw, question)
    audit = {"outcome": "none" if not kept else "found", "kept": [pid for pid, _ in kept], "dropped": dropped}
    return (model.from_extraction(kept, cfg, today) if kept else None), audit


def extraction_facts(cfg: CalendarConfig, today: date) -> dict[str, str]:
    """What the extraction prompt is told about the calendar. Names only: the model never computes a date."""
    start_year = fiscal_start_year(cfg, today)
    if cfg.fiscal_differs:
        previous = start_year - 1
        label = fiscal_year_label(cfg, previous)
        first = date(previous, cfg.fiscal_year_start_month, 1)
        last = add_months(first, 12) - timedelta(days=1)
        fiscal_example = f"Fiscal years are written like {label}: {label} runs {first.isoformat()} to {last.isoformat()}."
    else:
        fiscal_example = f"The fiscal year is the calendar year, written like {fiscal_year_label(cfg, start_year - 1)}."
    return {
        "fiscal_example": fiscal_example,
        "today": today.isoformat(),
        "weekday": WEEKDAY_NAMES[today.weekday()],
        "week_start": WEEKDAY_NAMES[cfg.week_start],
        "fiscal_year_start_month": MONTH_NAMES[cfg.fiscal_year_start_month - 1],
        "current_fiscal_year": fiscal_year_label(cfg, start_year),
        "current_fiscal_quarter": f"{quarter_name(cfg, fiscal_quarter_number(cfg, today))} {fiscal_year_label(cfg, start_year)}",
        "year_basis": cfg.year_basis if cfg.fiscal_differs else "calendar",
        "date_order": "day first (03/04/2026 is 3 April 2026)" if cfg.date_order == "dmy" else "month first (03/04/2026 is 4 March 2026)",
    }


def period_block(tp: dict, cfg: CalendarConfig, today: date, template: str) -> str:
    """The SQL prompt's period paragraph: `template` is the prompt file's text with <<PERIODS>> where the list goes.
    Built with str.replace, never str.format: the tokens contain braces."""
    lines = []
    resolved = model.current_resolved(tp, cfg, today)
    for entry in tp["periods"]:
        res: Resolved = resolved[entry["id"]]
        words = describe(parse_spec(entry["spec"]), res, cfg)
        span = (
            f"{res.start.isoformat() if res.start else 'open'} to {res.end.isoformat() if res.end else 'open'}"
            + (f" (next = {(res.end + timedelta(days=1)).isoformat()})" if res.end else "")
        )
        lines.append(f'- {entry["id"]} ({entry["role"]}): the question says "{entry.get("phrase", "")}" = {words.name}, {span}')
    return template.replace("<<PERIODS>>", "\n".join(lines))
