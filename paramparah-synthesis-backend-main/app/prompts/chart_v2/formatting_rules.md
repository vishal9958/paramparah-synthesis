### 🎨 FORMATTING RULES (CONFIG GENERATOR)

You must populate the `column_formats` dictionary for **EVERY** column found in the dataset.

**Format Types:**
*   `"currency"`: For monetary values (e.g., Revenue, Price).
*   `"percentage"`: **ONLY** for values that are already scaled 0-100 (e.g., `25.5` for 25.5%).
*   `"ratio"`: **[RECOMMENDED]** For probability/fraction values between 0.0 and 1.0 (e.g., `0.25`).
    *   *Note: Select this if the column is a raw calculation like `Count / Total`.*
*   `"date"`: For full date objects or timestamps.
*   `"string"`: For names, categories, descriptions.
        *   *CRITICAL: For all Year,Ids or any column where numbers cannot be formatted to K,L,Cr, always put use string type
*   `"number"`: For counts, quantities, or plain integers, do not use number for Ids, Year columns

**Naming Convention:**
*   The keys in `column_formats` must match the exact SQL column names (case-sensitive).