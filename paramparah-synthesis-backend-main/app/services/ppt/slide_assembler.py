"""Phase 4 & 5 — Slide Assembler: builds the PPTX using python-pptx."""

import os
import re
import math
from io import BytesIO

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION
from pptx.chart.data import ChartData
from pptx.oxml.ns import qn
from lxml import etree

from app.services.ppt.text_cleaner import clean_content
from app.services.ppt.chart_mapper import map_chart_data

# ── Brand theme ───────────────────────────────────────────────────────────────
def _rgb(hex_str):
    h = hex_str.lstrip('#')
    return RGBColor(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))

DARK_BG    = _rgb('0B0025')
PURPLE     = _rgb('392BD5')
BLUE       = _rgb('0082F3')
BLUE_LIGHT = _rgb('2895F7')
CORAL      = _rgb('FF5043')
WHITE      = _rgb('FFFFFF')
OFF_WHITE  = _rgb('F6F4F1')
BODY_TEXT  = _rgb('190729')
MUTED      = _rgb('758696')
DIVIDER    = _rgb('E8E6E3')

# 30-colour palette so charts with many categories/series get distinct colours.
# (Colour selection wraps via modulo, so more categories than this never crash —
# they just repeat — but 30 covers virtually every real chart.)
CHART_COLORS = [
    '392BD5',  # purple (brand)
    '0082F3',  # blue (brand)
    'FF5043',  # coral (brand)
    'FF8308',  # orange (brand)
    'FFC31E',  # yellow
    '2895F7',  # light blue
    '38D9A9',  # teal
    '7C3AED',  # violet
    'EC4899',  # pink
    '14B8A6',  # teal-green
    '84CC16',  # lime
    'F59E0B',  # amber
    'EF4444',  # red
    '06B6D4',  # cyan
    '8B5CF6',  # medium purple
    '10B981',  # emerald
    'F97316',  # deep orange
    '3B82F6',  # royal blue
    'A855F7',  # magenta-purple
    '22C55E',  # green
    'EAB308',  # gold
    'E11D48',  # rose
    '0EA5E9',  # sky
    'D946EF',  # fuchsia
    '65A30D',  # olive
    'DC2626',  # crimson
    '2563EB',  # indigo blue
    '0D9488',  # dark teal
    'CA8A04',  # dark gold
    '9333EA',  # deep violet
]

SLIDE_W   = 10.0   # inches
SLIDE_H   = 5.625
HDR_H     = 0.60
CONTENT_Y = 0.68

LOGO_PATH   = os.path.join(os.path.dirname(__file__), 'assets', 'Cogitx_PrimaryLogo_White_PNG.png')
LOGO_ASPECT = 1823 / 401   # width / height

# ── XML helpers ───────────────────────────────────────────────────────────────

def _set_bg(slide, hex_color):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = _rgb(hex_color)


def _no_line(shape):
    shape.line.fill.background()


def _set_autofit(tf):
    """Set normAutofit on text frame (shrink text to fit box)."""
    txBody = tf._txBody
    bodyPr = txBody.find(qn('a:bodyPr'))
    if bodyPr is None:
        return
    for tag in [qn('a:noAutofit'), qn('a:spAutoFit'), qn('a:normAutofit')]:
        el = bodyPr.find(tag)
        if el is not None:
            bodyPr.remove(el)
    etree.SubElement(bodyPr, qn('a:normAutofit'))


def _set_word_wrap(tf, wrap=True):
    txBody = tf._txBody
    bodyPr = txBody.find(qn('a:bodyPr'))
    if bodyPr is not None:
        bodyPr.set('wrap', 'square' if wrap else 'none')


def _add_bullet(para):
    """Add a bullet character to a paragraph via XML."""
    pPr = para._p.get_or_add_pPr()
    # Remove buNone if present
    buNone = pPr.find(qn('a:buNone'))
    if buNone is not None:
        pPr.remove(buNone)
    # Set bullet font
    buFont = pPr.find(qn('a:buFont'))
    if buFont is None:
        buFont = etree.SubElement(pPr, qn('a:buFont'))
    buFont.set('typeface', 'Arial')
    # Set bullet char
    buChar = pPr.find(qn('a:buChar'))
    if buChar is None:
        buChar = etree.SubElement(pPr, qn('a:buChar'))
    buChar.set('char', '•')


def _set_rounded_corners(shape, fraction=0.08):
    """Set rounded rectangle corner radius (0.0–0.5 as fraction of shortest side)."""
    val = int(fraction * 100000)
    sp_el = shape._element
    prstGeom = sp_el.spPr.find(qn('a:prstGeom'))
    if prstGeom is None:
        return
    avLst = prstGeom.find(qn('a:avLst'))
    if avLst is None:
        avLst = etree.SubElement(prstGeom, qn('a:avLst'))
    gd = avLst.find(qn('a:gd'))
    if gd is None:
        gd = etree.SubElement(avLst, qn('a:gd'))
    gd.set('name', 'adj')
    gd.set('fmla', f'val {val}')


def _set_bar_gap(chart, pct):
    bar_el = chart._element.chart.plotArea.find(qn('c:barChart'))
    if bar_el is None:
        return
    gapWidth = bar_el.find(qn('c:gapWidth'))
    if gapWidth is None:
        gapWidth = etree.SubElement(bar_el, qn('c:gapWidth'))
    gapWidth.set('val', str(pct))


