"""Scoped, deterministic edit operations applied to a Deck IR.

These are the *only* changes the LLM edit layer is allowed to make. Each
operation validates its own inputs and returns a short human-readable result
string; anything outside this set is refused via `reject_out_of_scope`
(handled in src/llm_editor.py).

In scope:
    - set_slide_title        (titles)
    - set_slide_headline     (headlines)
    - swap_chart_type        (chart type swaps)
    - recolor_chart          (recolor the graphs)
    - rename_label           (change label name)
    - edit_table_heading     (table heading edits)
    - add_slide / remove_slide / reorder_slides
"""

_SERIES_CHART_TYPES = {'bar', 'line', 'pie', 'column'}


def _find_slide(ir, slide_id):
    for s in ir.get('slides', []):
        if s.get('id') == slide_id:
            return s
    return None


class EditError(Exception):
    """Raised when a scoped edit cannot be applied (bad id, wrong slide type…)."""


# ── Text edits ──────────────────────────────────────────────────────────────

def set_slide_title(ir, slide_id, new_title):
    s = _find_slide(ir, slide_id)
    if not s:
        raise EditError(f'no slide "{slide_id}"')
    old, s['title'] = s.get('title'), new_title
    return f'{slide_id}: title "{old}" → "{new_title}"'


def set_slide_headline(ir, slide_id, new_headline):
    s = _find_slide(ir, slide_id)
    if not s:
        raise EditError(f'no slide "{slide_id}"')
    s['headline'] = new_headline
    return f'{slide_id}: headline updated'


# ── Chart edits ─────────────────────────────────────────────────────────────

def swap_chart_type(ir, slide_id, new_type):
    s = _find_slide(ir, slide_id)
    if not s:
        raise EditError(f'no slide "{slide_id}"')
    spec = s.get('visual')
    if not spec:
        raise EditError(f'{slide_id} has no chart to swap')
    if spec.get('chartType') in ('metric_card', 'heatmap'):
        raise EditError(f'{slide_id} is a {spec["chartType"]}, not a swappable chart')
    nt = (new_type or '').lower()
    if nt not in _SERIES_CHART_TYPES:
        raise EditError(f'unsupported chart type "{new_type}"')
    if nt == 'column':
        spec['chartType'] = 'bar'
        spec.setdefault('options', {})['isHorizontal'] = False
    elif nt == 'bar':
        spec['chartType'] = 'bar'
        spec.setdefault('options', {})['isHorizontal'] = True
    else:
        spec['chartType'] = nt
    return f'{slide_id}: chart type → {nt}'


def recolor_chart(ir, slide_id, colors):
    s = _find_slide(ir, slide_id)
    if not s:
        raise EditError(f'no slide "{slide_id}"')
    spec = s.get('visual')
    if not spec:
        raise EditError(f'{slide_id} has no chart to recolor')
    if spec.get('chartType') in ('metric_card', 'heatmap'):
        raise EditError(f'{slide_id} is a {spec["chartType"]}; recolor applies to bar/line/pie')
    if not colors:
        raise EditError('no colors provided')
    spec['colorsOverride'] = [str(c).lstrip('#').upper() for c in colors]
    return f'{slide_id}: recolored ({len(colors)} color(s))'


def rename_label(ir, slide_id, old_label, new_label):
    s = _find_slide(ir, slide_id)
    if not s:
        raise EditError(f'no slide "{slide_id}"')
    spec = s.get('visual')
    if not spec:
        raise EditError(f'{slide_id} has no chart labels')

    hits = 0
    ctype = spec.get('chartType')
    if ctype == 'heatmap':
        for key in ('rows', 'cols'):
            spec[key] = [new_label if v == old_label else v for v in spec.get(key, [])]
            hits += sum(1 for v in spec.get(key, []) if v == new_label)
    elif ctype == 'metric_card':
        for m in spec.get('metrics', []):
            if m.get('label') == old_label:
                m['label'] = new_label
                hits += 1
    else:  # bar / line / pie — series name or category label
        for ser in spec.get('series', []):
            if ser.get('name') == old_label:
                ser['name'] = new_label
                hits += 1
            ser['labels'] = [new_label if v == old_label else v
                             for v in ser.get('labels', [])]
        hits += sum(
            1 for ser in spec.get('series', [])
            for v in ser.get('labels', []) if v == new_label
        )
    if hits == 0:
        raise EditError(f'label "{old_label}" not found on {slide_id}')
    return f'{slide_id}: "{old_label}" → "{new_label}"'


