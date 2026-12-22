import re


# ---------------------------------------------------------------------------
# SQL-shape helpers for the search / sort / filter wrapper (SQLQueryProcessor._wrap_query_with_pagination_search_sort).
# Module-level so the pagination-only path and the new path share one TOP detector; the logic is pvr's, unchanged.
# ---------------------------------------------------------------------------

def _has_top_level_select_top(sql_text: str) -> bool:
    """Checks if the query starts with SELECT [DISTINCT] TOP ..."""
    # We assume sql_text is just the Main Part (no CTEs)
    return bool(re.match(r'^\s*SELECT\s+(DISTINCT\s+)?TOP\b', sql_text, re.IGNORECASE))


def _extract_top_level_order_by_clause(sql_text: str) -> str | None:
    """Extract the top-level ORDER BY clause text (sort keys only, no
    trailing OFFSET/FETCH). Used to re-apply the original sort on an outer
    wrapper, since wrapping in a subquery does NOT guarantee the inner
    ORDER BY survives — only ORDER BY at the outermost query actually
    controls final result order."""
    n = len(sql_text)
    i = 0
    depth = 0
    in_quote = False
    quote_char = ''
    last_order_by_index = -1

    while i < n:
        char = sql_text[i]
        if in_quote:
            if char == quote_char:
                if quote_char == "'" and i + 1 < n and sql_text[i + 1] == "'":
                    i += 1
                else:
                    in_quote = False
        elif char in ("'", '"', '['):
            in_quote = True
            quote_char = ']' if char == '[' else char
        else:
            if char == '(':
                depth += 1
            elif char == ')':
                depth -= 1
                if depth < 0: depth = 0
            if depth == 0 and (char == 'O' or char == 'o'):
                match = re.match(r'^ORDER\s+BY\b', sql_text[i:], re.IGNORECASE)
                if match:
                    last_order_by_index = i
        i += 1

    if last_order_by_index == -1:
        return None

    clause = sql_text[last_order_by_index:]
    # Strip any trailing OFFSET/FETCH that belongs to this ORDER BY — we only want
    # the sort keys, since the outer wrapper supplies its own OFFSET/FETCH.
    offset_match = re.search(r'\bOFFSET\s+\d+\s+ROWS\b', clause, re.IGNORECASE)
    if offset_match:
        clause = clause[:offset_match.start()]
    return clause.strip()


def _extract_select_list_text(sql_text: str) -> str:
    """Extract just the SELECT list text (columns between SELECT [DISTINCT]
    [TOP ...] and the top-level FROM). Used to check whether an ORDER BY key
    actually refers to a projected output column — a qualified or
    non-projected column would not exist on the outer "PagedWrapper" alias."""
    m = re.match(r'^\s*SELECT\s+', sql_text, re.IGNORECASE)
    if not m:
        return ""
    idx = m.end()
    m2 = re.match(r'DISTINCT\s+', sql_text[idx:], re.IGNORECASE)
    if m2:
        idx += m2.end()
    m3 = re.match(r'TOP\s*\(\s*\d+\s*\)\s*|TOP\s+\d+\s*(PERCENT\s+)?(WITH\s+TIES\s+)?', sql_text[idx:], re.IGNORECASE)
    if m3 and m3.group(0):
        idx += m3.end()

    rest = sql_text[idx:]
    n = len(rest)
    i = 0
    depth = 0
    in_quote = False
    quote_char = ''
    from_idx = -1
    while i < n:
        char = rest[i]
        if in_quote:
            if char == quote_char:
                if quote_char == "'" and i + 1 < n and rest[i + 1] == "'":
                    i += 1
                else:
                    in_quote = False
        elif char in ("'", '"', '['):
            in_quote = True
            quote_char = ']' if char == '[' else char
        else:
            if char == '(':
                depth += 1
            elif char == ')':
                depth -= 1
                if depth < 0: depth = 0
            if depth == 0 and (char == 'F' or char == 'f'):
                if re.match(r'^FROM\b', rest[i:], re.IGNORECASE):
                    from_idx = i
                    break
        i += 1

    return rest if from_idx == -1 else rest[:from_idx]