def _hide_axis_line(axis):
    ax_el = axis._element
    spPr = ax_el.find(qn('c:spPr'))
    if spPr is None:
        spPr = etree.SubElement(ax_el, qn('c:spPr'))
    ln = spPr.find(qn('a:ln'))
    if ln is None:
        ln = etree.SubElement(spPr, qn('a:ln'))
    # Remove any existing fill
    for child in list(ln):
        ln.remove(child)
    etree.SubElement(ln, qn('a:noFill'))


def _style_gridlines(chart, hex_color='EEE9FF', width_pt=0.5):
    plotArea = chart._element.chart.plotArea
    valAx = plotArea.find(qn('c:valAx'))
    if valAx is None:
        return
    mgl = valAx.find(qn('c:majorGridlines'))
    if mgl is None:
        mgl = etree.SubElement(valAx, qn('c:majorGridlines'))
    spPr = mgl.find(qn('c:spPr'))
    if spPr is None:
        spPr = etree.SubElement(mgl, qn('c:spPr'))
    ln = spPr.find(qn('a:ln'))
    if ln is None:
        ln = etree.SubElement(spPr, qn('a:ln'))
    ln.set('w', str(int(width_pt * 12700)))
    solidFill = etree.SubElement(ln, qn('a:solidFill'))
    srgb = etree.SubElement(solidFill, qn('a:srgbClr'))
    srgb.set('val', hex_color)


def _style_chart_area(chart):
    chartSpace = chart._element
    # Chart area (chartSpace level) → white fill, no border
    spPr = chartSpace.find(qn('c:spPr'))
    if spPr is None:
        spPr = etree.SubElement(chartSpace, qn('c:spPr'))
    sf = etree.SubElement(spPr, qn('a:solidFill'))
    etree.SubElement(sf, qn('a:srgbClr')).set('val', 'FFFFFF')
    ln = etree.SubElement(spPr, qn('a:ln'))
    etree.SubElement(ln, qn('a:noFill'))

    # Plot area → very light fill
    plotArea = chartSpace.chart.plotArea
    pspPr = plotArea.find(qn('c:spPr'))
    if pspPr is None:
        pspPr = etree.SubElement(plotArea, qn('c:spPr'))
    sf2 = etree.SubElement(pspPr, qn('a:solidFill'))
    etree.SubElement(sf2, qn('a:srgbClr')).set('val', 'FAFAFE')


def _rotate_cat_labels(chart, degrees):
    plotArea = chart._element.chart.plotArea
    catAx = plotArea.find(qn('c:catAx'))
    if catAx is None:
        return
    txPr = catAx.find(qn('c:txPr'))
    if txPr is None:
        txPr = etree.SubElement(catAx, qn('c:txPr'))
        etree.SubElement(txPr, qn('a:bodyPr'))
        etree.SubElement(txPr, qn('a:lstStyle'))
        p_el = etree.SubElement(txPr, qn('a:p'))
        etree.SubElement(p_el, qn('a:endParaRPr')).set('lang', 'en-US')
    bodyPr = txPr.find(qn('a:bodyPr'))
    if bodyPr is None:
        bodyPr = etree.SubElement(txPr, qn('a:bodyPr'))
    bodyPr.set('rot', str(int(-degrees * 60000)))


def _set_data_label_fmt(chart, num_fmt):
    """Set number format on data labels via XML."""
    dLbls = chart._element.chart.plotArea.find('.//' + qn('c:dLbls'))
    if dLbls is None:
        return
    numFmt_el = dLbls.find(qn('c:numFmt'))
    if numFmt_el is None:
        numFmt_el = etree.SubElement(dLbls, qn('c:numFmt'))
    numFmt_el.set('formatCode', num_fmt)
    numFmt_el.set('sourceLinked', '0')


def _set_axis_num_fmt(axis, num_fmt):
    """Set the number format on an axis via XML.

    python-pptx's ``axis.number_format`` setter does not reliably emit a
    ``<c:numFmt>`` element, which leaves the axis on the General format —
    PowerPoint then renders large values in scientific notation (1E+10).
    We insert the element ourselves, honouring the CT_ValAx element order.
    """
    ax_el = axis._element
    existing = ax_el.find(qn('c:numFmt'))
    if existing is not None:
        ax_el.remove(existing)

    numFmt = ax_el.makeelement(
        qn('c:numFmt'), {'formatCode': num_fmt, 'sourceLinked': '0'})

    # numFmt must precede these siblings in the schema.
    for tag in ('c:majorTickMark', 'c:minorTickMark', 'c:tickLblPos',
                'c:spPr', 'c:txPr', 'c:crossAx'):
        anchor = ax_el.find(qn(tag))
        if anchor is not None:
            anchor.addprevious(numFmt)
            return
    ax_el.append(numFmt)


# ── Number formatting ─────────────────────────────────────────────────────────

def format_inr(val):
    try:
        n = float(val)
    except (TypeError, ValueError):
        return '-'
    a = abs(n)
    if a >= 1e9:  return f'₹{n/1e9:.1f} B'
    if a >= 1e7:  return f'₹{n/1e7:.1f} Cr'
    if a >= 1e5:  return f'₹{n/1e5:.1f} L'
    return f'₹{n:,.0f}'


def _format_cell(val, col_type):
    if val is None or val == '-':
        return '-'
    if col_type == 'currency':
        return format_inr(val)
    if col_type == 'percentage':
        return f'{float(val):.1f}%' if isinstance(val, (int, float)) else str(val)
    if isinstance(val, (int, float)):
        return f'{val:,.0f}'
    return str(val)


