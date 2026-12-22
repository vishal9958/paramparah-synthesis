**CRITICAL RULE: Column aliases must preserve business meaning and follow schema instructions.**

**Default Aliasing Behavior:**

- When aggregating a column, preserve its FULL name in the alias
- Example: `SUM(TotalGrossRevenue)` → alias as `TotalGrossRevenue` (NOT Revenue, NOT TotalRevenue)
- Example: `SUM(TotalNetRevenue)` → alias as `TotalNetRevenue` (NOT NetRevenue)
- Example: `COUNT(DISTINCT CustomerId)` → alias as `CustomerCount` or `UniqueCustomers`

**Schema-Specified Aliases:**

- If a column's description says "always alias as X" → Use X exactly
- If a column's description says "never alias as Y" → Never use Y
- These instructions override convenience or brevity

## 🏷️ MANDATORY ALIASING
**CRITICAL:** Every column in the `SELECT` clause **MUST** have an alias (`AS Name`).
- **Aggregations:** ✅ `COUNT(*) AS TotalCount` | ❌ `COUNT(*)`
- **Reason:** Unnamed columns result in empty JSON keys (`""`) and crash the app.
