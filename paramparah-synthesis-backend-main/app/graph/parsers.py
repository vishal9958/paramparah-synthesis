# app/graph/parsers.py

from pydantic import BaseModel, Field
from typing import List, Literal, Dict, Any, Optional


class CinemaEntities(BaseModel):
    """Cinema properties that need validation against CinemaPropertyMaster"""
    cinemas: List[str] = Field(
        default_factory=list,
        description="Raw cinema names/locations extracted from user query"
    )

class IntentOutput(BaseModel):
    intent: str = Field(
        description="Must be one of: data_query, diagnostic_why, conversational_qa, ambiguous_query"
    )
    ambiguity_reason: Optional[str] = Field(
        default=None,
        description="Required if intent=ambiguous_query. Reason for ambiguity, In one sentence."
    )
    tables: Optional[List[str]] = Field(
        default=None,
        description="Always if intent=data_query. Minimal set of tables needed."
    )
    entities_to_resolve: Optional[CinemaEntities] = Field(
        default=None,
        description="Required if there are cinema names present in question. Raw cinema strings from user query."
    )

class ModuleIntentOutput(BaseModel):
    detected_module: Literal["finance", "operations", "cross_module", "ambiguous"] = Field(
        description="The module this query belongs to. Must be one of: finance, operations, cross_module, ambiguous. Use 'cross_module' ONLY when the query clearly needs data from BOTH finance and operations in the same answer (e.g., Revenue per admit, EBITDA vs occupancy)."
    )
    confidence_reason: Optional[str] = Field(
        default=None,
        description="Brief reason for the module classification"
    )
    enriched_query: Optional[str] = Field(
        default=None,
        description="Rewritten, module-aware version of the full user question for vector search. Expand abbreviations, resolve vague terms, add module context — but preserve the user's original aggregation intent exactly. Do not add entity scope (e.g. 'all cinemas') if the user did not mention one. If the user provides a list of entities (movies, cinemas, etc.), include ALL of them verbatim — never truncate with 'and others' or similar."
    )


class RewriterOutput(BaseModel):
    """Output of the query_rewriter_intent node."""
    intent: Literal["data_query", "diagnostic_why", "conversational_qa", "ambiguous_query"] = Field(
        description="Classified intent of the user's message."
    )
    rewritten_question: str = Field(
        description=(
            "A fully self-contained rewrite of the user's question. "
            "Resolve all pronouns, implicit carry-forwards, and relative references using chat history. "
            "Do NOT truncate, summarize, or drop any part of the original question. "
            "If the question is already self-contained, return it verbatim."
        )
    )
    ambiguity_reason: Optional[str] = Field(
        default=None,
        description="Required when intent=ambiguous_query. One sentence explaining why."
    )


class ResponseFormatDecision(BaseModel):
    """Output of the small classifier that picks how a data answer is presented
    (see app.services.response_format). Chosen from the question alone, before
    any data exists; app.services.response_format.finalize_plan then adjusts it
    against the real result."""
    format: Literal["answer", "ranking", "trend", "comparison", "breakdown", "listing"] = Field(
        description="The shape of answer the question calls for."
    )
    overrides: List[Literal["no_insights", "no_followups", "brief", "detailed", "view_table", "view_chart"]] = Field(
        default_factory=list,
        description="Presentation changes the user EXPLICITLY asked for in the question. Empty if none."
    )


class TableSelection(BaseModel):
    """
    A Pydantic model representing a list of tables that have been
    identified as relevant to the user's question.
    """
    tables: List[str] = Field(description="A list of table names selected to answer the user's query.")


class RechartsData(BaseModel):
    title: str = Field(
        description="Concise 4-6 word title. CRITICAL: Match the ACTUAL data count. If user asked for 'Top 100' but the result only contains 50 rows, the title MUST say 'Top 50...' or use a generic 'Top Cinemas', never 'Top 100'."
    )
    
    chart_type: Literal["bar", "line", "pie", "heatmap", "metric_card"] = Field(
        description="The type of chart to display, must be one of 'bar', 'line', 'pie', 'heatmap', or 'metric_card'."
    )
    
    chart_data: List[Dict[str, Any]] = Field(
        description="""The data payload for the chart. 
        
        🚨 CRITICAL KEY NAMING RULE: 
        For the numeric/metric fields, do NOT use the generic key 'value'. 
        You MUST use the **Actual Metric Name** (e.g., 'Total Revenue', 'Admits', 'Occupancy %') as the key.

        FORMATS:
        1. **Bar/Line/Pie:**
           - Use 'name' for the X-Axis/Category.
           - Use dynamic keys for metrics.
           - Example: [{'name': 'PVR Saket', 'Total Revenue': 50000, 'Admits': 200}]
           
        2. **Heatmap:**
           - Use 'x' and 'y' for dimensions.
           - Use dynamic key for the intensity.
           - Example: [{'x': 'Mon', 'y': '10AM', 'Occupancy %': 45}]
           
        3. **Metric Card:**
           - Example: [{'name': 'Total Revenue', 'Current': 5000, 'Target': 6000}]
        """
    )
    
    # Optional fields for heatmap configuration
    x_axis_labels: Optional[List[str]] = Field(default=None, description="For heatmap: unique x-axis categories")
    y_axis_labels: Optional[List[str]] = Field(default=None, description="For heatmap: unique y-axis categories")
    

class ChartConfiguration(BaseModel):
    title: str = Field(description="A concise 4-6 word title for the chart.")
    chart_type: Literal[
        "metric_card", "bar", "line", "pie",
        "heatmap", "scatter", "area", "stacked_bar", "histogram"
    ] = Field(description="The semantic chart type.")

    # Instead of x_axis_key: str, we use a list to support "Month" + "Quarter" grouping
    x_axis_columns: List[str] = Field(
        description="List of column names to combine for the X-axis label (e.g., ['Month', 'Quarter'])."
    )

    y_axis_columns: List[str] = Field(
        description="The key(s) to use for the Y-axis (values)."
    )

    breakdown_column: Optional[str] = Field(
        default=None,
        description="Optional. Used for stacked bars/lines (e.g., 'Region')."
    )

    value_column: Optional[str] = Field(
        default=None,
        description="For heatmap: the intensity value. For scatter: bubble size (optional)."
    )

    # This allows the Table to have MORE columns than the chart, in a specific order
    table_columns: List[str] = Field(
        description="The exact list of columns to show in the table view, in the desired order."
    )

    column_formats: Dict[str, Literal["number", "currency", "percentage", "date", "string",  "ratio"]] = Field(
        description="Map of ALL column names (table + chart) to their semantic format."
    )

    # Phase 1: Smart Aggregation Configuration (Skip for metric_card)
    aggregation_config: Optional[Dict[str, List[Literal["sum", "avg", "min", "max", "median"]]]] = Field(
        default=None,
        description="Map of metric names to their valid aggregation operations. ONLY populate for bar/line/pie/area charts. DO NOT populate for metric_card. Example: {'ATP': ['avg', 'min', 'max'], 'Revenue': ['sum', 'avg', 'min', 'max']}"
    )