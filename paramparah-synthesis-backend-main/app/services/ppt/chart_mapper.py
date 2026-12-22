"""Phase 3 — Chart Mapper: chart_data JSON → ChartSpec dict."""


def _safe_num(val):
    if val is None or val == '-':
        return 0
    try:
        return float(val)
    except (TypeError, ValueError):
        return 0


def _col_header(accessor, schema):
    for col in (schema or []):
        if col.get('accessor') == accessor:
            return col.get('header', accessor.replace('_', ' '))
    return accessor.replace('_', ' ')


def _any_nonzero(series):
    return any(v != 0 for s in series for v in s['values'])


def _build_heatmap(rows, y_ax_types, schema):
    """Matrix of (row categories × numeric columns) for a heatmap grid."""
    keys = [k for k, t in y_ax_types.items()
            if t in ('currency', 'number', 'percentage')]
    if not keys or not rows:
        return None
    matrix = [[_safe_num(r.get(k)) for k in keys] for r in rows]
    return {
        'chartType': 'heatmap',
        'rows':      [str(r.get('name', '')) for r in rows],
        'cols':      [_col_header(k, schema) for k in keys],
        'colTypes':  [y_ax_types.get(k, 'number') for k in keys],
        'matrix':    matrix,
        'options':   {'hasData': any(v != 0 for row in matrix for v in row)},
    }


def map_chart_data(cd):
    if not cd:
        return None

    # ── metric_card ────────────────────────────────────────────────────────────
    explicit_card  = cd.get('chart_type') == 'metric_card'
    table_data_raw = cd.get('table_data', [])
    implicit_card  = (
        cd.get('layout') == 'vertical'
        and isinstance(table_data_raw, list)
        and len(table_data_raw) <= 6
        and all(isinstance(r.get('value'), (int, float)) for r in table_data_raw)
    )

    if explicit_card or implicit_card:
        metrics = [
            {
                'label':  r.get('metric') or r.get('label', ''),
                'value':  r.get('value'),
                'format': r.get('format', 'number'),
                'unit':   r.get('unit'),
            }
            for r in table_data_raw
            if r.get('value') is not None
        ]
        if not metrics:
            return None
        return {
            'chartType': 'metric_card',
            'metrics':   metrics,
            'options':   {'hasData': any(m['value'] != 0 for m in metrics)},
        }

    layout     = cd.get('layout', 'standard')
    y_ax_types = cd.get('y_axis_types', {})
    schema     = cd.get('table_schema', [])

    # ── vertical layout → horizontal bar ──────────────────────────────────────
    if layout == 'vertical':
        rows = [
            r for r in table_data_raw
            if isinstance(r.get('value'), (int, float))
            and r.get('format') in ('currency', 'number')
        ]
        if not rows:
            return None
        labels     = [r['metric'] for r in rows]
        values     = [r['value'] for r in rows]
        is_currency = any(r['format'] == 'currency' for r in rows)
        series = [{'name': 'Value', 'labels': labels, 'values': values}]
        return {
            'chartType': 'bar',
            'series':    series,
            'options':   {'isHorizontal': True, 'isCurrency': is_currency,
                          'hasData': _any_nonzero(series)},
        }

    # ── standard layout ────────────────────────────────────────────────────────
    rows = cd.get('chart_data', [])
    if not rows:
        return None

    # ── heatmap (matrix of categories × numeric columns) ───────────────────────
    if cd.get('chart_type') == 'heatmap':
        return _build_heatmap(rows, y_ax_types, schema)

    categories = [str(r.get('name', '')) for r in rows]
    currency_keys = [k for k, t in y_ax_types.items() if t == 'currency']
    number_keys   = [k for k, t in y_ax_types.items() if t == 'number']
    bar_keys = currency_keys if currency_keys else number_keys

    # Keep only y_axis_types keys that actually carry data in the rows.
    bar_keys = [k for k in bar_keys if any(_safe_num(r.get(k)) for r in rows)]

    # Fallback: some payloads declare y_axis_types that don't match the row keys
    # (e.g. a breakdown chart whose rows use "Cost"/"Revenue" while y_axis_types
    # says "Amount"). Detect the numeric columns present in the rows instead.
    if not bar_keys:
        seen = []
        for r in rows:
            for k, v in r.items():
                if k != 'name' and isinstance(v, (int, float)) and k not in seen:
                    seen.append(k)
        bar_keys = [k for k in seen if any(_safe_num(r.get(k)) for r in rows)]

    if not bar_keys:
        return None

    is_currency = bool(currency_keys) or any(
        y_ax_types.get(k) == 'currency' for k in bar_keys
    ) or not (currency_keys or number_keys)

    series = [
        {
            'name':   _col_header(key, schema),
            'labels': categories,
            'values': [_safe_num(r.get(key)) for r in rows],
        }
        for key in bar_keys
    ]

    type_map = {
        'bar': 'bar', 'line': 'line', 'pie': 'pie', 'column': 'bar',
        'stacked_bar': 'stacked_bar', 'stacked_column': 'stacked_bar',
    }
    chart_type = type_map.get(cd.get('chart_type', ''), 'bar')

    return {
        'chartType': chart_type,
        'series':    series,
        'options':   {'isHorizontal': False, 'isCurrency': is_currency,
                      'hasData': _any_nonzero(series)},
    }