# ── Table edits ─────────────────────────────────────────────────────────────

def edit_table_heading(ir, slide_id, old_header, new_header):
    s = _find_slide(ir, slide_id)
    if not s:
        raise EditError(f'no slide "{slide_id}"')
    table = s.get('table')
    if not table:
        raise EditError(f'{slide_id} has no table')
    hit = False
    for col in table.get('schema', []):
        if col.get('header') == old_header:
            col['header'] = new_header
            hit = True
    if not hit:
        raise EditError(f'heading "{old_header}" not found on {slide_id}')
    return f'{slide_id}: table heading "{old_header}" → "{new_header}"'


# ── Structural edits ────────────────────────────────────────────────────────

def _next_slide_id(ir):
    n = 1
    existing = {s.get('id') for s in ir.get('slides', [])}
    while f's{n}' in existing:
        n += 1
    return f's{n}'


def add_slide(ir, after_slide_id=None, title='New slide', headline='', insights=None):
    slides = ir.setdefault('slides', [])
    new = {
        'id':         _next_slide_id(ir),
        'kind':       'content',
        'title':      title,
        'headline':   headline or '',
        'insights':   list(insights or []),
        'next_steps': [],
        'visual':     None,
        'table':      None,
        'notes':      '',
    }
    if after_slide_id:
        idx = next((i for i, s in enumerate(slides)
                    if s.get('id') == after_slide_id), None)
        if idx is None:
            raise EditError(f'no slide "{after_slide_id}" to insert after')
        slides.insert(idx + 1, new)
    else:
        slides.append(new)
    return f'added slide {new["id"]} ("{title}")'


def remove_slide(ir, slide_id):
    slides = ir.get('slides', [])
    idx = next((i for i, s in enumerate(slides) if s.get('id') == slide_id), None)
    if idx is None:
        raise EditError(f'no slide "{slide_id}"')
    slides.pop(idx)
    return f'removed slide {slide_id}'


def reorder_slides(ir, order):
    slides = ir.get('slides', [])
    by_id = {s.get('id'): s for s in slides}
    unknown = [sid for sid in order if sid not in by_id]
    if unknown:
        raise EditError(f'unknown slide id(s): {", ".join(unknown)}')
    new_order = [by_id[sid] for sid in order]
    # keep any slides the model didn't mention, in their original order
    for s in slides:
        if s.get('id') not in order:
            new_order.append(s)
    ir['slides'] = new_order
    return f'reordered slides → {", ".join(s["id"] for s in new_order)}'


# ── Dispatch ────────────────────────────────────────────────────────────────

_OPS = {
    'set_slide_title':    lambda ir, a: set_slide_title(ir, a['slide_id'], a['new_title']),
    'set_slide_headline': lambda ir, a: set_slide_headline(ir, a['slide_id'], a['new_headline']),
    'swap_chart_type':    lambda ir, a: swap_chart_type(ir, a['slide_id'], a['new_type']),
    'recolor_chart':      lambda ir, a: recolor_chart(ir, a['slide_id'], a.get('colors')),
    'rename_label':       lambda ir, a: rename_label(ir, a['slide_id'], a['old_label'], a['new_label']),
    'edit_table_heading': lambda ir, a: edit_table_heading(ir, a['slide_id'], a['old_header'], a['new_header']),
    'add_slide':          lambda ir, a: add_slide(ir, a.get('after_slide_id'), a.get('title', 'New slide'), a.get('headline', ''), a.get('insights')),
    'remove_slide':       lambda ir, a: remove_slide(ir, a['slide_id']),
    'reorder_slides':     lambda ir, a: reorder_slides(ir, a['order']),
}


def apply_op(ir, name, args):
    """Apply one scoped op. Returns (ok: bool, message: str)."""
    fn = _OPS.get(name)
    if fn is None:
        return False, f'unknown operation "{name}"'
    try:
        return True, fn(ir, args or {})
    except (EditError, KeyError, TypeError) as e:
        return False, f'{name} failed: {e}'


IN_SCOPE_OPS = tuple(_OPS.keys())
