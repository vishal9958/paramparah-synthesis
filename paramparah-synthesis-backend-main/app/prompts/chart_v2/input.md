**User Question:** {question}

**SQL Query Context (Source of Truth for Columns):** 
```sql
{sql_query}
```

**Data Sample (First 3 rows):**
{data_sample}

**Requirement:** 
Generate the `ChartConfiguration` JSON. 
Ensure `table_columns` includes ALL columns from the SQL Query in order.
Ensure `x_axis_columns` captures the required grouping keys.

{format_instructions}