def _clean_bullet_text(text):
    def _fmt_inr_match(m):
        try:
            v = float(m.group(1).replace(',', ''))
            return format_inr(v)
        except (ValueError, TypeError):
            return m.group(0)

    text = re.sub(r'(\d[\d,]*\.?\d*)\s*\(₹\)', _fmt_inr_match, text)
    text = re.sub(r'₹\s*(\d[\d,]*\.?\d*)',
                  lambda m: _fmt_inr_match(type('M', (), {'group': lambda self, n: m.group(1) if n == 1 else m.group(0)})()),
                  text)
    return text


def _camel_words(s):
    s = re.sub(r'([A-Z])([A-Z][a-z])', r'\1 \2', s)
    s = re.sub(r'([a-z\d])([A-Z])', r'\1 \2', s)
    return s.strip()


def _estimate_lines(text, width_in, font_pt, margin_in=0.04):
    """Estimate how many wrapped lines `text` needs in a box of `width_in`.

    Uses a conservative Calibri average character advance (~0.50 em) so the
    result tends to over- rather than under-estimate — better to reserve a
    little extra vertical space than to let text overflow onto what's below.
    """
    if not text:
        return 0
    usable = max(width_in - 2 * margin_in, 0.5)
    # 0.55 em advance (rather than the true ~0.50) plus the word-wrap slack
    # below biases the estimate upward, so long headlines get a little extra
    # room instead of colliding with "Key Insights".
    char_w = (font_pt / 72.0) * 0.55
    cpl = max(int(usable / char_w), 8)
    lines = 0
    for para in text.split('\n'):
        # +0.15 line of slack per paragraph for words that can't split at cpl
        lines += max(1, math.ceil((len(para) + 0.15 * cpl) / cpl)) if para else 1
    return max(1, lines)


# ── Text helpers ──────────────────────────────────────────────────────────────

def _add_text(slide, text, x, y, w, h, *,
              font='Calibri', size=11, bold=False, italic=False,
              color=BODY_TEXT, align=PP_ALIGN.LEFT, valign=MSO_ANCHOR.TOP,
              wrap=True, autofit=False, margin_in=0.04):
    txb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf  = txb.text_frame
    tf.word_wrap = wrap
    tf.vertical_anchor = valign
    m = Inches(margin_in)
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = m

    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.name  = font
    run.font.size  = Pt(size)
    run.font.bold  = bold
    run.font.italic = italic
    run.font.color.rgb = color
    if autofit:
        _set_autofit(tf)
    return txb


def _add_bullets(slide, items, x, y, w, h, *,
                 font='Calibri', size=9, color=BODY_TEXT,
                 italic=False, autofit=True, space_after=0, valign=MSO_ANCHOR.TOP):
    if not items:
        return
    txb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf  = txb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = valign
    tf.margin_left  = Inches(0.04)
    tf.margin_right = Inches(0.04)
    tf.margin_top   = Inches(0.02)
    tf.margin_bottom = Inches(0.02)

    for i, text in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = PP_ALIGN.LEFT
        if space_after:
            p.space_after = Pt(space_after)
        run = p.add_run()
        run.text = text
        run.font.name   = font
        run.font.size   = Pt(size)
        run.font.color.rgb = color
        run.font.italic = italic
        _add_bullet(p)

    if autofit:
        _set_autofit(tf)


def _add_rect(slide, x, y, w, h, fill_hex, line_hex=None, line_width=0):
    from pptx.enum.shapes import MSO_SHAPE_TYPE
    shape = slide.shapes.add_shape(1, Inches(x), Inches(y), Inches(w), Inches(h))
    shape.fill.solid()
    shape.fill.fore_color.rgb = _rgb(fill_hex)
    if line_hex and line_width > 0:
        shape.line.color.rgb = _rgb(line_hex)
        shape.line.width = Pt(line_width)
    else:
        shape.line.fill.background()
    return shape


def _add_rounded_rect(slide, x, y, w, h, fill_hex, line_hex=None,
                      line_width=0.75, radius=0.08):
    from pptx.enum.shapes import MSO_SHAPE_TYPE
    shape = slide.shapes.add_shape(5, Inches(x), Inches(y), Inches(w), Inches(h))
    shape.fill.solid()
    shape.fill.fore_color.rgb = _rgb(fill_hex)
    if line_hex and line_width > 0:
        shape.line.color.rgb = _rgb(line_hex)
        shape.line.width = Pt(line_width)
    else:
        shape.line.fill.background()
    _set_rounded_corners(shape, radius)
    return shape


# ── Logo ──────────────────────────────────────────────────────────────────────

_logo_bytes = None

def _get_logo():
    global _logo_bytes
    if _logo_bytes is None:
        path = os.path.abspath(LOGO_PATH)
        if os.path.exists(path):
            with open(path, 'rb') as f:
                _logo_bytes = f.read()
        else:
            _logo_bytes = False
    return _logo_bytes


def _add_logo(slide, strip_h=HDR_H, logo_h=0.36, right_margin=0.18, y_top=0):
    logo = _get_logo()
    if not logo:
        return
    logo_w = logo_h * LOGO_ASPECT
    x = SLIDE_W - logo_w - right_margin
    y = y_top + (strip_h - logo_h) / 2
    slide.shapes.add_picture(BytesIO(logo), Inches(x), Inches(y),
                             Inches(logo_w), Inches(logo_h))
    return logo_w


