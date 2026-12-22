import re
from typing import List, Dict

def extract_sql_context(sql_query: str) -> str:
    """
    Extract filters, grouping, and ordering from SQL query, handling CTEs properly.
    
    Args:
        sql_query (str): The SQL query to analyze
        
    Returns:
        str: Context string detailing filters, grouping, and ordering per logic block.
    """
    
    # 1. Clean comments to prevent parsing errors
    cleaned_sql = _remove_sql_comments(sql_query.strip())
    
    # 2. Split query into logical blocks (CTEs + Main Query)
    blocks = _split_into_logical_blocks(cleaned_sql)
    
    context_parts = []
    
    # 3. Process each block
    for block in blocks:
        block_name = block['name']
        block_sql = block['sql']
        
        parts = []
        
        # Extract details using existing logic, but applied to the specific block
        filters = _extract_filters(block_sql)
        grouping = _extract_grouping(block_sql)
        ordering = _extract_ordering(block_sql)
        
        if filters:
            parts.append(f"Filters: {filters}")
        if grouping:
            parts.append(f"Grouped by: {', '.join(grouping)}")
        if ordering:
            parts.append(f"Ordered by: {ordering}")
            
        if parts:
            # Format: "Scope [CTE Name]: Filters..."
            context_parts.append(f"Scope [{block_name}]: " + " | ".join(parts))

    if not context_parts:
        return "No specific filters, grouping, or ordering applied"

    return " || ".join(context_parts)

def _remove_sql_comments(sql: str) -> str:
    """Remove -- and /* */ comments"""
    pattern = r"(\".*?\"|\'.*?\')|(/\*.*?\*/|--[^\r\n]*$)"
    # Regex to capture strings (group 1) or comments (group 2)
    regex = re.compile(pattern, re.MULTILINE | re.DOTALL)
    
    def _replacer(match):
        # If it's a string (group 1), keep it. If it's a comment (group 2), replace with space.
        if match.group(2) is not None:
            return " "
        else:
            return match.group(1)
            
    return regex.sub(_replacer, sql)

def _split_into_logical_blocks(sql: str) -> List[Dict[str, str]]:
    """
    Splits a SQL query into CTEs and the Main Query.
    Returns a list of dicts: [{'name': 'CTE_Name', 'sql': '...'}, ...]
    """
    blocks = []
    
    # Check if we have a WITH clause
    # We look for WITH at the start (ignoring case)
    with_match = re.match(r'^WITH\s+', sql, re.IGNORECASE)
    
    if not with_match:
        # No CTEs, return whole sql as Main Query
        return [{'name': 'Main Query', 'sql': sql}]
    
    # Parse CTEs
    # Pointer starts after "WITH "
    idx = with_match.end()
    length = len(sql)
    
    while idx < length:
        # 1. Capture CTE Name
        # Find next AS
        as_match = re.search(r'\s+AS\s+\(', sql[idx:], re.IGNORECASE)
        
        if not as_match:
            # No more CTEs defined this way, the rest is likely the main query
            # However, strictly speaking, after the last CTE closing paren, the rest is main query.
            # We handle the main query extraction after the loop breaks or finishes.
            break
            
        cte_name_end = idx + as_match.start()
        cte_name = sql[idx:cte_name_end].strip()
        
        # Move index to inside the parenthesis: AS ( <start here>
        start_sql_idx = idx + as_match.end()
        idx = start_sql_idx
        
        # 2. Extract CTE Body (handle nested parens)
        paren_depth = 1
        in_quote = False
        quote_char = None
        
        while idx < length and paren_depth > 0:
            char = sql[idx]
            
            # Handle quotes to ignore parens inside strings
            if char in ("'", '"'):
                if not in_quote:
                    in_quote = True
                    quote_char = char
                elif char == quote_char:
                    in_quote = False
            
            if not in_quote:
                if char == '(':
                    paren_depth += 1
                elif char == ')':
                    paren_depth -= 1
            
            idx += 1
            
        # We extracted the body (excluding the final closing paren which decremented depth to 0)
        cte_body = sql[start_sql_idx : idx - 1]
        blocks.append({'name': cte_name, 'sql': cte_body})
        
        # 3. Check what comes next
        # Skip whitespace/comments
        while idx < length and sql[idx].isspace():
            idx += 1
            
        if idx < length and sql[idx] == ',':
            # Another CTE follows
            idx += 1 # Skip comma
        else:
            # End of CTEs, start of Main Query
            break
            
    # The rest of the string is the Main Query
    main_query = sql[idx:].strip()
    if main_query:
        blocks.append({'name': 'Main Query', 'sql': main_query})
        
    return blocks