def _split_top_level_commas(text: str) -> list[str]:
    """Split a comma-separated key list at depth 0 only (so commas inside
    function calls like SUM(a, b) don't split the wrong place)."""
    parts = []
    depth = 0
    in_quote = False
    quote_char = ''
    current = []
    for char in text:
        if in_quote:
            if char == quote_char:
                in_quote = False
        elif char in ("'", '"', '['):
            in_quote = True
            quote_char = ']' if char == '[' else char
        else:
            if char == '(':
                depth += 1
            elif char == ')':
                depth -= 1
                if depth < 0: depth = 0
            elif char == ',' and depth == 0:
                parts.append(''.join(current))
                current = []
                continue
        current.append(char)
    if current:
        parts.append(''.join(current))
    return parts


def _extract_select_aliases(select_list_text: str) -> set[str]:
    """
    Returns the set of actual OUTPUT column names (aliases) a SELECT list
    projects — i.e. what's actually visible to an outer query wrapping
    this one, as opposed to any source column/table-qualified name that
    appears before an "AS alias".

    This distinction matters: "oa.PropertyName AS Cinema" projects a
    column named "Cinema", not "PropertyName" — an outer ORDER BY
    referencing "PropertyName" would fail ("Invalid column name") even
    though "PropertyName" appears in the select-list text as the source
    expression. A naive substring search over the raw select-list text
    (the bug this function replaces) can't tell those apart.
    """
    aliases = set()
    for item in _split_top_level_commas(select_list_text):
        item = item.strip()
        if not item:
            continue
        # Explicit "AS alias" (this schema's own convention mandates every
        # SELECT column have one — see column_aliasing.md — but a bare
        # trailing identifier is also handled defensively below).
        m = re.search(r'\bAS\s+(\[?[A-Za-z_][A-Za-z0-9_]*\]?)\s*$', item, re.IGNORECASE)
        if m:
            aliases.add(m.group(1).strip('[]'))
            continue
        # No explicit alias — the trailing bare identifier IS the output
        # name (e.g. "t.Revenue" -> "Revenue"). Skip anything ending in
        # ')' (an unaliased expression/function call has no simple name).
        if item.endswith(')'):
            continue
        m2 = re.search(r'([A-Za-z_][A-Za-z0-9_]*)\s*$', item)
        if m2:
            aliases.add(m2.group(1))
    return aliases


def _build_safe_outer_order_by(main_part_text: str) -> str | None:
    """Build a SAFE outer ORDER BY clause for the wrapped subquery. Only
    reuses the inner ORDER BY if every key is either an ordinal position, or
    a (possibly table-qualified) column name that is provably one of the
    inner SELECT list's actual OUTPUT ALIASES — not just text that happens
    to appear somewhere in the select list (e.g. "PropertyName" appearing
    as the source expression in "oa.PropertyName AS Cinema" does NOT make
    "PropertyName" a valid outer-query reference; only "Cinema" is
    actually projected). Any key we can't confidently resolve (expressions,
    unresolvable columns) aborts the whole clause and falls back to the
    pre-existing "ORDER BY (SELECT NULL)" behavior — never worse than
    before, only better when it's safe to be."""
    inner_clause = _extract_top_level_order_by_clause(main_part_text)
    if not inner_clause:
        return None

    keys_match = re.match(r'^ORDER\s+BY\s+(.*)$', inner_clause, re.IGNORECASE | re.DOTALL)
    if not keys_match:
        return None

    select_list_text = _extract_select_list_text(main_part_text)
    if not select_list_text:
        return None

    select_aliases_lower = {a.lower() for a in _extract_select_aliases(select_list_text)}

    raw_keys = _split_top_level_commas(keys_match.group(1))
    if not raw_keys:
        return None

    outer_keys = []
    for raw_key in raw_keys:
        key = raw_key.strip()
        if not key:
            return None

        direction_match = re.search(r'\s+(ASC|DESC)\s*$', key, re.IGNORECASE)
        direction = direction_match.group(1).upper() if direction_match else ''
        core = key[:direction_match.start()].strip() if direction_match else key

        if not core:
            return None

        # Ordinal position (e.g. "ORDER BY 2 DESC") — always valid against SELECT *.
        if core.isdigit():
            outer_keys.append(f"{core} {direction}".strip())
            continue

        # Expressions (SUM(x), CASE WHEN..., etc.) — too risky to validate confidently.
        if '(' in core:
            return None

        # Strip any table/alias qualifier (e.g. "t.Revenue" -> "Revenue") — the outer
        # query has no visibility into the inner table aliases.
        ident = core.split('.')[-1].strip().strip('[]"').strip()
        if not ident:
            return None

        if ident.lower() not in select_aliases_lower:
            # Column isn't an actual projected output alias — not visible on the outer wrapper.
            return None

        # Always bracket-quote on output — required for identifiers with spaces/
        # special characters, and harmless (always legal T-SQL) for simple names.
        outer_keys.append(f"[{ident}] {direction}".strip())

    return "ORDER BY " + ", ".join(outer_keys)


