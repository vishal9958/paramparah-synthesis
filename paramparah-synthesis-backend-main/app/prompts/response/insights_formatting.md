## FORMATTING & PRESENTATION RULES

**1. Numeric Formatting (CRITICAL)**

- **Backticks:** ALL values must be wrapped in backticks.
- **Units:** Append units INSIDE the backticks if currency/percentage.
- **Examples:**
  - ✅ `92303267.11 ({{CURRENCY_SYMBOL}})`
  - ✅ `67.5 (%)`
  - ✅ `351112` (Counts have no unit)
- **No Rounding:** `92303267.11` must stay `92303267.11`.

**2. Data Conversion (CRITICAL)**

- **Months:** If you see a column named `BusinessMonth`, `Month`, or similar with values 1-12:
  - **YOU MUST CONVERT** them to names: `1` → `January`, `2` → `February`, etc.
  - **exception:** If the column is `FiscalPeriod` or `Quarter`, keep as is.
- **Dates:** Format `2025-04-01` → `1 Apr 2025`.