# ── Header ────────────────────────────────────────────────────────────────────

def _add_content_header(slide, title):
    # Dark strip
    _add_rect(slide, 0, 0, SLIDE_W, HDR_H, '0B0025')

    logo_h = 0.36
    logo_w = logo_h * LOGO_ASPECT
    right_margin = 0.18
    logo_x = SLIDE_W - logo_w - right_margin

    _add_logo(slide, HDR_H, logo_h, right_margin, 0)

    txb = slide.shapes.add_textbox(
        Inches(0.28), Inches(0), Inches(logo_x - 0.28 - 0.10), Inches(HDR_H))
    tf = txb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = Inches(0)
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.LEFT
    run = p.add_run()
    run.text = title
    run.font.name  = 'Calibri'
    run.font.size  = Pt(13)
    run.font.bold  = True
    run.font.color.rgb = WHITE
    _set_autofit(tf)


# ── Chart preprocessing ───────────────────────────────────────────────────────

def _prepare_chart_data(spec):
    series      = spec['series']
    is_horiz    = spec['options']['isHorizontal']

    all_vals = [abs(float(v or 0)) for s in series for v in s['values']]
    pos_vals = [v for v in all_vals if v > 0]
    max_val  = max(pos_vals, default=1)

    # Real values are stored in the embedded workbook; the scale is applied
    # purely as a display *number format*, so the chart data and axis stay the
    # true figures (editable in PowerPoint) while labels read "31.0B" etc.
    #
    # PowerPoint number formats can only scale by powers of 1000 (each trailing
    # comma divides the displayed value by 1000), so we use K/M/B/T — Indian
    # units (Lakh 1e5 / Crore 1e7) can't be expressed this way on real values.
    if   max_val >= 1e12:   commas, suffix = ',,,,', 'T'
    elif max_val >= 1e9:    commas, suffix = ',,,',  'B'
    elif max_val >= 1e6:    commas, suffix = ',,',   'M'
    elif max_val >= 1e3:    commas, suffix = ',',    'K'
    else:                   commas, suffix = '',     ''

    num_fmt = f'#,##0.0{commas}"{suffix}"' if suffix else '#,##0'

    n = len(series[0]['labels'])
    idx = list(range(n))

    # A line, or a chart whose spec says so (a time axis from a visual snapshot), keeps its order: the categories are
    # points in time, not a ranking. Gaps (None) stay gaps there instead of becoming zeros.
    keep_order = spec['options'].get('keepOrder', False) or spec.get('chartType') == 'line'

    if is_horiz:
        idx = [i for i in idx if any(float(s['values'][i] or 0) != 0 for s in series)]

    if not keep_order:
        idx.sort(key=lambda i: max(float(s['values'][i] or 0) for s in series), reverse=True)

        if is_horiz:
            idx.reverse()

    processed = [
        {
            'name':   _camel_words(s['name']),
            'labels': [_camel_words(s['labels'][i]) for i in idx],
            'values': [None if (keep_order and s['values'][i] is None) else round(float(s['values'][i] or 0), 2) for i in idx],
        }
        for s in series
    ]

    return processed, num_fmt


# ── Metric cards ──────────────────────────────────────────────────────────────

def _render_metric_cards(slide, metrics, x, y, w, h):
    n    = len(metrics)
    cols = n if n <= 3 else (3 if n <= 6 else min(n, 4))
    rows = math.ceil(n / cols)
    GAP  = 0.18

    MAX_CARD_W = 2.10
    MAX_CARD_H = 1.55
    card_w = min((w - GAP * (cols - 1)) / cols, MAX_CARD_W)
    card_h = min((h - GAP * (rows - 1)) / rows, MAX_CARD_H)

    grid_w  = cols * card_w + (cols - 1) * GAP
    grid_h  = rows * card_h + (rows - 1) * GAP
    start_x = x + (w - grid_w) / 2
    start_y = y + (h - grid_h) / 2

    # Background panel
    PAD = 0.22
    _add_rounded_rect(slide, start_x - PAD, start_y - PAD,
                      grid_w + PAD * 2, grid_h + PAD * 2,
                      'F3F0FF', 'E4DFFA', 0.75, 0.14)

    for idx, m in enumerate(metrics):
        col = idx % cols
        row = idx // cols
        cx  = start_x + col * (card_w + GAP)
        cy  = start_y + row * (card_h + GAP)

        ACCENT_H = 0.055

        # White card
        _add_rounded_rect(slide, cx, cy, card_w, card_h, 'FFFFFF', 'DDD8F5', 0.75, 0.08)

        # Purple accent bar
        _add_rect(slide, cx + 0.001, cy + 0.001, card_w - 0.002, ACCENT_H, '392BD5')

        # Format value
        fmt = m.get('format', 'number')
        val = m.get('value')
        if fmt == 'currency':
            display = format_inr(val)
        elif fmt == 'percentage':
            display = f'{float(val):.1f}%' if isinstance(val, (int, float)) else str(val)
        elif isinstance(val, (int, float)):
            display = f'{val:,.2f}'.rstrip('0').rstrip('.')
        else:
            display = str(val) if val is not None else '—'
        if m.get('unit'):
            display += ' ' + m['unit']

        # Label
        _add_text(slide, m['label'],
                  cx + 0.10, cy + ACCENT_H + 0.10, card_w - 0.20, 0.32,
                  size=8.5, color=MUTED, align=PP_ALIGN.CENTER,
                  valign=MSO_ANCHOR.TOP, wrap=True)

        # Value
        _add_text(slide, display,
                  cx + 0.08, cy + ACCENT_H + 0.40, card_w - 0.16, card_h - ACCENT_H - 0.50,
                  size=22, bold=True, color=PURPLE,
                  align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE,
                  autofit=True)