# ------------------------------------------------------------------
# EXISTING HELPER FUNCTIONS (Preserved from your code)
# ------------------------------------------------------------------

def _extract_filters(sql: str) -> str:
    """Extract WHERE clause and return it cleaned up"""
    # Find WHERE clause
    # Note: Added stricter boundaries to prevent leaking into next CTE if parsing failed slightly
    where_match = re.search(
        r'WHERE\s+(.*?)(?:\s+GROUP\s+BY|\s+ORDER\s+BY|\s+HAVING|\s+LIMIT|\s+UNION|$)', 
        sql, 
        re.IGNORECASE | re.DOTALL
    )
    
    if not where_match:
        return ""
    
    where_clause = where_match.group(1).strip()
    
    try:
        simplified = _parse_where_clause(where_clause)
        if simplified:
            return simplified
    except:
        pass
    
    return _clean_where_clause(where_clause)

def _parse_where_clause(where_clause: str) -> str:
    """Attempt to parse and simplify WHERE clause."""
    conditions = _split_by_and(where_clause)
    simplified_conditions = []
    
    for condition in conditions:
        condition = condition.strip()
        if condition.startswith('(') and condition.endswith(')'):
            inner = condition[1:-1].strip()
            if _contains_top_level_or(inner):
                simplified_conditions.append(condition)
                continue
        simplified = _simplify_single_condition(condition)
        if simplified:
            simplified_conditions.append(simplified)
        else:
            simplified_conditions.append(condition)
    
    if simplified_conditions:
        return " AND ".join(simplified_conditions)
    return ""

def _split_by_and(text: str) -> List[str]:
    """Split by AND, respecting parentheses"""
    parts = []
    current = []
    paren_depth = 0
    tokens = re.split(r'(\s+AND\s+|\(|\))', text, flags=re.IGNORECASE)
    
    for token in tokens:
        if token == '(':
            paren_depth += 1
            current.append(token)
        elif token == ')':
            paren_depth -= 1
            current.append(token)
        elif re.match(r'\s+AND\s+', token, re.IGNORECASE) and paren_depth == 0:
            if current:
                parts.append(''.join(current))
                current = []
        else:
            current.append(token)
    if current:
        parts.append(''.join(current))
    return [p.strip() for p in parts if p.strip()]

def _contains_top_level_or(text: str) -> bool:
    paren_depth = 0
    i = 0
    text_upper = text.upper()
    while i < len(text):
        if text[i] == '(':
            paren_depth += 1
        elif text[i] == ')':
            paren_depth -= 1
        elif paren_depth == 0 and text_upper[i:i+4] == ' OR ':
            return True
        i += 1
    return False

