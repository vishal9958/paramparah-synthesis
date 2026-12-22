
### 📊 AGGREGATION CONFIGURATION RULES

 **IMPORTANT** : Only populate `aggregation_config` for chart types: `bar`, `line`, `pie`, `area`, `stacked_bar`, `histogram`

 **DO NOT populate for** : `metric_card`, `heatmap`, `scatter` (these don't need aggregation controls)

---

## 🎯 Core Principles

**Rule 1: Averages Cannot Be Summed**

* If a metric is already an average (Avg Price, Avg Value, Avg Cost), **exclude "sum"**
* Valid: `["avg", "min", "max", "median"]`

**Rule 2: Percentages/Ratios Cannot Be Summed**

* If a metric is a percentage or ratio (Growth%, Conversion Rate, Utilization Rate, Efficiency Ratio), **exclude "sum"**
* Valid: `["avg", "min", "max", "median"]`

**Rule 3: Rates/Ratios Cannot Be Summed**

* If a metric is a rate or ratio (Per-Unit, Per-Order, Per-Transaction), **exclude "sum"**
* Valid: `["avg", "min", "max", "median"]`

**Rule 4: Totals/Counts Can Be Summed**

* If a metric is a total, count, or absolute value (Revenue, Spend, Orders, Units), **include "sum"**
* Valid: `["sum", "avg", "min", "max"]`

**Rule 5: ID/Key Columns and Unique Counts Should Use Min/Max**

* If a metric represents unique items (Distinct Accounts, Unique Customers) — by name pattern (`Unique_*`, `Distinct_*`) OR
* If a metric is an ID/key column being used as a Y-axis metric to count records per group (e.g. `CustomerId`, `OrderId`, any column with `column_format: "string"` that isn't a name/category label) — these are being counted, not summed or averaged, and a raw ID cannot be meaningfully averaged either
* Valid: `["min", "max"]`
* **`"count"` is NEVER a valid value here — see 🚨 CRITICAL below.**

---

## 🧮 Decision Matrix

| Metric Pattern                                           | Column Format             | Valid Aggregations                  | Reason                             |
| -------------------------------------------------------- | ------------------------- | ----------------------------------- | ---------------------------------- |
| **Avg_*,*_Average,*_Mean**                       | `currency`,`number`   | `["avg", "min", "max", "median"]` | Already averaged                   |
| ***_Percent, *%,*_Rate,*_Ratio**               | `percentage`,`ratio`  | `["avg", "min", "max", "median"]` | Percentages/ratios can't be summed |
| **Per_*,**Per****                              | `ratio`,`number`      | `["avg", "min", "max", "median"]` | Per-unit metrics can't be summed   |
| **Revenue, Sales, Spend, Cost, Value, Amount**     | `currency`              | `["sum", "avg", "min", "max"]`    | Absolute values                    |
| **Count, Total, Orders, Units, Transactions**      | `number`                | `["sum", "avg", "min", "max"]`    | Countable items                    |
| **Unique_*, Distinct_*, or any Id/key column**   | `number` or `string`    | `["min", "max"]`                  | Unique items / counted, not summed |
| **Growth, Change, Delta**                          | `percentage`,`number` | `["avg", "min", "max", "median"]` | Relative changes                   |

---

## 📝 Examples

### Example 1: Average Metric

```json
{ "AvgCost": ["avg", "min", "max", "median"] }
```

 **Why** : Already an average — summing averages is mathematically incorrect.

### Example 2: Absolute Value / Revenue

```json
{ "TotalRevenue": ["sum", "avg", "min", "max"] }
```

 **Why** : Absolute value that can be meaningfully summed.

### Example 3: Percentage / Rate

```json
{ "ConversionRate": ["avg", "min", "max", "median"] }
```

 **Why** : Percentages cannot be summed — only averaged.

### Example 4: Count

```json
{ "Orders": ["sum", "avg", "min", "max"] }
```

 **Why** : Counts are absolute values that can be summed.

### Example 5: Per-Unit Ratio

```json
{ "RevenuePerUnit": ["avg", "min", "max", "median"] }
```

 **Why** : Per-unit metrics are ratios — sum is meaningless.

### Example 6: Unique Count

```json
{ "UniqueAccounts": ["min", "max"] }
```

 **Why** : Distinct count of unique items.

---

## ⚠️ Special Cases

### Mixed Metrics in Multi-Line Charts

If the chart has multiple Y-axis metrics with different types:

 **Example** : Chart shows `["TotalSpend", "AvgUnitCost", "ConversionRate"]`

```json
{
  "aggregation_config": {
    "TotalSpend": ["sum", "avg", "min", "max"],
    "AvgUnitCost": ["avg", "min", "max", "median"],
    "ConversionRate": ["avg", "min", "max", "median"]
  }
}
```

### When to Include Median

* Include `"median"` for metrics where outliers matter
* Good for: Averages, Rates, Scores, Ratios
* Skip for: Simple counts where avg is sufficient

### When to Skip Aggregation Config Entirely

 **DO NOT populate `aggregation_config` if** :

* `chart_type` is `"metric_card"` (already shows single aggregated value)
* `chart_type` is `"heatmap"` (shows matrix, not aggregatable)
* `chart_type` is `"scatter"` (shows individual points, not aggregatable)

---

## 🚨 CRITICAL: Only 5 values are valid — "count" is NOT one of them

The **only** legal strings anywhere inside `aggregation_config` are: `"sum"`, `"avg"`, `"min"`, `"max"`, `"median"`. Nothing else — not `"count"`, not `"distinct"`, not `"unique"`, not `"nunique"`. The output will be rejected by schema validation and the chart will fail to render entirely if you use any other word.

If a metric is naturally a **count** of records (an ID/key column, or anything you'd instinctively write `COUNT(...)` for) — that is exactly Rule 5's case. Use `["min", "max"]` instead of `"count"`. The underlying value shown in the chart is already computed by the SQL query (e.g. `COUNT(CustomerId)`) — `aggregation_config` only controls which further aggregation operations the frontend offers if the user re-groups the data, it does not change what's already displayed.

## 🚨 Common Mistakes to Avoid

❌ **Don't** use "count" as an aggregation value — ever:

```json
// BAD - "count" is not a valid aggregation op, will fail schema validation
{ "CustomerId": ["count", "min", "max"] }
```

```json
// GOOD - count-natured metrics use min/max instead
{ "CustomerId": ["min", "max"] }
```

❌ **Don't** include "sum" for:

* Column names containing: `Avg`, `Average`, `Mean`, `Per`, `Rate`, `Ratio`, `Percent`, `%`
* Columns with format: `percentage`, `ratio`

❌ **Don't** populate for metric_card:

```json
// BAD - metric_card doesn't need aggregation config
{
  "chart_type": "metric_card",
  "aggregation_config": {...}  // ❌ Remove this!
}
```

❌ **Don't** use generic aggregations:

```json
// BAD - Same aggregations for everything
{
  "AvgCost": ["sum", "avg", "min", "max"],  // ❌ sum is wrong!
  "TotalSpend": ["sum", "avg", "min", "max"] // ✅ OK
}
```

✅ **Do** tailor aggregations per metric:

```json
// GOOD - Different aggregations based on metric type
{
  "AvgCost": ["avg", "min", "max", "median"], // ✅ No sum
  "TotalSpend": ["sum", "avg", "min", "max"]  // ✅ Has sum
}
```

---

## 🎓 Detection Logic

Use this logic to determine valid aggregations:

```python
def get_valid_aggregations(column_name: str, column_format: str) -> list:
    name_lower = column_name.lower()

    # Case 1: Averages
    if any(x in name_lower for x in ['avg', 'average', 'mean']):
        return ["avg", "min", "max", "median"]

    # Case 2: Percentages / Ratios
    if column_format in ['percentage', 'ratio']:
        return ["avg", "min", "max", "median"]

    if any(x in name_lower for x in ['percent', '%', 'rate', 'ratio', 'per_']):
        return ["avg", "min", "max", "median"]

    # Case 3: Unique Counts / ID or key columns (never "count", never averaged)
    if any(x in name_lower for x in ['unique', 'distinct', 'id']):
        return ["min", "max"]

    # Case 4: Currency / Absolute Values
    if column_format == 'currency':
        return ["sum", "avg", "min", "max"]

    # Case 5: Regular Numbers (counts, quantities)
    if column_format == 'number':
        return ["sum", "avg", "min", "max"]

    # Case 6: Non-numeric (string-formatted) metric being counted per group —
    # e.g. a raw string/ID column used as a Y-axis metric. Cannot be summed
    # or averaged; treat as a count and use min/max, never "count" itself.
    if column_format == 'string':
        return ["min", "max"]

    # Default
    return ["avg", "min", "max"]
```

---

## ✅ Validation Checklist

Before finalizing `aggregation_config`:

* [ ] Skip entirely if `chart_type` is `metric_card`, `heatmap`, or `scatter`
* [ ] Every metric in `y_axis_columns` has an entry (for applicable chart types)
* [ ] No "sum" for averages, percentages, or ratios
* [ ] "sum" included for absolute values (revenue, spend, counts)
* [ ] Each value is a simple list of strings, not an object
