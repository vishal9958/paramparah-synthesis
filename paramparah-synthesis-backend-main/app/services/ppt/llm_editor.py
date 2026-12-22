"""LLM edit layer — turn a natural-language prompt into scoped edits on a Deck IR.

The model is given the current deck (as a compact summary) and a fixed set of
tools that correspond 1:1 to the allowed edit operations in deck_edits.py.
Anything the user asks for that falls outside that set must be reported through
the `reject_out_of_scope` tool, which produces a warning rather than a change.

Uses the app's configured primary LLM through app.utils.llm_factory — no
separate LLM configuration is needed for the deck-edit layer.

Usage:
    from app.services.ppt.llm_editor import apply_prompt
    result = apply_prompt(ir, "change slide 2 title to X and make its bar chart a line chart")
    # result: {"ir", "applied": [...], "warnings": [...], "model"}
"""

import json

from app.core.config import settings
from app.services.ppt import deck_edits
from app.utils.llm_factory import get_reasoning_llm

SCOPE_DESCRIPTION = (
    "titles, headlines, chart type swaps, recoloring graphs, renaming chart "
    "labels, table heading edits, and adding / removing / reordering slides"
)

SYSTEM_PROMPT = f"""You edit a slide deck by calling the provided tools. You will be given a \
summary of the deck (slide ids, titles, chart types, labels, table headings) and a user \
request describing changes.

You may ONLY make these kinds of change: {SCOPE_DESCRIPTION}.

Rules:
- For every change the user asks for that is in scope, call the matching tool. You may call \
several tools at once (e.g. change a title AND swap a chart type).
- Refer to slides by their `slide_id` from the summary. Never invent ids.
- If any part of the request is OUTSIDE the allowed scope (for example: changing the \
underlying data values, editing insight bullet points, changing fonts/sizes/layout, \
adding images, rewriting the analysis, exporting, or anything not in the list above), call \
`reject_out_of_scope` for that part with a short, specific reason. Still perform the parts \
that ARE in scope.
- Do not call any tool for parts of the request you cannot satisfy; use reject_out_of_scope.
- Keep edits minimal and faithful to the request."""


# ── deck summary given to the model ─────────────────────────────────────────

def _slide_summary(s):
    out = {'id': s.get('id'), 'title': s.get('title')}
    spec = s.get('visual')
    if spec:
        ct = spec.get('chartType')
        out['chart_type'] = ct
        if ct == 'heatmap':
            out['rows'] = spec.get('rows', [])
            out['cols'] = spec.get('cols', [])
        elif ct == 'metric_card':
            out['metrics'] = [m.get('label') for m in spec.get('metrics', [])]
        else:
            out['series'] = [ser.get('name') for ser in spec.get('series', [])]
            if spec.get('series'):
                out['categories'] = spec['series'][0].get('labels', [])
    if s.get('table'):
        out['table_headings'] = [c.get('header') for c in s['table'].get('schema', [])]
    return out


def summarize_ir(ir):
    return {
        'title':    ir.get('title'),
        'subtitle': ir.get('subtitle'),
        'slides':   [_slide_summary(s) for s in ir.get('slides', [])],
    }


# ── tool schemas (OpenAI function-calling format) ───────────────────────────

def _fn(name, description, properties, required):
    return {
        'type': 'function',
        'function': {
            'name': name,
            'description': description,
            'parameters': {
                'type': 'object',
                'additionalProperties': False,
                'properties': properties,
                'required': required,
            },
        },
    }


