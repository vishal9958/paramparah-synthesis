import logging
import calendar
from typing import List, Dict, Any, Union, Set
from datetime import datetime
from collections import defaultdict

log = logging.getLogger(__name__)

class ChartTransformer:
    
    @staticmethod
    def _is_calendar_month_column(key: str) -> bool:
        """
        Determines if a column likely represents a 1-12 Calendar Month index.
        """
        k = key.lower()
        if "month" not in k:
            return False
        if "months" in k: # Reject Plurals
            return False
        if any(x in k for x in ["count", "num", "total", "qty", "duration"]): # Reject Aggregates
            return False
        return True

    @staticmethod
    def _format_cell_value(value: Any, key: str, fmt: str) -> Any:
        """
        Formats a single cell based on the semantic format config.
        """
        if value is None:
            return "-"
            
        # Date Logic (Smart Parse for Month Numbers)
        if ChartTransformer._is_calendar_month_column(key):
            if isinstance(value, int) and 1 <= value <= 12:
                return calendar.month_abbr[value]
            if isinstance(value, str) and value.isdigit():
                try:
                    v_int = int(value)
                    if 1 <= v_int <= 12:
                        return calendar.month_abbr[v_int]
                except:
                    return value  # Return original if parsing fails
            
        return value

    @staticmethod
    def _create_composite_label(row: Dict, keys: List[str]) -> str:
        """
        Combines multiple columns into a single string label for the Chart X-Axis.
        """
        parts = []
        for key in keys:
            raw_val = row.get(key)
            val_str = str(raw_val)

            if ChartTransformer._is_calendar_month_column(key):
                try:
                    v_int = int(raw_val)
                    if 1 <= v_int <= 12:
                        val_str = calendar.month_abbr[v_int]
                except:
                    pass
            
            if "quarter" in key.lower():
                if str(raw_val).isdigit() and len(str(raw_val)) == 1:
                     val_str = f"Q{raw_val}"

            parts.append(val_str)

        if len(parts) == 2:
            return f"{parts[0]} ({parts[1]})"
        return " - ".join(parts)

    @staticmethod
    def transform(config: Any, raw_data: List[Dict[str, Any]], force_standard_layout: bool = False) -> Dict[str, Any]:
        """
        Returns:
        1. chart_data: Visual data (Composite labels)
        2. table_data: Grid data (Formatted values) OR Vertical Key-Value pairs
        3. table_schema: Column definitions
        4. layout: 'standard' or 'vertical'

        force_standard_layout: set when a single row is there only because a search / sort / column filter narrowed a
        larger result down. The frontend treats "vertical" as "a single-record view, no search needed" and hides the
        search UI, which would hide the very box the user needs to broaden or clear their search.
        """
        if not raw_data:
            return {
                "layout": "standard", 
                "chart_data": [], 
                "table_data": [], 
                "table_schema": []
            }

        # --- 1. DETERMINE TABLE LAYOUT ---
        # If exactly 1 row, use Vertical layout (Transpose) - unless a search / filter narrowed it to that row.
        is_vertical = len(raw_data) == 1 and not force_standard_layout
        layout = "vertical" if is_vertical else "standard"
        
        table_data = []
        table_schema = []

        # --- 2. GENERATE TABLE DATA ---
        
        if is_vertical:
            # === VERTICAL LAYOUT (Transpose) ===
            # Schema is fixed: Metric | Value
            table_schema = [
                {"header": "Metric", "accessor": "metric", "type": "string"},
                {"header": "Value", "accessor": "value", "type": "mixed"}
            ]
            
            row = raw_data[0]
            
            for col in config.table_columns:
                val = row.get(col)
                fmt = config.column_formats.get(col, "string")
                
                # Apply format transformation
                final_val = ChartTransformer._format_cell_value(val, col, fmt)
                
                table_data.append({
                    "metric": col.replace("_", " "), # Beautify the Key
                    "value": final_val,
                    "format": fmt # Helper for frontend coloring/rendering if needed
                })

        else:
            # === STANDARD LAYOUT (Horizontal) ===
            first_row_transformed = {}

            # Build Data
            for row in raw_data:
                new_row = {}
                for col in config.table_columns:
                    val = row.get(col)
                    fmt = config.column_formats.get(col, "string")
                    new_row[col] = ChartTransformer._format_cell_value(val, col, fmt)
                
                if not first_row_transformed:
                    first_row_transformed = new_row
                table_data.append(new_row)

            # Build Schema
            for col in config.table_columns:
                fmt = config.column_formats.get(col, "string")
                
                # Correction: If we transformed a number to a string (e.g. Month), update schema type
                sample_val = first_row_transformed.get(col)
                if isinstance(sample_val, str) and not sample_val.isdigit() and fmt == "number":
                    fmt = "string"

                table_schema.append({
                    "header": col.replace("_", " "),
                    "accessor": col,
                    "type": fmt
                })

        # --- 3. GENERATE CHART DATA (Independent of Table Layout) ---
        chart_type = config.chart_type.lower()
        chart_data = []
        
        # A. Metric Card
        if chart_type == "metric_card":
            if raw_data:
                row = raw_data[0]
                for key in config.y_axis_columns:
                    fmt = config.column_formats.get(key, "number")
                    chart_data.append({
                        "key": key,
                        "label": key.replace("_", " "), 
                        "value": row.get(key),
                        "format": fmt
                    })
        
        elif chart_type == "heatmap":
            if not config.y_axis_columns:
                log.warning(
                    "chart_transformer: heatmap requested with no y_axis_columns — "
                    "skipping chart_data (table_data is still returned)."
                )
            else:
                value_col = config.value_column or config.y_axis_columns[0]  # Fallback if not specified
                y_category_col = config.y_axis_columns[0]

                for row in raw_data:
                    x_label = ChartTransformer._create_composite_label(row, config.x_axis_columns)
                    y_label = row.get(y_category_col)
                    value = row.get(value_col)

                    chart_data.append({
                        "x": x_label,
                        "y": str(y_label) if y_label is not None else "-",
                        "value": value
                    })
                
        elif chart_type == "scatter":
            # For scatter: x_axis_columns[0] = x value, y_axis_columns[0] = y value
            # breakdown_column = optional grouping/series
            # value_column = optional size for bubble chart
            
            x_col = config.x_axis_columns[0] if config.x_axis_columns else None
            y_col = config.y_axis_columns[0] if config.y_axis_columns else None
            
            if config.breakdown_column:
                # GROUPED SCATTER (multiple series)
                series_map = defaultdict(list)
                
                for row in raw_data:
                    series_name = row.get(config.breakdown_column)
                    point = {
                        "x": row.get(x_col),
                        "y": row.get(y_col)
                    }
                    
                    # Optional: add size if value_column specified
                    if hasattr(config, 'value_column') and config.value_column:
                        point["size"] = row.get(config.value_column)
                    
                    # Optional: add name/label for tooltips
                    if len(config.x_axis_columns) > 1 or len(config.y_axis_columns) > 1:
                        point["name"] = ChartTransformer._create_composite_label(
                            row, 
                            config.table_columns[:2]  # Use first 2 table columns as label
                        )
                    
                    series_map[str(series_name)].append(point)
                
                # Convert to array of series
                chart_data = [
                    {
                        "name": series_name,
                        "data": points
                    }
                    for series_name, points in series_map.items()
                ]
                    
        

        # B. Standard Charts
        else:
            if not config.y_axis_columns:
                # No numeric measure to plot (e.g. a pure grouping/listing
                # question) — skip chart_data rather than crash on an empty
                # y_axis_columns[0] lookup below. table_data/table_schema
                # above already give the frontend a full grid to render.
                log.warning(
                    "chart_transformer: %s chart requested with no y_axis_columns — "
                    "skipping chart_data (table_data is still returned).",
                    chart_type,
                )
            elif config.breakdown_column:
                # PIVOT LOGIC
                pivot_map = defaultdict(dict)
                metric_key = config.y_axis_columns[0]

                for row in raw_data:
                    x_label = ChartTransformer._create_composite_label(row, config.x_axis_columns)
                    segment = row.get(config.breakdown_column)
                    val = row.get(metric_key)

                    pivot_map[x_label]["name"] = x_label
                    if segment:
                        pivot_map[x_label][str(segment)] = val

                chart_data = list(pivot_map.values())

            else:
                # FLAT LOGIC
                for row in raw_data:
                    item = {}
                    item["name"] = ChartTransformer._create_composite_label(row, config.x_axis_columns)
                    for y_key in config.y_axis_columns:
                        item[y_key] = row.get(y_key)
                    chart_data.append(item)

        x_col = config.x_axis_columns[0] if config.x_axis_columns else ""
        x_type = config.column_formats.get(x_col, "string")
        y_axis_types = {k: config.column_formats.get(k, "number") for k in config.y_axis_columns}

        # Pass aggregation config to frontend (already in simple dict format)
        aggregation_config = None
        if hasattr(config, 'aggregation_config') and config.aggregation_config:
            aggregation_config = config.aggregation_config

        return {
            "layout": layout,
            "chart_data": chart_data,
            "table_data": table_data,
            "table_schema": table_schema,
            "x_axis_type": x_type,
            "y_axis_types": y_axis_types,
            "breakdown_type": config.column_formats.get(config.breakdown_column, "string") if config.breakdown_column else None,
            "aggregation_config": aggregation_config  # Simple dict: {"ATP": ["avg", "min", "max"], ...}
        }