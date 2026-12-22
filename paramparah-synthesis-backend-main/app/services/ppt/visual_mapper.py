"""Visual snapshot -> ChartSpec dict (the same specs chart_mapper makes, so the slide renderer is shared).

A visual-spec answer (app.services.visual) stores `chart_data = {version: 2, layout, table, facts}`. Its facts are the
exact numbers behind the card, already computed from the rows by app.services.visual.compute, so the slide is drawn
from them directly: nothing is recomputed here and no LLM is involved.

    answer     (tiles)             -> metric_card
    ranking    (items)             -> horizontal bar
    trend      (points)            -> line, one series per measure of the first measure's kind
    trend      (overlay, periods)  -> line, one series per period, for the first measure
    comparison (grouped)           -> clustered bar, one series per period
    comparison (measures)          -> bar of the first measure over the entities
    breakdown  (items)             -> pie (up to 8 parts), else horizontal bar

None means "no faithful chart": the slide then carries the insights and the table only (see deck_ir).
"""
import logging

log = logging.getLogger(__name__)

PIE_MAX_PARTS = 8


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _card_format(kind):
    return kind if kind in ("currency", "percentage") else "number"


def _chart(chart_type, series, *, horizontal=False, currency=False, keep_order=False):
    """A ChartSpec; `keepOrder` tells the renderer not to re-sort the categories (a time axis stays in time order)."""
    series = [s for s in series if s["labels"] and any(v for v in s["values"])]
    if not series:
        return None
    return {
        "chartType": chart_type,
        "series": series,
        "options": {"isHorizontal": horizontal, "isCurrency": currency, "keepOrder": keep_order, "hasData": True},
    }


def _answer(facts):
    metrics = [
        {"label": t.get("label") or t.get("key", ""), "value": _num(t.get("value")), "format": _card_format(t.get("kind")), "unit": None}
        for t in facts.get("tiles") or []
    ]
    metrics = [m for m in metrics if m["value"] is not None]
    if not metrics:
        return None
    return {"chartType": "metric_card", "metrics": metrics, "options": {"hasData": any(m["value"] != 0 for m in metrics)}}


def _ranking(facts):
    items = [i for i in facts.get("items") or [] if _num(i.get("value")) is not None]
    metric = facts.get("metric") or {}
    return _chart(
        "bar",
        [{"name": metric.get("label", "Value"), "labels": [str(i["label"]) for i in items], "values": [i["value"] for i in items]}],
        horizontal=True, currency=metric.get("kind") == "currency",
    )


def _trend(facts):
    if facts.get("layout") == "overlay":
        return _trend_overlay(facts)
    series = facts.get("series") or []
    if not series:
        return None
    # One axis per chart: measures of a different kind (money next to a count) would be drawn on a scale that suits
    # neither, so only the measures of the first one's kind share the chart; the rest are in the table.
    first_kind = (series[0].get("metric") or {}).get("kind")
    same = [s for s in series if (s.get("metric") or {}).get("kind") == first_kind]
    labels = [_point_label(p) for p in same[0].get("points") or []]
    out = []
    for s in same:
        points = s.get("points") or []
        if len(points) != len(labels):
            continue
        out.append({"name": (s.get("metric") or {}).get("label", "Value"), "labels": labels, "values": [p.get("value") for p in points]})
    return _chart("line", out, currency=first_kind == "currency", keep_order=True)


def _point_label(point):
    """The running period is partial: the axis says so, since a chart cannot."""
    label = str(point.get("label", ""))
    return f"{label} (so far)" if point.get("in_progress") else label


def _trend_overlay(facts):
    measures = facts.get("measures") or []
    labels = [str(l) for l in facts.get("labels") or []]
    if not measures or not labels:
        return None
    m = measures[0]
    series = [{"name": str(s["period"]), "labels": labels, "values": list(s.get("values") or [])} for s in m.get("series") or []]
    # Buckets that have not happened yet (the newest period has no value there) are cut off, not drawn as zero.
    live = [i for i in range(len(labels)) if any(i < len(s["values"]) and s["values"][i] is not None for s in series)]
    if not live:
        return None
    end = live[-1] + 1
    series = [{**s, "labels": s["labels"][:end], "values": s["values"][:end]} for s in series]
    return _chart("line", series, currency=(m.get("metric") or {}).get("kind") == "currency", keep_order=True)


def _comparison(facts):
    if facts.get("layout") == "grouped":
        cats = facts.get("categories") or []
        periods = [str(p) for p in facts.get("series") or []]
        if not cats or not periods:
            return None
        labels = [str(c["label"]) for c in cats]
        series = [{"name": p, "labels": labels, "values": [(c.get("values") or [None] * len(periods))[i] for c in cats]}
                  for i, p in enumerate(periods)]
        return _chart("bar", series, horizontal=len(cats) > 8, currency=(facts.get("metric") or {}).get("kind") == "currency")
    measures = facts.get("measures") or []
    entities = [str(e) for e in facts.get("entities") or []]
    if not measures or not entities:
        return None
    m = measures[0]
    return _chart(
        "bar", [{"name": m.get("label", "Value"), "labels": entities, "values": list(m.get("values") or [])}],
        currency=m.get("kind") == "currency", keep_order=bool(facts.get("is_time")),
    )


def _breakdown(facts):
    items = [i for i in facts.get("items") or [] if _num(i.get("value")) is not None]
    metric = facts.get("metric") or {}
    series = [{"name": metric.get("label", "Value"), "labels": [str(i["label"]) for i in items], "values": [i["value"] for i in items]}]
    if len(items) <= PIE_MAX_PARTS:
        return _chart("pie", series, currency=metric.get("kind") == "currency")
    return _chart("bar", series, horizontal=True, currency=metric.get("kind") == "currency")


_BUILDERS = {
    "answer": _answer,
    "ranking": _ranking,
    "trend": _trend,
    "comparison": _comparison,
    "breakdown": _breakdown,
}


def map_snapshot(chart_data):
    """The ChartSpec for a visual snapshot, or None when its facts do not make a faithful chart."""
    facts = chart_data.get("facts") if isinstance(chart_data, dict) else None
    builder = _BUILDERS.get(facts.get("format")) if isinstance(facts, dict) else None
    if builder is None:
        return None
    try:
        spec = builder(facts)
    except Exception as e:                                       # a slide must never fail over a decoration
        log.warning("visual_mapper(%s) failed, no chart on the slide: %s: %s", facts.get("format"), type(e).__name__, e)
        return None
    return spec if spec and spec["options"]["hasData"] else None
