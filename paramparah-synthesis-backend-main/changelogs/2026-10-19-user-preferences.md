# User preferences, pinned conversations and title search

**Date:** 2026-10-19
**Type:** Additive (no existing field, event or endpoint changes meaning). Two new endpoints, one new query parameter, three new response fields; **one DB migration must run before the code deploys** (see "Deploy order").
**Backend files:** new `alembic/versions/c8e1a5d3f7b2_added_user_preferences_and_pinned_conversations.py`; edited `app/models/{user,conversation}.py`, `app/schemas/{user,chat,conversation_action,__init__}.py`, `app/crud/{crud_user,crud_conversation,__init__}.py`, `app/api/endpoints/{user,conversation,conversation_action,chat}.py`, `app/services/response_format.py`, `app/services/handlers/data_query_handler.py`, `app/services/legacy/refresh.py`.

---

## Why this changed
The UI gained per-user preferences (first: which side an answer opens on, Visual or Table), a chat history people can search and pin, and an honest way to tell an *explicit* "show it as a table" from a format's own default. The preferences follow the user across browsers, so they are stored on the account, not in the browser.

---

## 1. Preferences: `users.preferences` (JSON, nullable)
Returned with the user: `GET /api/v1/users/me` (and every response that carries a `User`) now has

```json
"preferences": {"answer_view": "table", "theme": "dark", "number_format": "international"}
```
Every key is optional and `null` / missing means "the default", which the frontend owns (`visual`, no theme chosen, `indian`). `preferences` itself is `null` for a user who never saved one.

| key | values |
|---|---|
| `answer_view` | `visual` \| `table`: the side a new answer card opens on |
| `theme` | `light` \| `dark` \| `system` |
| `number_format` | `indian` (lakh / crore) \| `international` (K / M / B) |

### `PATCH /api/v1/users/me/preferences`
Send **only the keys to change**. `null` clears a key (back to the default). Returns the whole `User`, so the client replaces what it holds.

- An unknown key, or a value outside the lists above, is a `422` (the request model forbids extras). The *response* model ignores keys it does not know, so a newer deploy's extra key does not break an older one.
- The update builds a **new** dict and assigns it (`crud_user.update_preferences`): SQLAlchemy does not see an in-place change of a JSON column, so mutating `user.preferences[...]` would silently save nothing.
- Two devices changing different keys at the same moment: each PATCH merges into what is stored, so both survive. The same key: last write wins.

## 2. Explicit asks beat the preference: `chart_data.default_view_explicit`
`chart_data.default_view` is `"chart"` or `"table"` both when the *format* defaults to it (a ranking or a trend opens on the visual) and when the question *asked* for it ("as a table", "as a chart"). The UI needs to tell them apart, because the user's preference must override the first and never the second. `ResponsePlan.view_explicit` (`response_format.finalize_plan`) is true only for an explicit `view_table` / `view_chart` override, and the data handler writes `chart_data["default_view_explicit"] = true` then (absent otherwise; a refresh carries it over). It is not part of the `response_format` event.

**Answers written before this deploy do not carry the flag**, so an older "show it as a chart" answer follows a Table preference. That is the safe direction (it never hides a table the user asked for), and nothing is migrated.

## 3. Pinned conversations: `conversations.pinned_at` (datetime, nullable)
- `GET /api/v1/conversations` items now include `pinned_at` (`null` = not pinned).
- **`PUT /api/v1/conversations/{id}/pin`** with `{"pinned": true | false}` pins or unpins and returns the conversation (`ConversationInfo`). `404` when it does not exist or is not the caller's.
- Pinning does not change `updated_at`, so a pinned chat keeps its place by activity once unpinned.
- The list order is now **pinned first** (most recently pinned first), then `updated_at` descending. MySQL has no `NULLS LAST`, so the pinned-first key is `CASE WHEN pinned_at IS NULL THEN 1 ELSE 0 END`.

## 4. Title search: `GET /api/v1/conversations?search=`
`search` (at least two characters, else `422`) keeps the conversations whose **title** contains it, case-insensitively (`%` and `_` in the term are escaped, so they match themselves). `total_count` follows the filter (the number of matches). Only titles are searched: searching message text would be an unindexed `LIKE` over the large `content` column.

---

## Deploy order
1. `alembic upgrade head` (revision `c8e1a5d3f7b2`: `ALTER TABLE users ADD COLUMN preferences JSON NULL`, `ALTER TABLE conversations ADD COLUMN pinned_at DATETIME NULL`). **Before** the new backend: `get_current_user` loads the whole `users` row on every request, so new code against the old schema fails every call with "Unknown column".
2. The backend.
3. The frontend (it treats a missing `preferences` as the defaults).

Rollback: the old backend ignores the new columns, so it is safe to roll the code back and leave the migration applied. `alembic downgrade -1` drops both columns (and the preferences and pins with them).

## Notes for API clients
- A client that never sends `preferences` or `pin` and never reads `default_view_explicit` is unaffected.
- `GET /conversations` without `search` behaves as before except for the pinned-first order.
