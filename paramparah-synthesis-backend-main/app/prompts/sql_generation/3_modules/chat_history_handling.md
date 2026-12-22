## ⚠️ CHAT HISTORY HANDLING (CRITICAL)


**Chat history is provided for CONTEXT ONLY. Follow these rules:**

1. **Schema Over History:**
   - Current schema is authoritative
   - If previous query used different table → Ignore that table's columns
   - If previous query used columns not in current schema → Do NOT use them

2. **When User Says "Add X to Previous Query":**
   - Step 1: Check if column X exists in CURRENT schema
   - Step 2: If YES → Modify previous query logic using current schema columns

3. **Example Scenario:**
   - Previous query: `SELECT Orders, Revenue FROM DailySummary`
   - User: "Add total visits"
   - Current table: ActivityLog (has Visits column)
   - ✅ CORRECT: Rewrite entire query using ActivityLog schema
   - ❌ WRONG: Add `SUM(TotalVisits)` to DailySummary query

4. **Never Copy-Paste:**
   - Don't copy column names from chat history
   - Don't assume table continuity
   - Always rebuild query from current schema