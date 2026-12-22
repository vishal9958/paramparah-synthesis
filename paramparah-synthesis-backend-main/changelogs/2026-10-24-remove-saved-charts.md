# Saved Charts removed

**Date:** 2026-10-24
**Type:** Removal. **Destructive migration `b5e9c1d7a3f6` drops the `saved_charts` table and its data.** Run it before deploying the backend that no longer has the model; deploy the frontend after the backend.

## Why
The dashboard (tiles, rolling periods, refresh, layout, "Change period") replaced what Saved Charts did, which was the same job with less: a copy of one answer that could be shared. Keeping both meant every feature (the time period most recently) had to be built twice.

## What is gone
- `/api/v1/charts`: create, list, get, delete, rename (`PATCH .../title`), export, and `PUT .../period` (`app/api/endpoints/chart.py`, `crud/crud_chart.py`, `schemas/chart.py`).
- The public share link `GET /shared-chart/{id}` (a link lasted two days).
- `models/saved_chart.py` and `Message.saved_charts`.
- The table `saved_charts`.

## What stays
Pinning an answer to a dashboard (`POST /dashboards/{id}/visuals` copies from the **message**, never from a saved chart), the tile endpoints, sharing a conversation or a message, `GET /chat/{id}/export`, and the answers in every chat.

## Deploy / rollback
1. Back up `saved_charts` if anyone needs it (`SELECT * FROM saved_charts`).
2. `alembic upgrade head` (one head: `b5e9c1d7a3f6`, after `a7c3e9f1b5d2`).
3. Deploy the backend, then the frontend (which no longer calls `/charts`). An old frontend still open in a browser gets 404s from the Saved Charts page until it reloads.
Rollback: `alembic downgrade a7c3e9f1b5d2` recreates the **empty** table; the data is not restored. Redeploy the previous backend.