# ── Heatmap ─────────────────────────────────────────────────────────────────

def _blend_hex(lo_rgb, hi_rgb, t):
    t = 0.0 if t < 0 else (1.0 if t > 1 else t)
    return '%02X%02X%02X' % tuple(
        int(round(lo + (hi - lo) * t)) for lo, hi in zip(lo_rgb, hi_rgb)
    )


def _fmt_heat(v, col_type):
    if col_type == 'currency':
        return format_inr(v)
    if col_type == 'percentage':
        return f'{v:.1f}%'
    return f'{v:,.0f}'


def _render_heatmap(slide, spec, x, y, w, h):
    """Grid of colour-graded cells; intensity is normalised per column so each
    column's own high/low reads clearly regardless of differing scales."""
    rows      = spec['rows']
    cols      = spec['cols']
    matrix    = spec['matrix']
    col_types = spec.get('colTypes', ['number'] * len(cols))

    n_cols = len(cols)
    if n_cols == 0 or not rows:
        return

    LOW  = (0xF3, 0xF0, 0xFF)   # F3F0FF — light lavender
    HIGH = (0x39, 0x2B, 0xD5)   # 392BD5 — brand purple

    ROW_LBL_W = min(1.55, w * 0.30)
    COL_LBL_H = 0.34
    grid_x = x + ROW_LBL_W
    grid_y = y + COL_LBL_H
    grid_w = w - ROW_LBL_W
    grid_h = h - COL_LBL_H

    # Fit as many rows as we can at a legible cell height.
    MIN_CELL_H = 0.20
    max_rows   = max(1, int(grid_h / MIN_CELL_H))
    n_rows     = min(len(rows), max_rows)
    rows       = rows[:n_rows]
    matrix     = matrix[:n_rows]

    cell_w = grid_w / n_cols
    cell_h = grid_h / n_rows

    # Per-column min/max for normalisation.
    col_min, col_max = [], []
    for j in range(n_cols):
        vals = [matrix[i][j] for i in range(n_rows)]
        col_min.append(min(vals))
        col_max.append(max(vals))

    # Column headers.
    for j, ch in enumerate(cols):
        _add_text(slide, _camel_words(str(ch)),
                  grid_x + j * cell_w, y, cell_w, COL_LBL_H,
                  size=7.5, bold=True, color=MUTED,
                  align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, wrap=True)

    # Row labels + cells.
    for i in range(n_rows):
        _add_text(slide, _camel_words(str(rows[i])),
                  x, grid_y + i * cell_h, ROW_LBL_W - 0.04, cell_h,
                  size=7.5, color=BODY_TEXT,
                  align=PP_ALIGN.LEFT, valign=MSO_ANCHOR.MIDDLE, wrap=True)
        for j in range(n_cols):
            v    = matrix[i][j]
            span = col_max[j] - col_min[j]
            t    = (v - col_min[j]) / span if span else 0.0
            fill = _blend_hex(LOW, HIGH, t)
            cx   = grid_x + j * cell_w
            cy   = grid_y + i * cell_h
            _add_rect(slide, cx + 0.01, cy + 0.01,
                      cell_w - 0.02, cell_h - 0.02, fill, 'FFFFFF', 0.5)
            _add_text(slide, _fmt_heat(v, col_types[j]),
                      cx, cy, cell_w, cell_h,
                      size=7, bold=t > 0.55,
                      color=WHITE if t > 0.55 else BODY_TEXT,
                      align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)


# ── Native chart ──────────────────────────────────────────────────────────────

def _style_pie(chart, colors):
    """A pie has one series — colour each *slice* (point), show a legend of
    category names, and label slices with their percentage."""
    # Legend of category names on the right.
    chart.has_legend = True
    chart.legend.position = XL_LEGEND_POSITION.RIGHT
    chart.legend.include_in_layout = False
    chart.legend.font.size = Pt(9)
    chart.legend.font.color.rgb = MUTED

    plot = chart.plots[0]
    try:
        plot.vary_by_categories = True
    except Exception:
        pass

    # Per-slice colours with thin white separators.
    series = chart.series[0]
    for i, pt in enumerate(series.points):
        pt.format.fill.solid()
        pt.format.fill.fore_color.rgb = _rgb(colors[i % len(colors)])
        try:
            pt.format.line.color.rgb = WHITE
            pt.format.line.width = Pt(1.25)
        except Exception:
            pass

    # Percentage data labels on the slices.
    try:
        plot.has_data_labels = True
        dl = plot.data_labels
        dl.number_format = '0.0%'
        dl.number_format_is_linked = False
        dl.show_percentage = True
        dl.show_value = False
        dl.show_category_name = False
        dl.show_legend_key = False
        dl.font.size = Pt(9)
        dl.font.color.rgb = WHITE
        try:
            dl.position = XL_LABEL_POSITION.INSIDE_END
        except Exception:
            pass
    except Exception:
        pass


