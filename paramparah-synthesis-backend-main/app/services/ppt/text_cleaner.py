"""Phase 2 — Text Cleaner: raw AI content → structured slide text."""

import re

_CHART_RE    = re.compile(r':::CHART_WIDGET:::', re.IGNORECASE)
_EXPLORE_RE  = re.compile(r'\*\*You might also want to explore[*:\s]', re.IGNORECASE)
_INSIGHTS_RE = re.compile(r'(#{1,4}\s*Key Insights|\*\*Key Insights)', re.IGNORECASE)
_DIVIDER_RE  = re.compile(r'^---+$')
_HEADING_RE  = re.compile(r'^#{1,4}\s*')
_BOLD_RE     = re.compile(r'\*\*(.+?)\*\*')
_ITALIC_RE   = re.compile(r'(?<![*])_(.+?)_(?![*])')
_CODE_RE     = re.compile(r'`([^`]+)`')
_CITE_RE     = re.compile(r'^\[\d+\]\s*')
_BULLET_RE   = re.compile(r'^[-*]\s+')
_NUMBERED_RE = re.compile(r'^\d+\.\s+')
_DATA_RE     = re.compile(r'Finance Data is available', re.IGNORECASE)


def _strip_markdown(s):
    s = _BOLD_RE.sub(r'\1', s)
    s = _ITALIC_RE.sub(r'\1', s)
    s = _CODE_RE.sub(r'\1', s)
    s = _HEADING_RE.sub('', s)
    s = _CITE_RE.sub('', s)
    return s.strip()


def _extract_bullets(block):
    results = []
    for line in block.split('\n'):
        line = line.strip()
        if _BULLET_RE.match(line) or _NUMBERED_RE.match(line):
            line = _BULLET_RE.sub('', line)
            line = _NUMBERED_RE.sub('', line)
            cleaned = _strip_markdown(line)
            if cleaned:
                results.append(cleaned)
    return results


def clean_content(content):
    text = _CHART_RE.sub('', content).strip()

    explore_m = _EXPLORE_RE.search(text)
    if explore_m:
        explore_block = text[explore_m.start():]
        main_block    = text[:explore_m.start()]
    else:
        explore_block = ''
        main_block    = text

    insights_m = _INSIGHTS_RE.search(main_block)
    if insights_m:
        insights_block = main_block[insights_m.start():]
        headline_block = main_block[:insights_m.start()]
    else:
        insights_block = main_block
        headline_block = ''

    headline = ''
    for line in headline_block.split('\n'):
        line = line.strip()
        if not line:
            continue
        if _DIVIDER_RE.match(line) or line.startswith('#'):
            continue
        if _DATA_RE.search(line):
            continue
        headline = _strip_markdown(line)
        if headline:
            break

    return {
        'headline':        headline,
        'insight_bullets': _extract_bullets(insights_block),
        'explore_bullets': _extract_bullets(explore_block),
    }