def _has_top_level_offset_fetch(sql_text: str) -> bool:
    """Checks if the query already has its own OFFSET ... FETCH NEXT ... clause
    (e.g. a generator-produced 'Nth position' or ranked-list-continuation query).
    T-SQL does not allow a second OFFSET/FETCH to be appended after one already
    exists, so this must be detected and handled the same way as the TOP case."""
    lines = sql_text.split('\n')
    clean_lines = [re.sub(r'--.*$', '', line) for line in lines]
    sql = '\n'.join(clean_lines).upper()

    n = len(sql)
    i = 0
    depth = 0
    in_quote = False
    quote_char = ''

    while i < n:
        char = sql[i]
        if in_quote:
            if char == quote_char:
                if quote_char == "'" and i + 1 < n and sql[i + 1] == "'":
                    i += 1
                else:
                    in_quote = False
        elif char in ("'", '"', '['):
            in_quote = True
            quote_char = ']' if char == '[' else char
        else:
            if char == '(':
                depth += 1
            elif char == ')':
                depth -= 1
                if depth < 0: depth = 0

            if depth == 0 and char == 'O':
                chunk = sql[i:i+6]
                if chunk.startswith("OFFSET"):
                    match = re.match(r'^OFFSET\s+\d+\s+ROWS\b', sql[i:])
                    if match:
                        return True
        i += 1
    return False