def _render_chart(slide, spec, x, y, w, h):
    processed, num_fmt = _prepare_chart_data(spec)
    is_horiz = spec['options']['isHorizontal']
    n_ser    = len(processed)
    n_cat    = len(processed[0]['labels'])

    chart_type_str = spec.get('chartType', 'bar')
    is_stacked = chart_type_str == 'stacked_bar'
    if chart_type_str == 'line':
        xl_type = XL_CHART_TYPE.LINE
    elif chart_type_str == 'pie':
        xl_type = XL_CHART_TYPE.PIE
    elif is_stacked:
        xl_type = XL_CHART_TYPE.BAR_STACKED if is_horiz else XL_CHART_TYPE.COLUMN_STACKED
    elif is_horiz:
        xl_type = XL_CHART_TYPE.BAR_CLUSTERED
    else:
        xl_type = XL_CHART_TYPE.COLUMN_CLUSTERED

    cd = ChartData()
    cd.categories = processed[0]['labels']
    for s in processed:
        cd.add_series(s['name'], s['values'])

    graphic_frame = slide.shapes.add_chart(
        xl_type,
        Inches(x), Inches(y), Inches(w), Inches(h),
        cd
    )
    chart = graphic_frame.chart

    # Title off
    chart.has_title = False

    # Style chart/plot area
    _style_chart_area(chart)

    # Colours — an LLM "recolor" edit sets spec['colorsOverride'].
    override = [c.lstrip('#') for c in (spec.get('colorsOverride') or [])]

    # ── Pie: colour per slice, legend + percentage labels, no axes ──────────
    if chart_type_str == 'pie':
        pie_colors = override if override else CHART_COLORS
        _style_pie(chart, pie_colors)
        return

    # Legend
    chart.has_legend = n_ser > 1
    if n_ser > 1:
        chart.legend.position = XL_LEGEND_POSITION.TOP
        chart.legend.include_in_layout = False
        chart.legend.font.size = Pt(9)
        chart.legend.font.color.rgb = MUTED

    # Series colors
    if override:
        colors = override
    else:
        colors = [CHART_COLORS[0]] * n_ser if n_ser == 1 else CHART_COLORS
    for i, series in enumerate(chart.series):
        if chart_type_str == 'line':
            series.format.line.color.rgb = _rgb(colors[i % len(colors)])
            series.format.line.width = Pt(2.25)
            series.smooth = False
            continue
        series.format.fill.solid()
        series.format.fill.fore_color.rgb = _rgb(colors[i % len(colors)])
        series.format.line.fill.background()

    # Gridlines & axis lines
    _style_gridlines(chart)
    try:
        _hide_axis_line(chart.category_axis)
        _hide_axis_line(chart.value_axis)
    except Exception:
        pass

    # Category axis labels
    try:
        cat_lbl_size = 8.5 if is_horiz else (7 if n_cat > 8 else 8)
        chart.category_axis.tick_labels.font.size = Pt(cat_lbl_size)
        chart.category_axis.tick_labels.font.color.rgb = _rgb('1E293B')
        chart.category_axis.has_major_gridlines = False
        if not is_horiz and n_cat > 7:
            _rotate_cat_labels(chart, 45)
    except Exception:
        pass

    # Value axis labels
    try:
        chart.value_axis.tick_labels.font.size = Pt(8)
        chart.value_axis.tick_labels.font.color.rgb = MUTED
        # Set via XML — python-pptx's number_format setter is unreliable here
        # and leaves the axis on General format (scientific notation).
        _set_axis_num_fmt(chart.value_axis, num_fmt)
    except Exception:
        pass

    # Bar gap width
    if xl_type in (XL_CHART_TYPE.BAR_CLUSTERED, XL_CHART_TYPE.COLUMN_CLUSTERED):
        _set_bar_gap(chart, 60 if is_horiz else 80)

    # Stacked: full overlap so segments stack, snug gap.
    if is_stacked:
        try:
            plot = chart.plots[0]
            plot.overlap = 100
            plot.gap_width = 60
        except Exception:
            pass

    # Data labels (single series only)
    if n_ser == 1 and (is_horiz or n_cat <= 7) and chart_type_str != 'pie':
        try:
            plot = chart.plots[0]
            plot.has_data_labels = True
            dl = plot.data_labels
            dl.font.size = Pt(7.5)
            dl.font.color.rgb = _rgb('1E293B')
            dl.number_format = num_fmt
            dl.number_format_is_linked = False
        except Exception:
            pass


# ── Appendix table ────────────────────────────────────────────────────────────

def _render_table_slide(prs, title, schema, table_data):
    if not table_data or not schema:
        return

    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _set_bg(slide, 'F6F4F1')

    _add_content_header(slide, (title or 'Data Table')[:100])

    n_cols = len(schema)
    col_w  = (SLIDE_W - 0.56) / n_cols
    row_h  = 0.255
    max_rows = int((SLIDE_H - CONTENT_Y - 0.05) / row_h)
    data_rows = table_data[:max_rows - 1]

    tbl = slide.shapes.add_table(
        len(data_rows) + 1, n_cols,
        Inches(0.28), Inches(CONTENT_Y),
        Inches(SLIDE_W - 0.56), Inches((len(data_rows) + 1) * row_h)
    ).table

    for c, col in enumerate(schema):
        tbl.columns[c].width = Inches(col_w)

    # Header row
    for c, col in enumerate(schema):
        cell = tbl.cell(0, c)
        cell.text = col.get('header', col.get('accessor', ''))
        cell.fill.solid()
        cell.fill.fore_color.rgb = PURPLE
        p = cell.text_frame.paragraphs[0]
        p.alignment = PP_ALIGN.CENTER
        run = p.runs[0] if p.runs else p.add_run()
        run.font.bold = True
        run.font.size = Pt(8.5)
        run.font.color.rgb = WHITE

    # Data rows
    for r, row_data in enumerate(data_rows):
        bg = 'FFFFFF' if r % 2 == 0 else 'F0EEFF'
        for c, col in enumerate(schema):
            cell = tbl.cell(r + 1, c)
            cell.text = _format_cell(row_data.get(col.get('accessor', '')), col.get('type', ''))
            cell.fill.solid()
            cell.fill.fore_color.rgb = _rgb(bg)
            p = cell.text_frame.paragraphs[0]
            col_type = col.get('type', 'string')
            p.alignment = PP_ALIGN.LEFT if col_type == 'string' else PP_ALIGN.RIGHT
            run = p.runs[0] if p.runs else p.add_run()
            run.font.size = Pt(8)
            run.font.color.rgb = BODY_TEXT


