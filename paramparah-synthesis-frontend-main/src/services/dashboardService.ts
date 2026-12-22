// src/services/dashboardService.ts
//
// The dashboard endpoints (paramparah-backend app/api/endpoints/dashboard.py) as plain async functions. A refusal
// becomes a DashboardApiError carrying the backend's code and its sentence, so the UI can tell "this dashboard is
// full" from "that answer is not finished" instead of showing a generic failure.
import apiClient from '../api/axios';
import type { PeriodEditRequest, PeriodMode } from '../types/period';
import { DashboardApiError, type Board, type DashboardErrorCode, type DashboardSummary, type PinResult, type Tile, type TileSize } from '../types/dashboard';

const CODES: readonly string[] = [
    'dashboard_full', 'dashboard_not_found', 'message_not_found', 'answer_not_ready', 'no_query', 'layout_mismatch',
];

interface ErrorDetail { code?: string; message?: string; limit?: number }

/** What went wrong, from an axios error: the backend's `detail` is either {code, message, ...} or a plain sentence. */
export function toDashboardError(error: unknown, fallback = 'Something went wrong. Please try again.'): DashboardApiError {
    const response = (error as { response?: { status?: number; data?: { detail?: unknown } } } | undefined)?.response;
    if (!response) return new DashboardApiError(fallback, 'network');
    const detail = response.data?.detail;
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        const { code, message, limit } = detail as ErrorDetail;
        const known = code && CODES.includes(code) ? (code as DashboardErrorCode) : 'unknown';
        return new DashboardApiError(message || fallback, known, response.status, limit);
    }
    return new DashboardApiError(typeof detail === 'string' && detail ? detail : fallback, 'unknown', response.status);
}

async function run<T>(request: () => Promise<T>, fallback?: string): Promise<T> {
    try {
        return await request();
    } catch (error) {
        throw toDashboardError(error, fallback);
    }
}

export interface DashboardPage {
    dashboards: DashboardSummary[];
    total_count: number;
    // The most tiles a dashboard takes (null from a backend that does not say).
    max_tiles: number | null;
}

export const fetchDashboards = (skip = 0, limit = 50, search?: string): Promise<DashboardPage> =>
    run(async () => {
        const { data } = await apiClient.get('/dashboards', { params: { skip, limit, ...(search ? { search } : {}) } });
        return { dashboards: data.dashboards ?? [], total_count: data.total_count ?? (data.dashboards ?? []).length, max_tiles: data.max_tiles ?? null };
    }, "Couldn't load your dashboards.");

export const fetchBoard = (dashboardId: string): Promise<Board> =>
    run(async () => (await apiClient.get<Board>(`/dashboards/${dashboardId}/tiles`)).data, "Couldn't load this dashboard.");

export const createDashboard = (name: string): Promise<{ dashboard_id: string; dashboard_name: string }> =>
    run(async () => (await apiClient.post('/dashboards', { dashboard_name: name })).data, "Couldn't create the dashboard.");

export const renameDashboard = (dashboardId: string, name: string): Promise<{ dashboard_id: string; dashboard_name: string }> =>
    run(async () => (await apiClient.patch(`/dashboards/${dashboardId}`, { dashboard_name: name })).data, "Couldn't rename the dashboard.");

export const duplicateDashboard = (dashboardId: string): Promise<{ dashboard_id: string; dashboard_name: string }> =>
    run(async () => (await apiClient.post(`/dashboards/${dashboardId}/duplicate`)).data, "Couldn't duplicate the dashboard.");

export const deleteDashboard = (dashboardId: string): Promise<void> =>
    run(async () => { await apiClient.delete(`/dashboards/${dashboardId}`); }, "Couldn't delete the dashboard.");

/**
 * Pins an answer. Resolves with `already_pinned` when it was on the dashboard already; rejects with the backend's reason.
 * `periodMode` is for an answer whose period moves with the date: "rolling" (the backend's default) keeps it moving at every
 * refresh, "fixed" keeps the dates it has now.
 */
export const pinVisual = (dashboardId: string, messageId: string, title: string, periodMode?: PeriodMode): Promise<PinResult> =>
    run(async () => {
        const { data } = await apiClient.post(`/dashboards/${dashboardId}/visuals`, {
            message_id: messageId, chart_title: title, ...(periodMode ? { period_mode: periodMode } : {}),
        });
        return { visual_id: data.visual_id, already_pinned: !!data.already_pinned };
    }, "Couldn't pin this answer.");

export const removeTile = (dashboardId: string, visualId: string): Promise<void> =>
    run(async () => { await apiClient.delete(`/dashboards/${dashboardId}/visuals/${visualId}`); }, "Couldn't remove the tile.");

export const renameTile = (dashboardId: string, visualId: string, title: string): Promise<void> =>
    run(async () => { await apiClient.patch(`/dashboards/${dashboardId}/visuals/${visualId}`, { chart_title: title }); }, "Couldn't rename the tile.");

/** Every tile of the dashboard, in the order they now go; `size` only where it changed. */
export const saveLayout = (dashboardId: string, tiles: Array<{ visual_id: string; size?: TileSize }>): Promise<void> =>
    run(async () => { await apiClient.put(`/dashboards/${dashboardId}/layout`, { tiles }); }, "Couldn't save the layout.");

/** Re-runs one tile's query. Resolves with the tile either way: a failed run carries `refresh_error` and the old numbers. */
export const refreshTile = (dashboardId: string, visualId: string, signal?: AbortSignal): Promise<Tile> =>
    run(async () => (await apiClient.post<Tile>(`/dashboards/${dashboardId}/visuals/${visualId}/refresh`, undefined, { signal })).data, "Couldn't refresh the tile.");

/**
 * Changes the period a tile is for and re-runs its query (no LLM call; the tile is unchanged if the query fails, with the
 * backend's sentence in the rejection). Resolves with the tile as the board draws it and the full first page of its answer.
 */
export const editTilePeriod = (
    dashboardId: string, visualId: string, body: PeriodEditRequest,
): Promise<{ tile: Tile; chart: { chart_data: Record<string, unknown> | null } }> =>
    run(async () => (await apiClient.put(`/dashboards/${dashboardId}/visuals/${visualId}/period`, body)).data, "Couldn't change the period. Please try again.");
