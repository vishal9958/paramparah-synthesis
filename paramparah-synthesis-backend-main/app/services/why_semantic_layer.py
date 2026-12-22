# app/services/why_semantic_layer.py
from typing import TypedDict


# ---------------------------------------------------------------------------
# API-driven formatting (semantic intelligence layer)
# ---------------------------------------------------------------------------

def _dedupe_terms_by_name(terms: list[dict]) -> list[dict]:
    """
    Removes duplicate terms by term name (case-insensitive), keeping the
    first occurrence. Only keeps active terms.
    """
    seen: set[str] = set()
    unique: list[dict] = []
    for t in terms:
        if t.get("is_active") is False:
            continue
        key = (t.get("term") or "").strip().lower()
        if not key or key in seen:
            continue
        seen.add(key)
        unique.append(t)
    return unique


def _filter_terms(terms: list[dict], categories: tuple[str, ...]) -> list[dict]:
    """Filter deduped terms to the given categories (case-insensitive)."""
    wanted = {c.lower() for c in categories}
    return [
        t for t in _dedupe_terms_by_name(terms)
        if (t.get("category") or "").strip().lower() in wanted
    ]


def format_terms_for_reframe(terms: list[dict]) -> str:
    """
    Formats ontology terms (KPI + Dimension) for the why_reframe prompt.

    Reframe only needs canonical names + synonyms + definitions so it can
    map user language to the correct measure/dimension.
    """
    kpis = _filter_terms(terms, ("KPI",))
    dims = _filter_terms(terms, ("Dimension",))

    lines = ["## AVAILABLE MEASURES (KPIs)\n"]
    for t in kpis:
        lines.append(f"### {t.get('term', '')}")
        synonyms = t.get("synonyms") or []
        if synonyms:
            lines.append(f"**Synonyms:** {', '.join(synonyms)}")
        if t.get("definition"):
            lines.append(f"**Definition:** {t['definition']}")
        lines.append("")

    lines.append("---\n## AVAILABLE DIMENSIONS\n")
    for t in dims:
        lines.append(f"### {t.get('term', '')}")
        synonyms = t.get("synonyms") or []
        if synonyms:
            lines.append(f"**Synonyms:** {', '.join(synonyms)}")
        if t.get("definition"):
            lines.append(f"**Definition:** {t['definition']}")
        lines.append("")

    return "\n".join(lines)


def format_terms_for_planner(terms: list[dict]) -> str:
    """
    Formats ontology terms (KPI + Dimension) for the why_planner prompt.

    Planner needs more detail than reframe: formula, notes (investigation
    hints), and table mappings so it can choose tables per step.
    """
    kpis = _filter_terms(terms, ("KPI",))
    dims = _filter_terms(terms, ("Dimension",))

    def _term_block(t: dict) -> list[str]:
        block = [f"### {t.get('term', '')}"]
        synonyms = t.get("synonyms") or []
        if synonyms:
            block.append(f"**Synonyms:** {', '.join(synonyms)}")
        if t.get("definition"):
            block.append(f"**Definition:** {t['definition']}")
        if t.get("formula"):
            block.append(f"**Formula:** `{t['formula']}`")
        if t.get("notes"):
            block.append(f"**Notes:** {t['notes']}")
        mappings = t.get("table_mappings") or []
        if mappings:
            tables = ", ".join(
                m.get("table_name", "") for m in mappings if m.get("table_name")
            )
            if tables:
                block.append(f"**Tables:** {tables}")
        block.append("")
        return block

    lines = ["## AVAILABLE MEASURES (KPIs)\n"]
    for t in kpis:
        lines.extend(_term_block(t))

    lines.append("---\n## AVAILABLE DIMENSIONS\n")
    for t in dims:
        lines.extend(_term_block(t))

    return "\n".join(lines)


def format_terms_for_conversational(terms: list[dict]) -> str:
    """
    Formats ontology terms (KPI + Dimension) for the conversational_qa
    prompt (build_general_chat_prompt) — definitions, formula questions
    ("How is X calculated?"), and "what can I ask about" capability
    questions all need this.

    Same richness as format_terms_for_planner (definition + formula +
    notes) since this answer is spoken in words, not written as SQL, and
    both need the formula/notes detail — but deliberately omits
    table_mappings, which why_planner needs (it's choosing tables to
    query) but which is raw internal schema (table/column names) that
    should never surface in a user-facing chat answer.
    """
    kpis = _filter_terms(terms, ("KPI",))
    dims = _filter_terms(terms, ("Dimension",))

    def _term_block(t: dict) -> list[str]:
        block = [f"### {t.get('term', '')}"]
        synonyms = t.get("synonyms") or []
        if synonyms:
            block.append(f"**Synonyms:** {', '.join(synonyms)}")
        if t.get("definition"):
            block.append(f"**Definition:** {t['definition']}")
        if t.get("formula"):
            block.append(f"**Formula:** `{t['formula']}`")
        if t.get("notes"):
            block.append(f"**Notes:** {t['notes']}")
        block.append("")
        return block

    lines = ["## AVAILABLE MEASURES (KPIs)\n"]
    for t in kpis:
        lines.extend(_term_block(t))

    lines.append("---\n## AVAILABLE DIMENSIONS\n")
    for t in dims:
        lines.extend(_term_block(t))

    return "\n".join(lines)


def format_kpi_terms_for_synthesis(terms: list[dict]) -> str:
    """
    Formats KPI terms only for the why_synthesizer prompt (replaces the
    local kpi_definitions_*.md files).
    """
    kpis = _filter_terms(terms, ("KPI",))
    lines = ["## KPI DEFINITIONS\n"]
    for t in kpis:
        lines.append(f"### {t.get('term', '')}")
        if t.get("definition"):
            lines.append(f"**Definition:** {t['definition']}")
        if t.get("formula"):
            lines.append(f"**Formula:** `{t['formula']}`")
        lines.append("")
    return "\n".join(lines)


def format_why_rules(rules: list[dict]) -> str:
    """
    Formats why-investigation rules for the why_planner prompt.

    Skips stub/placeholder rows (where rule_name or rule_description == 'string').
    """
    lines = ["## INVESTIGATION RULES\n"]
    n = 0
    for r in rules:
        name = (r.get("rule_name") or "").strip()
        desc = (r.get("rule_description") or "").strip()
        if not name or not desc:
            continue
        if name.lower() == "string" or desc.lower() == "string":
            continue
        n += 1
        lines.append(f"{n}. **{name}** — {desc}")
    if n == 0:
        return ""
    return "\n".join(lines)