# ── Slide builders ────────────────────────────────────────────────────────────

def _render_empty_state(slide, x, y, w, h,
                        title='No chart data for this view',
                        sub='The details are in the insights on the right.'):
    """A tidy centred card instead of tiny floating 'No data' text."""
    cw = min(w * 0.82, 3.6)
    ch = 1.15
    cx = x + (w - cw) / 2
    cy = y + (h - ch) / 2
    _add_rounded_rect(slide, cx, cy, cw, ch, 'F3F0FF', 'E4DFFA', 1.0, 0.14)
    _add_text(slide, title, cx + 0.12, cy + 0.24, cw - 0.24, 0.42,
              size=12, bold=True, color=MUTED,
              align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, wrap=True)
    _add_text(slide, sub, cx + 0.12, cy + 0.62, cw - 0.24, 0.42,
              size=9, color=_rgb('9990EB'),
              align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, wrap=True)


def _add_title_slide(prs, title, subtitle):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _set_bg(slide, '0B0025')

    logo = _get_logo()
    if logo:
        logo_h = 0.68
        logo_w = logo_h * LOGO_ASPECT
        slide.shapes.add_picture(BytesIO(logo),
                                 Inches((SLIDE_W - logo_w) / 2), Inches(1.1),
                                 Inches(logo_w), Inches(logo_h))

    _add_text(slide, title,
              0.8, 2.15, 8.4, 1.0,
              size=30, bold=True, color=WHITE,
              align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)

    _add_text(slide, subtitle,
              0.8, 3.3, 8.4, 0.65,
              size=17, color=BLUE_LIGHT,
              align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)