class SQLQueryProcessor:
    @staticmethod
    def strip_comments(sql: str) -> str:
        """Removes -- comments and /* */ comments to prevent parsing errors."""
        # Remove /* */ comments
        sql = re.sub(r'/\*.*?\*/', '', sql, flags=re.DOTALL)
        # Remove -- comments
        lines = sql.split('\n')
        clean_lines = [re.sub(r'--.*$', '', line) for line in lines]
        return '\n'.join(clean_lines).strip()

    @staticmethod
    def remove_order_by(sql: str) -> str:
        """
        Robustly removes the top-level ORDER BY clause.
        """
        n = len(sql)
        i = 0
        depth = 0
        in_quote = False
        quote_char = ''
        last_order_by_index = -1
        
        while i < n:
            char = sql[i]
            
            if in_quote:
                if char == quote_char:
                    if quote_char == "'" and i + 1 < n and sql[i+1] == "'":
                        i += 1
                    else:
                        in_quote = False
            elif char in ("'", '"', '['):
                in_quote = True
                quote_char = ']' if char == '[' else char
            else:
                if char == '(':
                    depth += 1
                elif char == ')':
                    depth -= 1
                    if depth < 0: depth = 0

                if depth == 0 and (char == 'O' or char == 'o'):
                    chunk = sql[i:i+9].upper()
                    if chunk.startswith("ORDER"):
                        match = re.match(r'^ORDER\s+BY\b', sql[i:], re.IGNORECASE)
                        if match:
                            last_order_by_index = i
                            
            i += 1
            
        if last_order_by_index != -1:
            return sql[:last_order_by_index].strip()
            
        return sql

    @staticmethod
    def split_cte_and_main(sql: str) -> tuple[str, str]:
        """
        Splits a query into (CTE_Part, Main_Select_Part).
        Returns ("", sql) if no CTE is found.
        """
        normalized_sql = sql.strip()
        
        # Simple check: If it doesn't start with WITH, it's all main
        if not re.match(r'^WITH\s+', normalized_sql, re.IGNORECASE):
            return "", normalized_sql

        depth = 0
        in_quote = False
        quote_char = ''
        i = 0
        n = len(normalized_sql)
        
        while i < n:
            char = normalized_sql[i]
            
            if in_quote:
                if char == quote_char:
                    if quote_char == "'" and i + 1 < n and normalized_sql[i+1] == "'":
                        i += 1
                    else:
                        in_quote = False
            elif char in ("'", '"', '['):
                in_quote = True
                quote_char = ']' if char == '[' else char
            else:
                if char == '(':
                    depth += 1
                elif char == ')':
                    depth -= 1
                    if depth < 0: depth = 0
                
                # Look for the Main SELECT at Depth 0
                # We need to make sure we aren't inside the CTE definition parens
                if depth == 0 and (char == 'S' or char == 's'):
                    # Check if it is the keyword SELECT
                    # Using match ensures it's a distinct word start
                    if re.match(r'^SELECT\b', normalized_sql[i:], re.IGNORECASE):
                         return normalized_sql[:i].strip(), normalized_sql[i:].strip()
            
            i += 1
            
        # Fallback if split failed
        return "", normalized_sql
    
    # --- Internal Helper: Check for top-level UNION / UNION ALL ---
    def _has_top_level_union(sql_text: str) -> bool:
        """
        Returns True if there's a UNION or UNION ALL at depth 0
        (i.e., not inside a subquery or CTE body).
        """
        n = len(sql_text)
        i = 0
        depth = 0
        in_quote = False
        quote_char = ''

        while i < n:
            char = sql_text[i]

            if in_quote:
                if char == quote_char:
                    if quote_char == "'" and i + 1 < n and sql_text[i + 1] == "'":
                        i += 1
                    else:
                        in_quote = False
            elif char in ("'", '"', '['):
                in_quote = True
                quote_char = ']' if char == '[' else char
            else:
                if char == '(':
                    depth += 1
                elif char == ')':
                    depth -= 1
                    if depth < 0:
                        depth = 0

                if depth == 0 and sql_text[i:i+5].upper() == 'UNION':
                    return True

            i += 1

        return False

    @staticmethod
    def generate_count_query(original_query: str) -> str:
        clean_sql = SQLQueryProcessor.strip_comments(original_query).strip().rstrip(';')
        cte_part, main_part = SQLQueryProcessor.split_cte_and_main(clean_sql)
        clean_main = SQLQueryProcessor.remove_order_by(main_part)
        
        if cte_part:
            return f"{cte_part}\nSELECT COUNT(*) as total_count FROM ({clean_main}) AS CountSubquery"
        else:
            return f"SELECT COUNT(*) as total_count FROM ({clean_main}) AS CountSubquery"

    @staticmethod
    def _count_query_inner(main_part: str) -> str:
        """
        Shared by generate_count_query and generate_filtered_count_query:
        decides whether it's safe to strip main_part's ORDER BY before
        counting.

        Safe to strip: no TOP and no existing inline OFFSET/FETCH — the
        ORDER BY only affects display order, not which rows exist, so
        COUNT(*) is identical with or without it.

        NOT safe to strip: TOP (or an existing OFFSET/FETCH) — that ORDER
        BY determines WHICH rows are selected in the first place ("TOP 150
        ... ORDER BY EBITDA ASC" is a genuinely different, smaller row set
        than "TOP 150" with no defined order — the latter is non-
        deterministic and can silently select a different 150 rows).
        Stripping it there would make the count reflect a different,
        arbitrary population than the one the actual paginated query
        returns rows from — exactly the "total_rows says 5 but only 2 rows
        came back" mismatch this fixes.
        """
        if _has_top_level_select_top(main_part) or _has_top_level_offset_fetch(main_part):
            return main_part
        return SQLQueryProcessor.remove_order_by(main_part)

    @staticmethod
    def _escape_sql_literal(value: str) -> str:
        """Doubles single quotes — standard T-SQL string-literal escaping.
        Used because db_instance._execute() takes a raw SQL string, not
        bound params (same interface every other query in this pipeline
        already uses); this is the same escaping discipline nl2sql-generated
        SQL already relies on for string literals elsewhere in this
        codebase. Also strips NUL bytes defensively (not valid in a T-SQL
        string literal anyway)."""
        return (value or "").replace("\x00", "").replace("'", "''")

    @staticmethod
    def _build_search_where(
        search_term: str | None,
        searchable_columns: list[str],
        column_filters: dict[str, str] | None = None,
    ) -> str:
        """
        Builds a combined WHERE clause:
          - search_term: a global OR-across-columns LIKE, restricted to
            searchable_columns (callers pass ONLY string-typed columns here
            — searching a numeric/date column as text is never what a user
            wants, so that restriction is enforced by what the caller
            passes in, not re-derived here).
          - column_filters: {column: value} — one AND'd LIKE condition per
            entry, for per-column filter boxes (as opposed to one global
            search box). Each key is validated against the SAME
            searchable_columns allowlist and silently dropped if it isn't
            in it (unknown column, or a non-string column a UI shouldn't
            have offered a filter box for in the first place) — never
            errors, never gets interpolated unvalidated.

        Either or both may be supplied; returns "" if neither produces any
        condition. The search term / filter values only ever go into a
        string-literal LIKE position via _escape_sql_literal, never into an
        identifier position — only column NAMES (validated against
        searchable_columns) are ever bracket-quoted as identifiers.

        Matching is forced case-insensitive via LOWER() on both sides,
        regardless of the underlying column/database's actual collation —
        this DB is not guaranteed to use a case-insensitive collation (some
        enterprise SQL Server setups use a case-sensitive one), and a user
        typing "beng" clearly expects it to match "Bengaluru" the same way
        it would against a case-insensitive column.
        """
        searchable_set = set(searchable_columns or [])
        clauses: list[str] = []

        if search_term and searchable_columns:
            escaped = SQLQueryProcessor._escape_sql_literal(search_term.lower())
            or_conditions = [
                f"LOWER(CAST([{col}] AS NVARCHAR(MAX))) LIKE '%{escaped}%'"
                for col in searchable_columns
            ]
            clauses.append("(" + " OR ".join(or_conditions) + ")")

        for col, value in (column_filters or {}).items():
            if col not in searchable_set or not value:
                continue
            escaped_value = SQLQueryProcessor._escape_sql_literal(value.lower())
            clauses.append(f"LOWER(CAST([{col}] AS NVARCHAR(MAX))) LIKE '%{escaped_value}%'")

        if not clauses:
            return ""
        return "WHERE " + " AND ".join(clauses)

    @staticmethod
    def generate_filtered_count_query(
        original_query: str,
        search_term: str | None = None,
        searchable_columns: list[str] | None = None,
        column_filters: dict[str, str] | None = None,
    ) -> str:
        """
        Same shape/reuse as generate_count_query (split_cte_and_main +
        _count_query_inner's TOP/OFFSET-aware ORDER BY handling), but
        applies the same WHERE filter so total_rows/total_pages reflect the
        FILTERED count when a search or column filter is active —
        otherwise the pagination meta would lie about how many pages of
        filtered results actually exist. With neither, this produces
        exactly what generate_count_query produces.

        Uses _count_query_inner (not a blanket remove_order_by) so a TOP-N
        query's count is computed against the SAME row population the
        actual data query returns from — see _count_query_inner's
        docstring for why stripping ORDER BY there would silently count a
        different, arbitrary set of rows than the one actually paginated.

        """
        clean_sql = SQLQueryProcessor.strip_comments(original_query).strip().rstrip(';')
        cte_part, main_part = SQLQueryProcessor.split_cte_and_main(clean_sql)
        clean_main = SQLQueryProcessor._count_query_inner(main_part)

        where_clause = SQLQueryProcessor._build_search_where(search_term, searchable_columns or [], column_filters)
        inner = f"SELECT * FROM ({clean_main}) AS SearchWrapper {where_clause}".strip() if where_clause else clean_main

        if cte_part:
            return f"{cte_part}\nSELECT COUNT(*) as total_count FROM ({inner}) AS CountSubquery"
        return f"SELECT COUNT(*) as total_count FROM ({inner}) AS CountSubquery"

    @staticmethod
    def _resolve_outer_sort(
        main_part_text: str,
        sort_column: str | None,
        sort_dir: str,
        sortable_columns: list[str] | None,
    ) -> str:
        """
        Shared outer-ORDER-BY resolution used by every branch of
        _wrap_query_with_pagination_search_sort. If sort_column is given AND
        present (exact match) in sortable_columns, use it directly —
        that's an explicit, user-requested override. sortable_columns is
        intentionally a DIFFERENT (broader) allowlist than the
        string-only searchable_columns used for search/filter WHERE
        clauses — sorting by a numeric or date column is completely normal
        and should not be restricted the way free-text search is.
        Otherwise fall back to exactly what the pagination-only path
        already does today: _build_safe_outer_order_by(main_part_text) or
        a dummy "ORDER BY (SELECT NULL)". An unrecognized sort_column is
        silently dropped (falls back), never errors, never gets
        interpolated unvalidated — same defensive-allowlist convention as
        context_service.py's _IDENTIFIER_RE.
        """
        if sort_column and sortable_columns and sort_column in sortable_columns:
            direction = "DESC" if str(sort_dir).strip().upper() == "DESC" else "ASC"
            return f"ORDER BY [{sort_column}] {direction}"
        return _build_safe_outer_order_by(main_part_text) or "ORDER BY (SELECT NULL)"

    @staticmethod
    def wrap_query_with_pagination(
        original_query: str,
        page: int,
        page_size: int,
        db_type: str = "mssql",
        search_term: str | None = None,
        searchable_columns: list[str] | None = None,
        sort_column: str | None = None,
        sort_dir: str = "ASC",
        sortable_columns: list[str] | None = None,
        column_filters: dict[str, str] | None = None,
    ) -> str:
        """
        Wraps query with pagination, optionally filtered / sorted (mssql only). 
        Fixes the 'TOP vs OFFSET' conflict by wrapping TOP queries in a subquery.

        searchable_columns is the allowlist for BOTH search_term and column_filters (callers pass only string-typed
        columns: searching a number or a date as text is not useful). sortable_columns is a separate, broader
        allowlist for sort_column; if omitted it defaults to searchable_columns.

        With search_term, sort_column and column_filters all omitted (every caller before the table gained
        server-side search), this is the pagination-only logic below, unchanged.
        """
        if db_type == "mssql" and (search_term or sort_column or column_filters):
            return SQLQueryProcessor._wrap_query_with_pagination_search_sort(
                original_query, page, page_size,
                search_term, searchable_columns, sort_column, sort_dir,
                sortable_columns if sortable_columns is not None else searchable_columns,
                column_filters,
            )
        
        # --- Internal Helper: Check for ORDER BY ---
        def _has_top_level_order_by(sql_text: str) -> bool:
            lines = sql_text.split('\n')
            clean_lines = [re.sub(r'--.*$', '', line) for line in lines]
            sql = '\n'.join(clean_lines).upper()
            
            n = len(sql)
            i = 0
            depth = 0
            in_quote = False
            quote_char = ''
            
            while i < n:
                char = sql[i]
                if char in ("'", '"'):
                    if not in_quote:
                        in_quote = True
                        quote_char = char
                    elif char == quote_char:
                        if i + 1 < n and sql[i+1] == quote_char:
                            i += 1
                        else:
                            in_quote = False
                elif not in_quote:
                    if char == '(':
                        depth += 1
                    elif char == ')':
                        depth -= 1
                        if depth < 0: depth = 0
                    
                    if depth == 0 and char == 'O':
                        chunk = sql[i:i+9]
                        if chunk.startswith("ORDER"):
                            match = re.match(r'^ORDER\s+BY\b', sql[i:])
                            if match:
                                return True
                i += 1
            return False

        # --- Main Logic ---
        clean_query = original_query.strip().rstrip(';')
        offset = (page - 1) * page_size
        
        if db_type == "mssql":
            # 1. Split CTEs and Main Body
            cte_part, main_part = SQLQueryProcessor.split_cte_and_main(clean_query)
            
            # 2. Check for TOP in Main Body
            # If TOP is present, we cannot append OFFSET directly. We must wrap.
            if _has_top_level_select_top(main_part):
                # WRAPPER STRATEGY
                # SQL: SELECT * FROM ( <MainQuery> ) AS Wrapper ORDER BY (SELECT NULL) OFFSET ...
                # Note: We use ORDER BY (SELECT NULL) because the outer query needs a sort for OFFSET,
                # but we want to respect the inner TOP's order as much as possible.
                
                wrapped_main = f"SELECT * FROM ({main_part}) AS PagedWrapper ORDER BY (SELECT NULL) OFFSET {offset} ROWS FETCH NEXT {page_size} ROWS ONLY"
                
                if cte_part:
                    return f"{cte_part}\n{wrapped_main}"
                return wrapped_main
            
            # 2.5 Check for top-level UNION / UNION ALL in Main Body
            # If present, wrap entire main_part in a subquery to safely apply ORDER BY + OFFSET
            if SQLQueryProcessor._has_top_level_union(main_part):
                wrapped_union = (
                    f"SELECT * FROM (\n{main_part}\n) AS UnionWrapper\n"
                    f"ORDER BY (SELECT NULL)\n"
                    f"OFFSET {offset} ROWS FETCH NEXT {page_size} ROWS ONLY"
                )
                if cte_part:
                    return f"{cte_part}\n{wrapped_union}"
                return wrapped_union

            # 3. Standard Logic (No TOP)
            has_order_by = _has_top_level_order_by(main_part)
            
            pagination_clause = f"OFFSET {offset} ROWS FETCH NEXT {page_size} ROWS ONLY"
            
            if has_order_by:
                # Append to existing ORDER BY
                final_main = f"{main_part}\n{pagination_clause}"
            else:
                # Create Dummy Sort
                final_main = f"{main_part}\nORDER BY (SELECT NULL) {pagination_clause}"

            if cte_part:
                return f"{cte_part}\n{final_main}"
            return final_main

        elif db_type == "postgres" or db_type == "sqlite":
            return f"SELECT * FROM ({clean_query}) AS PagedResults LIMIT {page_size} OFFSET {offset}"

        elif db_type == "oracle":
            return f"{clean_query}\nOFFSET {offset} ROWS FETCH NEXT {page_size} ROWS ONLY"

        return original_query

    @staticmethod
    def _wrap_query_with_pagination_search_sort(
        original_query: str,
        page: int,
        page_size: int,
        search_term: str | None,
        searchable_columns: list[str] | None,
        sort_column: str | None,
        sort_dir: str,
        sortable_columns: list[str] | None = None,
        column_filters: dict[str, str] | None = None,
    ) -> str:
        """
        Search/sort-aware counterpart to the pagination-only branch of wrap_query_with_pagination, reached only
        for mssql when the caller actually passed a search_term, sort_column, or column_filters.

        Correctness rule (the reason this isn't just "always wrap and strip
        ORDER BY"): TOP and an existing inline OFFSET/FETCH both have an
        ORDER BY that determines WHICH rows are returned, not just their
        display order — that inner query must never be modified, only
        wrapped as-is. A plain query or a UNION's ORDER BY (with no TOP/
        OFFSET of its own) only affects display order, so it's safe to
        strip and replace with the resolved outer sort.

        searchable_columns (string-typed columns only) governs search_term
        and column_filters. sortable_columns (any column type) governs
        sort_column — a separate, broader allowlist since sorting
        numerically/by date is normal and shouldn't share the string-only
        restriction search/filter have.
        """
        searchable_columns = searchable_columns or []
        sortable_columns = sortable_columns if sortable_columns is not None else searchable_columns
        where_clause = SQLQueryProcessor._build_search_where(search_term, searchable_columns, column_filters)
        offset = (page - 1) * page_size
        pagination_clause = f"OFFSET {offset} ROWS FETCH NEXT {page_size} ROWS ONLY"

        clean_query = original_query.strip().rstrip(';')
        cte_part, main_part = SQLQueryProcessor.split_cte_and_main(clean_query)

        def _finish(inner_sql: str) -> str:
            outer_sort = SQLQueryProcessor._resolve_outer_sort(main_part, sort_column, sort_dir, sortable_columns)
            # Note: deliberately NOT collapsing whitespace on this string —
            # inner_sql is arbitrary original SQL that may contain string
            # literals with meaningful internal whitespace; a blanket
            # \s+ -> ' ' collapse would corrupt those. A little extra
            # whitespace when where_clause is empty is harmless.
            parts = [f"SELECT * FROM ({inner_sql}) AS TableWrapper"]
            if where_clause:
                parts.append(where_clause)
            parts.append(outer_sort)
            parts.append(pagination_clause)
            wrapped = " ".join(parts)
            if cte_part:
                return f"{cte_part}\n{wrapped}"
            return wrapped

        # 1. Existing inline OFFSET/FETCH or TOP — inner query's ORDER BY is
        # load-bearing for row selection, so it must stay completely
        # untouched. Only wrap around it.
        if _has_top_level_offset_fetch(main_part) or _has_top_level_select_top(main_part):
            return _finish(main_part)

        # 2. Everything else (plain query, UNION with or without its own
        # trailing ORDER BY) — any ORDER BY present here is provably not
        # load-bearing for row membership (no TOP, no existing OFFSET/FETCH
        # in scope), so it's safe to strip before wrapping.
        inner = SQLQueryProcessor.remove_order_by(main_part)
        return _finish(inner)