def _simplify_single_condition(condition: str) -> str:
    condition = condition.strip()
    if condition.startswith('(') and condition.endswith(')'):
        inner = condition[1:-1]
        if _balanced_parens(inner):
            condition = inner.strip()
            
    in_match = re.search(r'(\w+)\s+IN\s*\(([^)]+)\)', condition, re.IGNORECASE)
    if in_match:
        column, values = in_match.groups()
        return f"{column} IN ({values.strip()})"
        
    eq_match = re.match(r'(\w+)\s*=\s*(.+)$', condition, re.IGNORECASE)
    if eq_match:
        column, value = eq_match.groups()
        value = value.strip().strip("'\"")
        return f"{column} = {value}"
        
    comp_match = re.match(r'(\w+)\s*(>=|<=|>|<|!=|<>)\s*(.+)$', condition, re.IGNORECASE)
    if comp_match:
        column, operator, value = comp_match.groups()
        value = value.strip().strip("'\"")
        return f"{column} {operator} {value}"
        
    like_match = re.match(r'(\w+)\s+LIKE\s+(.+)$', condition, re.IGNORECASE)
    if like_match:
        column, value = like_match.groups()
        value = value.strip().strip("'\"")
        return f"{column} LIKE '{value}'"
        
    func_match = re.match(r'(\w+)\s*\(([^)]+)\)\s*(=|>=|<=|>|<|!=|<>|LIKE)\s*(.+)$', condition, re.IGNORECASE)
    if func_match:
        func, args, operator, value = func_match.groups()
        value = value.strip().strip("'\"")
        return f"{func}({args.strip()}) {operator} '{value}'" if operator.upper() == 'LIKE' else f"{func}({args.strip()}) {operator} {value}"
    
    if len(condition) < 150:
        return condition
    return ""

def _balanced_parens(text: str) -> bool:
    count = 0
    for char in text:
        if char == '(':
            count += 1
        elif char == ')':
            count -= 1
            if count < 0:
                return False
    return count == 0

def _clean_where_clause(where_clause: str) -> str:
    cleaned = re.sub(r'\s+', ' ', where_clause)
    cleaned = cleaned.replace('\n', ' ').replace('\r', '')
    return cleaned.strip()

def _extract_grouping(sql: str) -> List[str]:
    grouping = []
    group_match = re.search(
        r'GROUP\s+BY\s+(.*?)(?:\s+ORDER\s+BY|\s+HAVING|\s+LIMIT|\s+UNION|$)', 
        sql, 
        re.IGNORECASE | re.DOTALL
    )
    if not group_match:
        return grouping
    group_clause = group_match.group(1).strip()
    columns = _split_by_comma(group_clause)
    for column in columns:
        clean_column = _clean_column_expression(column)
        if clean_column:
            grouping.append(clean_column)
    return grouping

def _extract_ordering(sql: str) -> str:
    order_match = re.search(
        r'ORDER\s+BY\s+(.*?)(?:\s+LIMIT|\s+OFFSET|$)', 
        sql, 
        re.IGNORECASE | re.DOTALL
    )
    if not order_match:
        return ""
    order_clause = order_match.group(1).strip()
    order_expressions = _split_by_comma(order_clause)
    formatted_orders = []
    for expr in order_expressions:
        expr = expr.strip()
        asc_match = re.search(r'^(.+?)\s+(ASC|DESC)$', expr, re.IGNORECASE)
        if asc_match:
            column, direction = asc_match.groups()
            column = _clean_column_expression(column)
            direction_text = "ascending" if direction.upper() == "ASC" else "descending"
            formatted_orders.append(f"{column} ({direction_text})")
        else:
            column = _clean_column_expression(expr)
            formatted_orders.append(f"{column} (ascending)")
    return ", ".join(formatted_orders)

def _split_by_comma(text: str) -> List[str]:
    parts = []
    current = []
    paren_depth = 0
    for char in text:
        if char == '(':
            paren_depth += 1
            current.append(char)
        elif char == ')':
            paren_depth -= 1
            current.append(char)
        elif char == ',' and paren_depth == 0:
            parts.append(''.join(current))
            current = []
        else:
            current.append(char)
    if current:
        parts.append(''.join(current))
    return [p.strip() for p in parts if p.strip()]

def _clean_column_expression(expr: str) -> str:
    expr = expr.strip()
    expr = re.sub(r'\s+AS\s+\w+$', '', expr, flags=re.IGNORECASE)
    expr = re.sub(r'\s+', ' ', expr)
    return expr.strip()