def _render_content_slide(prs, s):
    """Render one content slide from an IR slide dict (see src/deck_ir.py)."""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _set_bg(slide, 'FFFFFF')

    slide_title     = s.get('title') or 'Insight'
    headline        = s.get('headline') or ''
    insight_bullets = s.get('insights') or []
    explore_bullets = s.get('next_steps') or []
    summary         = s.get('notes') or ''
    spec            = s.get('visual')

    _add_content_header(slide, slide_title)

    has_chart = spec is not None
    CHART_X = 0.28
    CHART_Y = CONTENT_Y
    CHART_W = 5.62
    CHART_H = SLIDE_H - CONTENT_Y - 0.08
    TEXT_X  = 6.07 if has_chart else 0.38
    TEXT_W  = 3.65 if has_chart else 9.24

    # ── Chart zone ──────────────────────────────────────────────────────────
    if has_chart:
        has_real     = bool(spec and spec.get('options', {}).get('hasData'))

        if has_real and spec['chartType'] == 'metric_card':
            _render_metric_cards(slide, spec['metrics'], CHART_X, CHART_Y, CHART_W, CHART_H)
        elif has_real and spec['chartType'] == 'heatmap':
            try:
                _render_heatmap(slide, spec, CHART_X, CHART_Y, CHART_W, CHART_H)
            except Exception as e:
                _add_text(slide, f'Heatmap error: {e}',
                          CHART_X, CHART_Y + CHART_H / 2 - 0.2, CHART_W, 0.4,
                          size=9, color=MUTED, align=PP_ALIGN.CENTER)
        elif has_real:
            try:
                _render_chart(slide, spec, CHART_X, CHART_Y, CHART_W, CHART_H)
            except Exception as e:
                _add_text(slide, f'Chart error: {e}',
                          CHART_X, CHART_Y + CHART_H / 2 - 0.2, CHART_W, 0.4,
                          size=9, color=MUTED, align=PP_ALIGN.CENTER)
        else:
            _render_empty_state(slide, CHART_X, CHART_Y, CHART_W, CHART_H)

    # ── Text column ─────────────────────────────────────────────────────────
    # Chart slides: small type in the narrow right column, top-aligned.
    # Text-only slides: larger type, generous bullet spacing, vertically centred
    # so the content doesn't sit stranded at the top with a big empty bottom.
    if has_chart:
        HL_SIZE, KI_SIZE, KI_H, INS_SIZE, NS_SIZE, EX_SIZE, INS_GAP = 9, 10, 0.26, 9, 9, 8.5, 0
    else:
        HL_SIZE, KI_SIZE, KI_H, INS_SIZE, NS_SIZE, EX_SIZE, INS_GAP = 13, 16, 0.42, 13, 12, 11, 7

    ins_clean = [_clean_bullet_text(b) for b in insight_bullets]
    exp_clean = [_clean_bullet_text(b) for b in explore_bullets[:3]]

    HL_H = min(_estimate_lines(headline, TEXT_W, HL_SIZE) * (HL_SIZE / 72 * 1.35) + 0.06,
               1.60) if headline else 0.0
    NS_HEAD_H = 0.24 if has_chart else 0.34

    if has_chart:
        # Top-aligned; bullets fill the space down to a reserved bottom block.
        HL_Y  = CONTENT_Y
        KI_Y  = HL_Y + HL_H + (0.14 if headline else 0.0)
        BUL_Y = KI_Y + KI_H + 0.08
        EX_RESERVE = 0.24 + 0.06 + 0.90
        BUL_H = max(SLIDE_H - 0.12 - EX_RESERVE - BUL_Y, 0.60)
        NS_Y  = BUL_Y + BUL_H + 0.10
        EX_Y  = NS_Y + NS_HEAD_H + 0.06
        EX_H  = max(SLIDE_H - EX_Y - 0.12, 0.30)
    else:
        # Natural heights, then vertically centre the whole block.
        def _block_h(items, size):
            lh = size / 72 * 1.30
            return sum(max(1, _estimate_lines(b, TEXT_W, size)) for b in items) * lh \
                + len(items) * (INS_GAP / 72)
        ins_h = _block_h(ins_clean, INS_SIZE) + 0.06 if ins_clean else 0.0
        exp_h = _block_h(exp_clean, EX_SIZE) + 0.06 if exp_clean else 0.0
        gap_hl = 0.16 if headline else 0.0
        gap_ns = 0.34 if exp_clean else 0.0
        total = (HL_H + gap_hl + (KI_H + 0.06 + ins_h if ins_clean else 0)
                 + gap_ns + (NS_HEAD_H + 0.06 + exp_h if exp_clean else 0))
        avail = SLIDE_H - CONTENT_Y - 0.24
        HL_Y  = CONTENT_Y + max(0.12, (avail - total) / 2)
        KI_Y  = HL_Y + HL_H + gap_hl
        BUL_Y = KI_Y + KI_H + 0.06
        BUL_H = max(ins_h, 0.40)
        NS_Y  = BUL_Y + BUL_H + gap_ns
        EX_Y  = NS_Y + NS_HEAD_H + 0.06
        EX_H  = max(exp_h, 0.30)

    if headline:
        _add_text(slide, headline, TEXT_X, HL_Y, TEXT_W, HL_H,
                  size=HL_SIZE, color=MUTED,
                  align=PP_ALIGN.LEFT, valign=MSO_ANCHOR.TOP,
                  wrap=True, autofit=True)

    if ins_clean:
        _add_text(slide, 'Key Insights', TEXT_X, KI_Y, TEXT_W, KI_H,
                  size=KI_SIZE, bold=True, color=PURPLE, margin_in=0)
        _add_bullets(slide, ins_clean, TEXT_X, BUL_Y, TEXT_W, BUL_H,
                     size=INS_SIZE, color=BODY_TEXT, space_after=INS_GAP)

    if exp_clean and NS_Y < SLIDE_H - 0.4:
        _add_text(slide, 'Next steps', TEXT_X, NS_Y, TEXT_W, NS_HEAD_H,
                  size=NS_SIZE, bold=True, color=MUTED, margin_in=0)
        _add_bullets(slide, exp_clean, TEXT_X, EX_Y, TEXT_W, EX_H,
                     size=EX_SIZE, color=MUTED, italic=True, space_after=INS_GAP)

    # Slide notes
    if summary:
        slide.notes_slide.notes_text_frame.text = summary


def _add_appendix_divider(prs):  # noqa: E302
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _set_bg(slide, '0B0025')

    logo = _get_logo()
    if logo:
        logo_h = 0.5
        logo_w = logo_h * LOGO_ASPECT
        slide.shapes.add_picture(BytesIO(logo),
                                 Inches((SLIDE_W - logo_w) / 2), Inches(1.1),
                                 Inches(logo_w), Inches(logo_h))

    _add_text(slide, 'Appendix — Data Tables',
              0.8, 2.2, 8.4, 1.2,
              size=26, bold=True, color=WHITE,
              align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)


# ── Public API ────────────────────────────────────────────────────────────────

def build_presentation(turns, out_path, opts=None):
    """Build a deck from parsed conversation turns.

    Turns are first converted to a Deck IR (src/deck_ir.py); the deck is then
    rendered from that IR so the initial generation and any later LLM-edited
    re-render share exactly one rendering path.
    """
    from app.services.ppt.deck_ir import build_ir
    ir = build_ir(turns, opts)
    build_presentation_from_ir(ir, out_path)


def build_presentation_from_ir(ir, out_path):
    """Render a deck from a Deck IR dict."""
    prs = Presentation()
    prs.slide_width  = Inches(SLIDE_W)
    prs.slide_height = Inches(SLIDE_H)

    _add_title_slide(prs, ir.get('title', 'Untitled Deck'),
                     ir.get('subtitle', ''))

    slides = ir.get('slides', [])
    for s in slides:
        _render_content_slide(prs, s)

    if ir.get('appendix', True):
        with_table = [s for s in slides if s.get('table')
                      and s['table'].get('data') and s['table'].get('schema')]
        if with_table:
            _add_appendix_divider(prs)
            for s in with_table:
                _render_table_slide(prs, s.get('title'),
                                    s['table']['schema'], s['table']['data'])

    prs.save(out_path)
