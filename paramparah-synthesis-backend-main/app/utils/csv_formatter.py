from decimal import Decimal
from typing import List, Dict, Any

def parse_sql_result_dict(sql_result: List[Dict[str, Any]], numeric_columns: List[str] = None) -> List[Dict[str, Any]]:
    """
    Parse SQL query result from dictionary format (from langchain SQLDatabase._execute)
    and return plain values without any number formatting.
    
    Args:
        sql_result: List of dictionaries containing the query results
        numeric_columns: (Optional) List of column names that should be kept as numeric.
                         If None, will auto-detect based on column names.
    
    Returns:
        List of dictionaries with plain values.
    """
    if not sql_result:
        return []
    
    column_names = list(sql_result[0].keys())
    
    # Auto-detect numeric columns if not provided
    if numeric_columns is None:
        numeric_keywords = [
            'revenue', 'amount', 'price', 'cost', 'total',
            'earnings', 'income', 'sales', 'count', 'quantity',
            'tickets', 'shows', 'screens', 'days', 'weeks', 'months', 'years'
        ]
        numeric_columns = [
            col for col in column_names
            if any(keyword in col.lower() for keyword in numeric_keywords)
        ]
    
    plain_results = []
    for row in sql_result:
        plain_row = {}
        for col_name, value in row.items():
            # Convert Decimal to float
            if isinstance(value, Decimal):
                value = float(value)
            
            # Keep numeric columns as numbers, others as strings
            if col_name in numeric_columns and isinstance(value, (int, float)):
                plain_row[col_name] = value
            else:
                plain_row[col_name] = str(value) if value is not None else None
        
        plain_results.append(plain_row)
    
    return plain_results


def format_csv_style(parsed_results: List[Dict[str, Any]]) -> str:
    """
    CSV-style format - most compact and LLM-friendly
    Format: Header1,Header2\nValue1,Value2\nValue1,Value2
    """
    if not parsed_results:
        return ""
    
    headers = list(parsed_results[0].keys())
    lines = [",".join(headers)]
    
    for row in parsed_results:
        values = [str(v) for v in row.values()]
        lines.append(",".join(values))
    
    return "\n".join(lines)