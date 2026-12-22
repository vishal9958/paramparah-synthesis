"""Deck IR — the intermediate representation the deck is rendered from.

The pipeline flows:  messages.json → turns → Deck IR → PPTX.

The IR is a plain, JSON-serialisable dict so it can be persisted alongside a
generated deck and later edited (e.g. by the LLM edit layer in
src/llm_editor.py) and re-rendered deterministically.

Shape:
    {
      "title": str, "subtitle": str, "appendix": bool,
      "slides": [
        {
          "id": "s1", "kind": "content",
          "title": str,
          "headline": str,
          "insights": [str],        # raw bullet text (cleaned at render time)
          "next_steps": [str],
          "visual": <ChartSpec dict from chart_mapper> | None,
          "table":  {"schema": [...], "data": [...]} | None,
          "notes":  str,
        },
        ...
      ]
    }
"""

from app.services.ppt.text_cleaner import clean_content
from app.services.ppt.chart_mapper import map_chart_data
from app.services.ppt.visual_mapper import map_snapshot
from app.utils.chart_payload import is_snapshot


def slide_ir_from_turn(turn, index):
    question   = turn.get('question') or ''
    summary    = turn.get('summary') or ''
    chart_data = turn.get('chart_data')

    cleaned = clean_content(summary)

    if question:
        title = question[0].upper() + question[1:]
    elif chart_data and chart_data.get('title'):
        title = chart_data['title']
    else:
        title = 'Insight'

    table = None
    if is_snapshot(chart_data):
        # A visual-spec answer: the chart is drawn from its stored facts, the appendix table is its table.
        spec = map_snapshot(chart_data)
        snap_table = chart_data.get('table') or {}
        if snap_table.get('rows') and snap_table.get('schema'):
            table = {'schema': snap_table['schema'], 'data': snap_table['rows']}
    else:
        spec = map_chart_data(chart_data) if chart_data else None
        if chart_data and chart_data.get('table_data') and chart_data.get('table_schema'):
            table = {
                'schema': chart_data['table_schema'],
                'data':   chart_data['table_data'],
            }

    return {
        'id':         f's{index + 1}',
        'kind':       'content',
        'title':      title,
        'headline':   cleaned.get('headline', ''),
        'insights':   cleaned.get('insight_bullets', []),
        'next_steps': cleaned.get('explore_bullets', []),
        'visual':     spec,
        'table':      table,
        'notes':      summary,
    }


def build_ir(turns, opts=None):
    """
    `opts['title']`/`opts['subtitle']` are required — callers (the API schema
    layer) must always supply them. No client-specific defaults are baked in
    here; this module stays deck-content-agnostic.
    """
    opts = opts or {}
    return {
        'title':    opts.get('title', 'Untitled Deck'),
        'subtitle': opts.get('subtitle', ''),
        'appendix': opts.get('appendix', True),
        'slides':   [slide_ir_from_turn(t, i) for i, t in enumerate(turns)],
    }
