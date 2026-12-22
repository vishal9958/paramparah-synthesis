### HOW TO WRITE THE SPEC

Decide from the **result profile** (the real types, ranges and repetition of each column) and the SQL, not from how a column happens to be spelled.

**columns**: one entry for EVERY column of the result, in the SQL order, with the exact column name.
- `role`:
  - `label`: names the thing in a row (a store, a region, a plan, a campaign).
  - `measure`: a numeric value to be drawn and compared. Only numeric columns can be measures.
  - `time`: the time axis (a date, a month, a quarter, a year). EVERY column that is part of the axis is `time`, such as a year beside a month: the code needs each part to tell which bucket is still running.
  - `series`: splits the rows into periods drawn side by side (a financial-year column when each month appears once per year).
  - `ignore`: ids, codes and helper columns. The table still shows them.
- `kind`: measures are `number` (counts, quantities), `currency` (money), `percentage` (already 0-100, e.g. 25.5) or `ratio` (a fraction 0.0-1.0). Others are `text` (names, ids, codes), `date`, `month` (a calendar month: 1-12 repeating, or a month name), `quarter` (1-4) or `year` (a four-digit year). Years, ids and codes are NEVER `number`.
- `aggregation` (measures only): `sum` if values can be added up (revenue, units, orders, profit); `average` for an average or per-unit value that must never be added (average price, spend per head); `rate` for a percentage or ratio of two quantities (conversion rate, margin %, open rate).
- `polarity` (measures only): `higher_better` (revenue, growth, profit), `lower_better` (cost, churn, refunds, wait time), `neutral` when more is neither good nor bad.
- `label`: a short friendly name when the column name is cryptic or abbreviated. Omit when the name already reads well. **Keep every number the column name carries** (a range, a band, a threshold, a year, a period), worded as a reader would say it: a range stays a range (`<name>_<low>_<high>` reads "<name> <low>-<high>"), an open-ended band stays open-ended ("<name> <low>+"). Never replace specific numbers with a generic word (a "lower band", a "second tier", "high value"): the reader must be able to see exactly which rows a column counts.

**layout**: choose by the SHAPE of the result and the question.
- `metrics`: exactly ONE row of KPIs.
- `ranking`: rows are entities ordered by a measure ("top 5 stores", "which is highest"): a `label` column plus measures. Set `rank_by`.
- `trend`: a time axis with three or more rows (a row per month, day, quarter or year), or the same measures over time for several periods side by side (this year against last). Two rows over time are a `comparison`.
- `comparison`: periods or entities side by side across measures (FY-26 against FY-27, store A against B), or categories by period (revenue by region for two years).
- `breakdown`: the parts of a whole: ONE additive (`sum`) measure split by a `label` ("share of orders by region"). Never for an average or a rate.
- `table_only`: a plain list of records, many unrelated columns, mostly text, or anything the layouts above do not fit. When in doubt between a visual and `table_only`, choose `table_only`.

**Several periods side by side**
- WIDE: one measure spread over columns, one per period ("Orders FY26", "Orders FY27"). Put each measure's columns in `groups`: `label` is the measure without the period, `members` are the period columns OLDEST FIRST with period labels like "FY-26". Every group lists the same periods in the same order. Every member column is also a `measure` in `columns`.
- LONG: one row per (bucket, period) with a period column (a financial year): give that column the role `series` and list its distinct values OLDEST FIRST in `series_order`. `series_order` is only for periods; a `series` column of plain categories has none.
- With a time axis (months, dates) use layout `trend`; with categories (regions, stores) use `comparison`.

**time_grain**: the size of one bucket on the time axis (`month` for a row per month), when there is a time axis.
**period**: only when the SQL filters on ONE period (`WHERE FinancialYear = 'FY-27'`, a year = 2026): its label ("FY-27", "2026"). Otherwise omit. Never invent one.
**title**: 4-6 words that match the data actually returned.

### RULES
- Use the exact column names from the result. List every column.
- Never put a number from the data into the spec. The only data values allowed are period labels (`groups`, `series_order`, `period`).
- A measure must be numeric in the profile; an id or a year is not a measure.

### EXAMPLES (shapes only)

KPI row (one row: Revenue, Orders, AOV, Conversion):
{"version": 2, "title": "FY-27 KPI Summary", "layout": "metrics", "columns": [{"name": "Revenue", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "higher_better"}, {"name": "Orders", "role": "measure", "kind": "number", "aggregation": "sum", "polarity": "higher_better"}, {"name": "AOV", "label": "Avg order value", "role": "measure", "kind": "currency", "aggregation": "average", "polarity": "neutral"}, {"name": "Conversion", "role": "measure", "kind": "percentage", "aggregation": "rate", "polarity": "higher_better"}]}

Top stores (Store, Orders, Revenue; ordered by Orders):
{"version": 2, "title": "Top Stores by Orders", "layout": "ranking", "rank_by": "Orders", "columns": [{"name": "Store", "role": "label", "kind": "text"}, {"name": "Orders", "role": "measure", "kind": "number", "aggregation": "sum", "polarity": "higher_better"}, {"name": "Revenue", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "higher_better"}]}

Monthly trend (MonthName, Sales, Cost; WHERE FinancialYear = 'FY-27'):
{"version": 2, "title": "Monthly Sales and Cost", "layout": "trend", "time_grain": "month", "period": "FY-27", "columns": [{"name": "MonthName", "role": "time", "kind": "month"}, {"name": "Sales", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "higher_better"}, {"name": "Cost", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "lower_better"}]}

This year against last, monthly, WIDE (MonthName, "Sales FY26", "Sales FY27"):
{"version": 2, "title": "Monthly Sales FY26 vs FY27", "layout": "trend", "time_grain": "month", "columns": [{"name": "MonthName", "role": "time", "kind": "month"}, {"name": "Sales FY26", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "higher_better"}, {"name": "Sales FY27", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "higher_better"}], "groups": [{"label": "Sales", "members": [{"period": "FY-26", "column": "Sales FY26"}, {"period": "FY-27", "column": "Sales FY27"}]}]}

Revenue by region for two years, LONG (Region, FinancialYear, Revenue):
{"version": 2, "title": "Revenue by Region", "layout": "comparison", "series_order": ["FY-26", "FY-27"], "columns": [{"name": "Region", "role": "label", "kind": "text"}, {"name": "FinancialYear", "role": "series", "kind": "text"}, {"name": "Revenue", "role": "measure", "kind": "currency", "aggregation": "sum", "polarity": "higher_better"}]}
