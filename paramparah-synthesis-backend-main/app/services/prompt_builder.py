# app/services/prompt_builder.py
import os
from typing import List, Dict

from app.core.config import settings


class PromptBuilderService:
    def __init__(self, prompt_dir: str = None):
        if prompt_dir is None:
            prompt_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "prompts")
        self.base_dir = prompt_dir
        self._cache = {}

    def _load(self, filepath: str) -> str:
        if filepath in self._cache:
            return self._cache[filepath]
        full_path = os.path.join(self.base_dir, filepath)
        try:
            with open(full_path, "r", encoding="utf-8") as f:
                content = f.read().strip()
                self._cache[filepath] = content
                return content
        except FileNotFoundError:
            print(f"⚠️ Warning: Prompt file not found: {filepath}")
            return ""

    def _get_temporal_block(self, context_vars: Dict) -> str:
        raw = self._load("common/temporal_context.md")
        return raw.format(**context_vars)

    def build_period_block(self, time_period: dict, calendar, today) -> str:
        """The SQL prompt's period paragraph (sql_generation/3_modules/time_period.md) with this question's periods in it.
        The file is full of {{tokens}}, so it is filled with str.replace, never .format()."""
        from app.services.period.runtime import period_block
        return period_block(time_period, calendar, today, self._load("sql_generation/3_modules/time_period.md"))

    def _load_with_currency(self, filepath: str) -> str:
        """
        Like _load, but substitutes {{CURRENCY_SYMBOL}} with settings.CURRENCY_SYMBOL.
        A plain string-replace on a distinct double-brace token, not .format() —
        some of these files (why/synthesizer_system.md) already use single-brace
        placeholders for their own purposes (e.g. "[s{id}]" citation markers), and
        .format() would try to resolve those too and crash with KeyError.
        """
        return self._load(filepath).replace("{{CURRENCY_SYMBOL}}", settings.CURRENCY_SYMBOL)

    # ------------------------------------------------------------------
    # Semantic layer pipeline prompts
    # ------------------------------------------------------------------

    def build_query_rewriter_prompt(self, format_instructions: str, context_vars: Dict) -> str:
        """
        Builds the system prompt for the query_rewriter_intent node.

        Injects:
          - Intent classification + rewriting rules (router/query_rewriter_system.md)
          - Current temporal context so relative time labels can be resolved
          - Source hint, when the UI pre-selected structured/unstructured (not "auto")
          - Output format instructions from the Pydantic parser
        """
        system_block = self._load("router/query_rewriter_system.md")
        temporal_block = (
            "## CURRENT TEMPORAL CONTEXT\n"
            "Use this to resolve relative time references in the rewritten question.\n"
            f"- Current date and time: {context_vars.get('current_date_time', '')}\n"
            f"- Current financial year: {context_vars.get('current_financial_year', '')}\n"
            f"- Current financial quarter: {context_vars.get('current_financial_quarter', '')}"
        )
        blocks = [system_block, temporal_block]

        source_type = context_vars.get("source_type")
        document_name = context_vars.get("document_name")

        if source_type in ("structured", "unstructured") or document_name:
            lines = ["## SOURCE HINT"]

            if source_type in ("structured", "unstructured"):
                lines.append(
                    f"The user has pre-selected \"{source_type}\" as the data source for this "
                    "question via the UI. Trust this signal: classify substantive questions as "
                    "`data_query` even if they don't look like a typical database question — the "
                    "UI selection means it will be answered from "
                    + ("documents." if source_type == "unstructured" else "the database.")
                )

            if document_name:
                lines.append(
                    f"The user has also selected a specific document — \"{document_name}\" — "
                    "via the UI as the target of this question. This means requests like "
                    "\"summarize this document\", \"summarize it\", \"what does this doc cover\", "
                    "\"explain this\", or any vague/no-filter request are FULLY ANSWERABLE and must "
                    "be classified as `data_query`, NOT `ambiguous_query` — a specific document is "
                    "already the scope, so there is no missing information and no scope mismatch. "
                    "When rewriting the question, make the document explicit, e.g. rewrite "
                    f"\"summarize this doc\" as \"Summarize the document '{document_name}'\"."
                )

            lines.append(
                "Only override this hint with `conversational_qa`, `ambiguous_query`, or "
                "`diagnostic_why` if the message is clearly non-substantive (greeting, "
                "off-topic, security risk, glossary definition) or an active why-investigation "
                "follow-up."
            )
            blocks.append("\n".join(lines))

        blocks.append(f"## RESPONSE FORMAT\n{format_instructions}")
        return "\n\n".join(blocks)


    def build_chart_prompt(self, format_instructions: str, context_vars: Dict) -> str:
        blocks = [
            self._load("chart_v2/system_role.md"),
            self._load("chart_v2/selection_logic.md"),
            self._load("chart_v2/formatting_rules.md"),
            self._load("chart_v2/aggregation_rules.md"),
        ]
        input_template = self._load("chart_v2/input.md")
        filled_inputs = input_template.format(
            format_instructions=format_instructions,
            question=context_vars.get("question", ""),
            sql_query=context_vars.get("sql_query", "N/A"),
            data_sample=context_vars.get("data_sample", "[]"),
        )
        blocks.append(filled_inputs)
        return "\n\n".join(blocks)

    def build_general_chat_prompt(self, context_vars: Dict, terms_text: str | None = None) -> str:
        blocks = [
            self._load("conversational/system_role.md"),
            self._get_temporal_block(context_vars),
            self._load("conversational/style_guide.md"),
            self._load("conversational/modes/qa_logic.md"),
        ]
        if terms_text:
            blocks.append(
                "## KPI DEFINITIONS\n\n"
                "Use these definitions when a user asks about a KPI, metric, or business term.\n\n"
                + terms_text
            )
        return "\n\n".join(blocks)

    def build_clarification_prompt(self, ambiguity_reason: str, context_vars: Dict) -> str:
        blocks = [
            self._load("conversational/system_role.md"),
            self._get_temporal_block(context_vars),
            self._load("conversational/style_guide.md"),
        ]
        filled_ambiguity = self._load("conversational/modes/ambiguity_logic.md").format(
            ambiguity_reason=ambiguity_reason
        )
        blocks.append(filled_ambiguity)
        return "\n\n".join(blocks)

    def build_error_prompt(self, error_message: str, sql_query: str, context_vars: Dict) -> str:
        blocks = [
            self._load("error_handling/system_role.md"),
            self._get_temporal_block(context_vars),
            self._load("error_handling/troubleshooting_logic.md"),
            self._load("error_handling/prohibitions.md")
        ]
        input_block = f"""
        ---
        ### ⚠️ ERROR CONTEXT
        **Error Message:** {error_message}
        **Executed SQL (Internal Use Only):** {sql_query}
        """
        blocks.append(input_block)
        return "\n\n".join(blocks)

    def build_format_classifier_prompt(self, format_instructions: str) -> str:
        """System prompt for the small classifier that picks how a data answer
        is presented (see response/format_classifier.md and
        app.services.response_format)."""
        return "\n\n".join([
            self._load("response/format_classifier.md"),
            f"## RESPONSE FORMAT\n{format_instructions}",
        ])

    def build_visual_spec_prompt(
        self, *, format_instructions: str, question: str, sql_query: str, profile: str, data_sample: str,
        hint: str = "none", repair: str = "",
    ) -> str:
        """
        The prompt that has the LLM describe what a query result MEANS (app.services.visual.spec.VisualSpec):
        roles, kinds, aggregation, polarity, period groups and the layout. `profile` is computed from the real
        rows (app.services.visual.profile); `repair` is the validation errors of a previous attempt, if any.
        """
        blocks = [
            self._load("visual/system_role.md"),
            self._load("visual/rules.md"),
            self._load("visual/input.md").format(
                question=question or "", hint=hint or "none", sql_query=sql_query or "N/A", profile=profile,
                data_sample=data_sample, repair=repair, format_instructions=format_instructions,
            ),
        ]
        return "\n\n".join(blocks)

    def build_empty_result_prompt(self, sql_query_context: str, current_date_time: str) -> str:
        base_prompt = self._load("response/empty_result.md")
        return base_prompt.format(
            sql_query_context=sql_query_context,
            current_date_time=current_date_time
        )

    def build_empty_document_result_prompt(self, current_date_time: str, document_name: str | None = None) -> str:
        """The document-source counterpart of build_empty_result_prompt: retrieval found no relevant excerpts."""
        base_prompt = self._load("response/empty_document_result.md")
        scope_note = (
            f"The search was limited to the document \"{document_name}\"."
            if document_name
            else "The search covered all of the uploaded documents."
        )
        return base_prompt.format(
            current_date_time=current_date_time,
            scope_note=scope_note,
        )

    def build_opening_summary_prompt(self, sql_query: str, context_vars: Dict, period_text: str | None = None) -> str:
        blocks = [self._load("response/summary_system_role.md")]
        input_template = self._load("response/summary_input.md")
        filled = input_template.format(sql_query=sql_query)
        blocks.append(filled)
        if period_text:
            # The SQL has an exclusive upper bound ("< 19 Oct"); the period is stated here as the user sees it.
            blocks.append(f"**Time period applied (state exactly this range; do not derive it from the SQL):** {period_text}")
        return "\n\n".join(blocks)

    @staticmethod
    def _running_period_rule(context_vars: Dict) -> str:
        """The insights make claims about the numbers, so they must know which
        period is still running - a current month/week/year total is partial
        and must not be read as a decline (the scope-only opening never makes
        such claims, so it does not need this)."""
        today = context_vars.get("current_date_time") or ""
        return (
            f"Today is {today}. A period that contains today (the current day, week, month, quarter or year) "
            "is still running: judge direction on the complete periods only. For the running one say only that "
            "it is 'in progress' / 'so far' - say nothing about how it compares with the others (no 'dip', "
            "'softening', 'below', 'lowest')."
        )

    @classmethod
    def _build_insights_spec_block(cls, plan, context_vars: Dict | None = None) -> str:
        """
        Output spec for the insights call of a dynamic response plan: how deep the
        insights are, how many follow-ups, and the rules that come with showing the
        numbers in a card (follow-ups name things in words; a running period is not
        a decline). Empty for a legacy plan, so its prompt is unchanged.
        """
        if plan is None or plan.is_legacy:
            return ""

        if plan.insights == "full":
            insights_line = "Write the `**Key Insights**` section as described above."
        elif plan.insights == "brief":
            insights_line = (
                "Do NOT write a `**Key Insights**` header or bullets. Write ONE short paragraph of 1-2 "
                "sentences with the single most useful takeaway. Quote figures exactly as they appear in the "
                "rows; do not calculate differences, ratios or percentages. Make only comparisons you can read "
                "straight off the rows (rank, which is higher), and check any 'highest', 'lowest' or 'most' "
                "claim against every row."
            )
        else:
            insights_line = (
                "Do NOT write any insights: no `**Key Insights**` header, no bullets, no commentary paragraph."
            )

        if plan.followups <= 0:
            followups_line = (
                "Do NOT write a follow-up section: no `**You might also want to explore:**` header, no questions."
            )
        else:
            followups_line = (
                f"Write exactly {plan.followups} follow-up question{'s' if plan.followups != 1 else ''} under the "
                "`**You might also want to explore:**` header, following the follow-up rules above."
            )

        lines = [
            "## OUTPUT SPEC FOR THIS ANSWER (overrides the section limits above)",
            f"- Insights: {insights_line}",
            f"- Follow-ups: {followups_line}",
            "- Follow-up questions must not quote figures from the data; refer to them in words "
            "(e.g. 'these top 5', 'this year so far').",
            "- " + cls._running_period_rule(context_vars or {}),
        ]
        return "\n".join(lines)

    def build_insights_prompt(self, user_query: str, sql_results_csv: str,
                               summary_context: str, context_vars: Dict, plan=None) -> str:
        blocks = [
            self._load("response/insights_system_role.md"),
            self._load_with_currency("response/insights_formatting.md"),
        ]
        input_template = self._load("response/insights_input.md")
        filled = input_template.format(
            user_query=user_query,
            sql_results_csv=sql_results_csv,
            summary_context=summary_context
        )
        blocks.append(filled)
        # A dynamic response plan adds an output spec (depth, follow-up count); a legacy plan or none adds nothing,
        # so the prompt is exactly what it was before response formats existed.
        spec_block = self._build_insights_spec_block(plan, context_vars)
        if spec_block:
            blocks.append(spec_block)
        return "\n\n".join(blocks)

    def build_sql_error_correction_prompt(self, failed_sql: str, error_message: str,
                                           schema_text: str, attempt_number: int,
                                           question: str = "") -> str:
        blocks = [self._load("sql_generation/5_correction/sql_error_correction.md")]
        if "{{p" in failed_sql:
            blocks.append(
                "### Time period tokens\n\n"
                "The failed query uses period tokens such as {{p1.start}}, {{p1.next}} and {{p1.end}}. The code replaces "
                "each one with a date before the query runs. Keep every token EXACTLY as written (do not quote, "
                "rename or replace one with a literal date), and keep the same period filter in the corrected query."
            )
        input_block = f"""
---
## ERROR CORRECTION CONTEXT

**Correction attempt:** #{attempt_number}

**Original Question:**
{question}

**Error Message:**
```
{error_message}
```

**Failed SQL Query:**
```sql
{failed_sql}
```

**Available Schema (only these tables and columns exist):**
```
{schema_text}
```

---
Return ONLY the corrected SQL query. No markdown, no explanations.
"""
        blocks.append(input_block)
        return "\n\n".join(blocks)

    # ------------------------------------------------------------------
    # Semantic layer SQL prompt helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _format_schema_block(semantic_schema) -> str:
        """
        Converts the semantic layer schema into a readable markdown block.

        Accepts the NEW format: a list of rich table objects returned directly
        from selected_tables in the API response.

        Each table object shape:
          {
            "full_name": "copilotRLS.some_table",
            "schema_name": "copilotRLS",
            "table_name": "some_table",
            "description": "...",
            "kpi_summary": "...",
            "business_domain": "Finance",
            "row_count": 1234,
            "primary_keys": [],
            "columns": [
              {
                "name": "Col",
                "data_type": "varchar",
                "description": "...",
                "is_primary_key": false,
                "is_foreign_key": false,
                "is_nullable": true
              }, ...
            ]
          }

        Also handles the OLD format (dict of {table_name: [column_dicts]})
        for backward compatibility with the why pipeline.
        """
        if not semantic_schema:
            return "*(No schema available)*"

        parts = []

        # ------------------------------------------------------------------ #
        # NEW format: list of rich table objects                               #
        # ------------------------------------------------------------------ #
        if isinstance(semantic_schema, list):
            for table in semantic_schema:
                full_name = table.get("full_name", table.get("table_name", "Unknown"))
                description = table.get("description", "")
                kpi_summary = table.get("kpi_summary", "")
                business_domain = table.get("business_domain", "")
                row_count = table.get("row_count")
                columns = table.get("columns", [])

                lines = [f"### {full_name}"]

                if business_domain:
                    lines.append(f"**Domain:** {business_domain}")
                if row_count is not None:
                    lines.append(f"**Row count:** {row_count:,}")
                if description:
                    lines.append(f"**Description:** {description}")
                if kpi_summary:
                    lines.append(f"\n**Usage / KPI notes:**\n{kpi_summary}")

                if columns:
                    lines.append("")
                    lines.append("| Column | Type | PK | FK | Nullable | Description |")
                    lines.append("|--------|----- |----|-----|----------|-------------|")
                    for col in columns:
                        name = col.get("name", "")
                        dtype = col.get("data_type", "")
                        pk = "✓" if col.get("is_primary_key") else ""
                        fk = "✓" if col.get("is_foreign_key") else ""
                        nullable = "✓" if col.get("is_nullable") else ""
                        desc = (col.get("description") or "").replace("|", "\\|")
                        lines.append(f"| {name} | {dtype} | {pk} | {fk} | {nullable} | {desc} |")

                parts.append("\n".join(lines))

        # ------------------------------------------------------------------ #
        # OLD format: dict {table_name: [{column_name, data_type, ...}]}      #
        # ------------------------------------------------------------------ #
        elif isinstance(semantic_schema, dict):
            for table_name, columns in semantic_schema.items():
                lines = [f"### {table_name}"]
                lines.append("| Column | Type | Description |")
                lines.append("|--------|------|-------------|")
                for col in columns:
                    name = col.get("column_name", col.get("name", ""))
                    dtype = col.get("data_type", "")
                    desc = (col.get("description") or "").replace("|", "\\|")
                    lines.append(f"| {name} | {dtype} | {desc} |")
                parts.append("\n".join(lines))

        return "\n\n".join(parts)

    @staticmethod
    def _format_matched_terms_block(matched_terms: list) -> str:
        """
        Converts matched_terms list into a readable markdown block.

        Input shape:
          [{"term": "EBITDA", "category": "KPI", "definition": "...",
            "formula": "SUM(...)", "synonyms": [...]}]
        """
        if not matched_terms:
            return "*(No matched terms)*"

        parts = []
        for t in matched_terms:
            term = t.get("term", "")
            category = t.get("category", "")
            definition = t.get("definition", "")
            formula = t.get("formula", "")
            synonyms = t.get("synonyms", [])

            lines = [f"### {term}  *(category: {category})*"]
            lines.append(f"- **Definition:** {definition}")
            if formula:
                lines.append(f"- **SQL Formula:**\n  ```sql\n  {formula}\n  ```")
            if synonyms:
                lines.append(f"- **Also known as:** {', '.join(synonyms)}")
            parts.append("\n".join(lines))

        return "\n\n".join(parts)

    @staticmethod
    def _format_business_rules_block(business_rules: list) -> str:
        """
        Converts business_rules list into always/never sections.

        Input shape:
          [{"rule_type": "always", "rule": "...", "applies_to": [...]}]
        """
        if not business_rules:
            return "*(No business rules)*"

        always_rules = [r for r in business_rules if r.get("rule_type") == "always"]
        never_rules = [r for r in business_rules if r.get("rule_type") == "never"]
        other_rules = [r for r in business_rules if r.get("rule_type") not in ("always", "never")]

        parts = []
        if always_rules:
            lines = ["### ✅ ALWAYS"]
            for r in always_rules:
                tables = ", ".join(r.get("applies_to", []))
                tables_note = f" *(applies to: {tables})*" if tables else ""
                lines.append(f"- {r['rule']}{tables_note}")
            parts.append("\n".join(lines))

        if never_rules:
            lines = ["### 🚫 NEVER"]
            for r in never_rules:
                tables = ", ".join(r.get("applies_to", []))
                tables_note = f" *(applies to: {tables})*" if tables else ""
                lines.append(f"- {r['rule']}{tables_note}")
            parts.append("\n".join(lines))

        if other_rules:
            lines = ["### ℹ️ OTHER"]
            for r in other_rules:
                lines.append(f"- [{r.get('rule_type', '').upper()}] {r['rule']}")
            parts.append("\n".join(lines))

        return "\n\n".join(parts)

    @staticmethod
    def _format_tribal_knowledge_block(tribal_knowledge: list) -> str:
        """
        Converts tribal_knowledge list into a readable markdown block.

        Input shape:
          [{"title": "...", "content": "...", "scope": "global", "time_range": ""}]
        """
        if not tribal_knowledge:
            return "*(No domain knowledge)*"

        parts = []
        for entry in tribal_knowledge:
            title = entry.get("title", "")
            content = entry.get("content", "")
            parts.append(f"### {title}\n{content}")

        return "\n\n".join(parts)

    @staticmethod
    def _format_examples_block(matched_examples: list) -> str:
        """
        Converts matched_examples list into a readable markdown block.

        Input shape:
          [{"natural_language": "...", "sql": "...", "tags": [...]}]
        """
        if not matched_examples:
            return "*(No examples available)*"

        parts = []
        for i, ex in enumerate(matched_examples, start=1):
            question = ex.get("natural_language", "")
            sql = ex.get("sql", "")
            tags = ex.get("tags", [])
            lines = [f"**Example {i}**"]
            if tags:
                lines.append(f"*Tags: {', '.join(tags)}*")
            lines.append(f"Question: {question}")
            lines.append(f"```sql\n{sql}\n```")
            parts.append("\n".join(lines))

        return "\n\n---\n\n".join(parts)

    def build_semantic_sql_prompt(
        self,
        semantic_schema: dict,
        semantic_matched_terms: list,
        semantic_business_rules: list,
        semantic_tribal_knowledge: list,
        semantic_matched_examples: list,
        selected_table_names: List[str],
        chat_history,
        context_vars: Dict,
        routing_reasoning: str | None = None,
        period_block: str | None = None,
    ) -> str:
        """
        Builds the SQL generation system prompt using semantic layer context.

        Replaces build_sql_prompt for the new semantic layer pipeline.
        Key differences:
          - Schema comes from the semantic layer API
          - KPI definitions come from matched_terms (not kpi_definitions_*.md).
          - Temporal context is injected using _get_temporal_block with
          - Few-shot examples come from the semantic layer API (not Azure AI Search).

        routing_reasoning (only passed for response_source="both" turns) is the
        /api/mcp/context/auto response's own explanation of why it split the
        question across both sources — e.g. "(1) X maps to structured KPIs,
        (2) Y requires documents". Surfacing this concretely, instead of a
        generic "ignore unanswerable parts" rule, is what actually makes the
        model reliably scope itself to just the structured part of a compound
        question rather than returning QUERY_ERROR for the whole thing.
        """
        blocks = []

        # 1. Core SQL generation instructions
        blocks.append(self._load("sql_generation/1_base/system_role.md"))

        blocks.append(self._get_temporal_block({**context_vars}))

        # 2b. The period the question names, when there is one (app.services.period): the dates are written as tokens.
        #     Nothing is added for a question with no period, so its prompt is exactly what it always was.
        if period_block:
            blocks.append(period_block)

        # 3. Column aliasing rules
        blocks.append(self._load("sql_generation/2_rules/column_aliasing.md"))


        # 4. Semantic schema
        if semantic_schema:
            schema_block = self._format_schema_block(semantic_schema)
            schema_template = self._load("sql_generation/3_modules/semantic_schema.md")
            blocks.append(schema_template.format(schema_block=schema_block))

        # 5. KPI definitions & formulas from matched terms
        if semantic_matched_terms:
            terms_block = self._format_matched_terms_block(semantic_matched_terms)
            terms_template = self._load("sql_generation/3_modules/semantic_matched_terms.md")
            blocks.append(terms_template.format(matched_terms_block=terms_block))

        # 6. Business rules
        if semantic_business_rules:
            rules_block = self._format_business_rules_block(semantic_business_rules)
            rules_template = self._load("sql_generation/3_modules/semantic_business_rules.md")
            blocks.append(rules_template.format(business_rules_block=rules_block))

        # 7. Domain / tribal knowledge
        if semantic_tribal_knowledge:
            tk_block = self._format_tribal_knowledge_block(semantic_tribal_knowledge)
            tk_template = self._load("sql_generation/3_modules/semantic_tribal_knowledge.md")
            blocks.append(tk_template.format(tribal_knowledge_block=tk_block))

        # 8. Few-shot examples from semantic layer
        if semantic_matched_examples:
            examples_block = self._format_examples_block(semantic_matched_examples)
            ex_template = self._load("sql_generation/3_modules/semantic_examples.md")
            blocks.append(ex_template.format(examples_block=examples_block))

        # 10. Chat history hint
        if chat_history:
            blocks.append(self._load("sql_generation/3_modules/chat_history_handling.md"))

        # 11. Multi-table join strategies
        if len(selected_table_names) > 1:
            blocks.append(self._load("sql_generation/3_modules/multi_table_strategies.md"))


        # 12b. Router scope note — only for response_source="both" turns
        router_scope_block = ""
        if routing_reasoning:
            router_scope_block = f"""
        ## ROUTER SCOPE NOTE

        The system that decided to answer this question from two sources explained
        the split as follows:

        "{routing_reasoning}"

        Use this to identify exactly which part of the question is yours to answer
        from this schema. Generate SQL for only that part."""

        # 13. Input block (question placeholder only — no schema needed here)
        input_block = f"""
        ---
         ## YOUR TASK

        Generate a single, correct T-SQL query that answers the user's question.
        - Use ONLY the tables and columns listed in the DATABASE SCHEMA above.
        - Apply every applicable rule from BUSINESS RULES and DOMAIN KNOWLEDGE.
        - Use the KPI formulas from KPI DEFINITIONS verbatim.
        - Return ONLY the raw SQL query — no markdown fences, no explanation, no headers.
        - Do NOT wrap the output in "**Executed SQL Query:**" or any other label.
        - Do NOT include a result preview or any sample data in your response.
        - **Partial questions:** if the question has multiple parts and only SOME of
          them can be answered from this schema (e.g. it also asks about documents,
          policies, guidance, or any topic with no table/column here), IGNORE the
          unanswerable part entirely and generate SQL for whichever part this schema
          DOES support. Do not return QUERY_ERROR just because part of a compound
          question needs a different data source — that other part is handled
          separately.
        - Only return QUERY_ERROR if NONE of the question can be answered with the
          available schema:
        QUERY_ERROR: <brief reason>
        {router_scope_block}
        """
        blocks.append(input_block)

        return "\n\n".join(blocks)

    # ------------------------------------------------------------------
    # Why / diagnostic pipeline prompts  ← NEW
    # ------------------------------------------------------------------

    def build_why_reframe_prompt(self, context_vars: Dict,
                                 semantic_layer_text: str | None = None) -> str:
        """
        Builds the system prompt for the why_reframe node.

        Injects:
          - Reframe instructions + examples  (why/reframe_system.md)
          - Semantic layer measures + dimensions from the API
            (semantic_layer_text from /ontology/terms). If the API call
            failed upstream, semantic_layer_text is None and a placeholder
            is used instead — there is no hardcoded fallback dataset.
          - Temporal context so relative labels ("this month") resolve.

        Chat history is handled by the node via MessagesPlaceholder.
        """
        measures_text = semantic_layer_text or "*(No semantic layer data available)*"
        blocks = [
            self._load("why/reframe_system.md"),
            "## AVAILABLE MEASURES AND DIMENSIONS\n\n" + measures_text,
            (
                f"## CURRENT TEMPORAL CONTEXT\n"
                f"- Date and time: {context_vars.get('current_date_time', '')}\n"
                f"- Financial year: {context_vars.get('current_financial_year', '')}\n"
                f"- Financial quarter: {context_vars.get('current_financial_quarter', '')}"
            ),
        ]
        return "\n\n".join(blocks)

    def build_why_planner_prompt(self, context_vars: Dict,
                                 semantic_layer_text: str | None = None,
                                 why_rules_text: str | None = None) -> str:
        """
        Builds the system prompt for the why_planner node.

        Assembles:
          1. Planner instructions   (why/planner_system.md)
          2. Temporal context       (so period labels resolve correctly)
          3. Semantic layer         (API-driven measures + dimensions; if the
                                      API call failed upstream, semantic_layer_text
                                      is None and a placeholder is used instead —
                                      there is no hardcoded fallback dataset)
          4. Investigation rules     (API-driven why-rules, if provided)

        The planner no longer selects tables, so no table definitions are
        injected — table selection happens per step inside why_executor.
        """
        measures_text = semantic_layer_text or "*(No semantic layer data available)*"
        blocks = [
            self._load("why/planner_system.md"),
            self._get_temporal_block(context_vars),
            "## SEMANTIC LAYER\n\n" + measures_text,
        ]
        if why_rules_text:
            blocks.append(why_rules_text)
        return "\n\n".join(blocks)

    # ------------------------------------------------------------------
    # Unstructured (document) answer pipeline
    # ------------------------------------------------------------------

    @staticmethod
    def _format_unstructured_chunks_block(chunks: list) -> str:
        """
        Converts unstructured_chunks into a citation-labelled markdown block.

        Input shape:
          [{"citation_id": "C1", "filename": "...", "page": 1,
            "content": "...", "score": 0.87}]
        """
        if not chunks:
            return "*(No document excerpts retrieved)*"

        parts = []
        for c in chunks:
            citation_id = c.get("citation_id", "")
            filename = c.get("filename", "")
            page = c.get("page")
            content = c.get("content", "")
            page_note = f", page {page}" if page is not None else ""
            parts.append(
                f"[{citation_id}] *{filename}{page_note}*\n{content}"
            )
        return "\n\n---\n\n".join(parts)

    @staticmethod
    def _format_unstructured_documents_block(documents: list) -> str:
        """
        Converts unstructured_documents into a short markdown summary block.

        Input shape:
          [{"filename": "...", "summary": "...", "topics": [...]}]
        """
        if not documents:
            return "*(No documents selected)*"

        parts = []
        for d in documents:
            filename = d.get("filename", "")
            summary = d.get("summary", "")
            topics = d.get("topics", [])
            lines = [f"### {filename}"]
            if topics:
                lines.append(f"**Topics:** {', '.join(topics)}")
            if summary:
                lines.append(summary)
            parts.append("\n".join(lines))
        return "\n\n".join(parts)

    def build_document_qa_prompt(
        self,
        unstructured_documents: list,
        unstructured_chunks: list,
        context_vars: Dict,
    ) -> str:
        """
        Builds the system prompt for answering a question grounded in
        retrieved document chunks (the unstructured / doc-source pipeline).

        Assembles:
          1. Role + grounding instructions (document_qa/system_role.md)
          2. Temporal context      (so relative dates in questions resolve)
          3. Response formatting rules (document_qa/formatting_rules.md)
          4. Citation rules        (document_qa/citation_rules.md) — the LLM
             cites retrieved excerpts inline by citation_id (e.g. "[C1]") so
             the UI can cross-reference the `citations` SSE event emitted
             alongside the answer.
          5. Selected documents + retrieved excerpts (runtime data)
        """
        documents_block = self._format_unstructured_documents_block(unstructured_documents)
        chunks_block = self._format_unstructured_chunks_block(unstructured_chunks)

        blocks = [self._load("document_qa/system_role.md")]
        blocks += [
            self._get_temporal_block(context_vars),
            self._load("document_qa/formatting_rules.md"),
            self._load("document_qa/citation_rules.md"),
            "## SELECTED DOCUMENTS\n\n" + documents_block,
            "## RETRIEVED EXCERPTS\n\n" + chunks_block,
        ]
        return "\n\n".join(blocks)

    def build_why_synthesizer_prompt(
        self,
        context_vars: Dict,
        kpi_definitions_text: str | None = None,
    ) -> str:
        """
        Builds the system prompt for the why_synthesizer node.

        KPI definitions come from the API terms (kpi_definitions_text) when
        provided; otherwise fall back to the local kpi_definitions_*.md files.
        """
        blocks = [
            self._load_with_currency("why/synthesizer_system.md"),
            self._get_temporal_block(context_vars),
            self._load_with_currency("response/insights_formatting.md"),
        ]

        return "\n\n".join(blocks)
