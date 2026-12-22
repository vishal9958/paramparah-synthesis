## 🔗 MULTI-TABLE JOIN STRATEGY

This question requires data from more than one table. Apply these rules when joining:

1. **Only join tables with a known relationship.** Use the join keys/relationships already provided in the schema and business rules sections above. Never invent a join key or guess a relationship that wasn't given — if no relationship is provided between two tables, treat them as unrelated and do not force a join between them.

2. **Respect explicit join prohibitions.** If a business rule says two tables must never be joined, that is authoritative — do not join them under any circumstance, even if a plausible-looking key exists.

3. **Watch for fan-out.** Joining a "one" table to a "many" table (e.g. one entity to its many related records) before aggregating will inflate downstream sums/counts by duplicating rows. Aggregate each side to the grain the question actually needs first, then join — or join first and use `DISTINCT`/window functions where appropriate to avoid double-counting.

4. **Keep the query readable.** For 3+ tables, use clear table aliases and, where it improves clarity, a CTE per logical step rather than one dense unreadable join chain — this also makes correcting a failed query easier.

5. **Filter as early as possible.** Apply `WHERE`/date-range filters on the table they naturally belong to before joining, rather than filtering after a wide join — it's both more correct (avoids join-order surprises) and more efficient.
