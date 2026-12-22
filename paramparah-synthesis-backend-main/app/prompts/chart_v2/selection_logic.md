### 🧠 SELECTION LOGIC

**1. Chart Axes Strategy**
*   **X-Axis (`x_axis_columns`):**
    *   Select the categorical column(s) that define the "buckets".
    *   **Multi-Column Support:** If the data is grouped by `Year` AND `Month`, you MUST select BOTH: `["FiscalYear", "MonthName"]`.
*   **Y-Axis (`y_axis_columns`):**
    *   **CRITICAL:** Select **ALL** numeric metrics found in the SQL `SELECT` clause (e.g., Sums, Counts, Averages).
    *   Do **NOT** exclude columns just because the scales are different (e.g., include both `Revenue` AND `Quantity`).
    *   Exclude ONLY columns that are IDs, Foreign Keys, or part of the X-Axis.
*   **Breakdown (`breakdown_column`):**
    *   Only use this if the user asks for a comparison *within* a category (e.g., "Revenue by Month *by Region*").
    *   This will trigger a Stacked Bar or Multi-Line chart.

**2. Table Schema Strategy**
*   **Table Columns (`table_columns`):**
    *   You MUST list **ALL** columns present in the SQL `SELECT` clause.
    *   **Order Matters:** Preserve the exact order from the SQL query.
    *   Do not exclude columns just because they aren't in the chart. The table shows *everything*.

**3. Chart Type Selection**
*   `metric_card`: Use ONLY if the SQL returns a single row of aggregates (no X-axis).
*   `bar`: Best for categorical comparisons (Months, Products).
*   `line`: Best for continuous time-series trends.
*   `heatmap`: Use only for matrix data (X vs Y with Intensity).