# app/services/legacy/refresh.py
"""
Refreshing an answer that was stored in the older shape (the generic chart widget), in place and with its old look:
the stored query is re-run through the old chart pipeline with the stored chart config. Nothing here upgrades or
reshapes an old answer; a refreshed answer is the same kind of answer with fresher rows. No LLM call (the stored
config is reused).
"""


async def refresh_chart_data(*, sql_query: str, chart_config: dict | None, stored_chart_data, question: str = "") -> dict | None:
    """The fresh first page of an old answer as the old chart pipeline shapes it, or None when the query yields nothing."""
    from app.graph import nodes as graph_nodes          # lazy: the graph module pulls in the whole LLM stack

    out = await graph_nodes.chart_generator({
        "sql_query": sql_query, "chart_config": chart_config, "question": question or "",
        "page": 1, "result": None, "pagination": None,
    })
    chart_data = out.get("chart_data")
    if not chart_data or not isinstance(chart_data, dict):
        return None
    # Which tab the card opens on was decided when the answer was written; a refresh does not change it.
    if isinstance(stored_chart_data, dict) and "default_view" in stored_chart_data:
        chart_data["default_view"] = stored_chart_data["default_view"]
        if stored_chart_data.get("default_view_explicit"):
            chart_data["default_view_explicit"] = True
    return chart_data