def _tools():
    sid = {'type': 'string', 'description': 'slide id from the summary, e.g. "s2"'}
    return [
        _fn('set_slide_title', 'Change a slide title (the header text).',
            {'slide_id': sid, 'new_title': {'type': 'string'}}, ['slide_id', 'new_title']),
        _fn('set_slide_headline', 'Change a slide headline (the summary line above Key Insights).',
            {'slide_id': sid, 'new_headline': {'type': 'string'}}, ['slide_id', 'new_headline']),
        _fn('swap_chart_type',
            'Change the chart type of a slide chart. Only bar/line/pie/column charts can be swapped (not metric cards or heatmaps).',
            {'slide_id': sid, 'new_type': {'type': 'string', 'enum': ['bar', 'column', 'line', 'pie']}},
            ['slide_id', 'new_type']),
        _fn('recolor_chart',
            'Recolor a bar/line/pie chart. Provide one hex color per series, e.g. ["#392BD5", "#FF5043"].',
            {'slide_id': sid, 'colors': {'type': 'array', 'items': {'type': 'string'}}},
            ['slide_id', 'colors']),
        _fn('rename_label',
            'Rename a chart label — a category label, a series name, or a heatmap row/column name.',
            {'slide_id': sid, 'old_label': {'type': 'string'}, 'new_label': {'type': 'string'}},
            ['slide_id', 'old_label', 'new_label']),
        _fn('edit_table_heading', 'Rename a column heading in a slide data table.',
            {'slide_id': sid, 'old_header': {'type': 'string'}, 'new_header': {'type': 'string'}},
            ['slide_id', 'old_header', 'new_header']),
        _fn('add_slide', 'Add a new text slide (title + optional headline + optional bullet insights).',
            {'after_slide_id': {'type': 'string', 'description': 'insert after this slide id; omit to append at the end'},
             'title': {'type': 'string'},
             'headline': {'type': 'string'},
             'insights': {'type': 'array', 'items': {'type': 'string'}}},
            ['title']),
        _fn('remove_slide', 'Delete a slide.', {'slide_id': sid}, ['slide_id']),
        _fn('reorder_slides', 'Reorder slides. Provide the full list of slide ids in the desired order.',
            {'order': {'type': 'array', 'items': {'type': 'string'}}}, ['order']),
        _fn('reject_out_of_scope',
            'Report a requested change that is NOT in the allowed scope. Use this instead of guessing.',
            {'request': {'type': 'string', 'description': 'the out-of-scope part of the user request'},
             'reason': {'type': 'string', 'description': 'short reason it is out of scope'}},
            ['request', 'reason']),
    ]


def apply_prompt(ir, prompt, model=None):
    """Interpret `prompt` and apply in-scope edits to `ir` (mutated in place).

    Returns {"ir", "applied": [str], "warnings": [str], "model": str}.
    """
    llm = get_reasoning_llm(temperature=0, model_override=model).bind_tools(_tools())
    model_name = model or (
        settings.GEMINI_MODEL
        if settings.GEMINI_API_KEY
        else settings.AZURE_OPENAI_LLM_DEPLOYMENT_NAME
    )

    user = (
        "Deck summary (JSON):\n"
        + json.dumps(summarize_ir(ir), ensure_ascii=False, indent=2)
        + "\n\nUser request:\n" + prompt
    )

    resp = llm.invoke([
        ("system", SYSTEM_PROMPT),
        ("human", user),
    ])

    applied, warnings = [], []
    tool_calls = resp.tool_calls or []
    for tc in tool_calls:
        name = tc.get('name') or 'unknown'
        args = tc.get('args', {})
        if not isinstance(args, dict):
            try:
                args = json.loads(args or '{}')
            except (TypeError, json.JSONDecodeError):
                warnings.append(f'{name}: could not parse arguments')
                continue
        if not isinstance(args, dict):
            warnings.append(f'{name}: could not parse arguments')
            continue
        if name == 'reject_out_of_scope':
            warnings.append(
                f"Out of scope — {args.get('request', '')}: {args.get('reason', '')}".strip()
            )
            continue
        ok, msg = deck_edits.apply_op(ir, name, args)
        (applied if ok else warnings).append(msg)

    if not applied and not warnings:
        warnings.append('No actionable changes were identified in the request.')

    return {'ir': ir, 'applied': applied, 'warnings': warnings, 'model': model_name}
