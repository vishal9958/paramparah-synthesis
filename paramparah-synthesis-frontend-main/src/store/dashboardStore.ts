// src/store/dashboardStore.ts
//
// The user's dashboards and the board of each one they opened. Every board is cached by dashboard id, so coming back to
// one paints at once and is revalidated quietly; a tile's numbers are the last run the backend stored, and tiles whose
// last run is old are re-run in the background through a queue that never asks the source database for more than the
// server's limit at a time.
//
// Which dashboard is open is the page's route, not state here. Arrangement changes (order, sizes) apply at once and are
// saved a moment later in one request.

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { createRefreshQueue } from '../components/dashboard/refreshQueue';
import { isStale } from '../components/dashboard/freshness';
import { layoutPayload, moveTile, renumber } from '../components/dashboard/reorder';
import * as service from '../services/dashboardService';
import { DashboardApiError, type Board, type DashboardSummary, type PinResult, type Tile, type TileSize } from '../types/dashboard';
import type { PeriodEditRequest, PeriodMode, TilePeriodOutcome } from '../types/period';

export interface BoardState {
    name: string;
    tiles: Tile[];
    maxTiles: number;
    staleAfterSeconds: number;
    refreshConcurrency: number;
    loadedAt: number;
}

export type BoardStatus = 'loading' | 'ready' | 'error';
// A tile waiting for its re-run, or being re-run.
export type TileStatus = 'queued' | 'refreshing';

export interface RefreshRun {
    dashboardId: string;
    total: number;
    done: number;
}

interface DashboardState {
    dashboards: DashboardSummary[];
    dashboardsStatus: 'idle' | 'loading' | 'ready' | 'error';
    dashboardsError: string | null;
    // The most tiles a dashboard takes, as the list endpoint says (null until it was loaded).
    maxTiles: number | null;
    boards: Record<string, BoardState>;
    boardStatus: Record<string, BoardStatus>;
    boardErrors: Record<string, string>;
    tileStatus: Record<string, TileStatus>;
    // "Refresh all" in progress (background re-runs of stale tiles are not tracked here).
    refreshRun: RefreshRun | null;
    // The last failure that happened with no one waiting on it (a layout save); the page shows it once.
    lastError: { id: number; message: string } | null;

    fetchDashboards: () => Promise<void>;
    openDashboard: (dashboardId: string) => Promise<void>;
    createDashboard: (name: string) => Promise<string>;
    renameDashboard: (dashboardId: string, name: string) => Promise<void>;
    duplicateDashboard: (dashboardId: string) => Promise<string>;
    deleteDashboard: (dashboardId: string) => Promise<void>;
    pinVisual: (dashboardId: string, messageId: string, title: string, periodMode?: PeriodMode) => Promise<PinResult>;
    removeTile: (dashboardId: string, tileId: string) => Promise<void>;
    renameTile: (dashboardId: string, tileId: string, title: string) => Promise<void>;
    setTileSize: (dashboardId: string, tileId: string, size: TileSize) => void;
    reorderTiles: (dashboardId: string, activeId: string, overId: string) => void;
    flushLayout: (dashboardId: string) => Promise<void>;
    refreshTile: (dashboardId: string, tileId: string) => Promise<void>;
    // Changes the period a tile is for and re-runs it (no LLM call; nothing changes if the query fails). The tile on the
    // board is replaced; the full first page that came back is for the card of the open dialog (the caller puts it there).
    editTilePeriod: (dashboardId: string, tileId: string, request: PeriodEditRequest) => Promise<TilePeriodOutcome>;
    refreshAll: (dashboardId: string) => Promise<void>;
    // Re-runs the tiles (all of them, or the ones named) whose last run is older than the board trusts it for.
    refreshStale: (dashboardId: string, tileIds?: string[]) => Promise<void>;
    reset: () => void;
}

const LAYOUT_SAVE_DELAY_MS = 400;
const DASHBOARDS_PAGE = 100;
const keyOf = (dashboardId: string, tileId: string) => `${dashboardId}/${tileId}`;
const messageOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

const initial = () => ({
    dashboards: [] as DashboardSummary[],
    dashboardsStatus: 'idle' as const,
    dashboardsError: null,
    maxTiles: null as number | null,
    boards: {} as Record<string, BoardState>,
    boardStatus: {} as Record<string, BoardStatus>,
    boardErrors: {} as Record<string, string>,
    tileStatus: {} as Record<string, TileStatus>,
    refreshRun: null as RefreshRun | null,
    lastError: null as DashboardState['lastError'],
});

const boardOf = (board: Board): BoardState => ({
    name: board.dashboard_name,
    tiles: board.tiles,
    maxTiles: board.max_tiles,
    staleAfterSeconds: board.stale_after_seconds,
    refreshConcurrency: board.refresh_concurrency,
    loadedAt: Date.now(),
});

export const useDashboardStore = create<DashboardState>()(
    devtools(
        (set, get) => {
            // The newest request for a board wins: a slow older answer never overwrites a newer one.
            const boardSeq = new Map<string, number>();
            const layoutTimers = new Map<string, ReturnType<typeof setTimeout>>();
            let errorSeq = 0;

            const reportError = (message: string) => set({ lastError: { id: ++errorSeq, message } }, false, 'dashboards/error');

            const updateBoard = (dashboardId: string, change: (board: BoardState) => BoardState) =>
                set((state) => (state.boards[dashboardId] ? { boards: { ...state.boards, [dashboardId]: change(state.boards[dashboardId]) } } : state), false, 'dashboards/updateBoard');

            const updateTile = (dashboardId: string, tileId: string, change: (tile: Tile) => Tile) =>
                updateBoard(dashboardId, (board) => ({ ...board, tiles: board.tiles.map((tile) => (tile.id === tileId ? change(tile) : tile)) }));

            const setTileStatus = (tileId: string, status: TileStatus | null) =>
                set((state) => {
                    const next = { ...state.tileStatus };
                    if (status) next[tileId] = status;
                    else delete next[tileId];
                    return { tileStatus: next };
                }, false, 'dashboards/tileStatus');

            const countInList = (dashboardId: string, change: (count: number) => number) =>
                set((state) => ({
                    dashboards: state.dashboards.map((d) => (d.dashboard_id === dashboardId ? { ...d, visuals_present: Math.max(0, change(d.visuals_present)) } : d)),
                }), false, 'dashboards/count');

            // ── re-running tiles ─────────────────────────────────────────────────────────────────────────────
            const queue = createRefreshQueue(async (key) => {
                const [dashboardId, tileId] = key.split('/');
                setTileStatus(tileId, 'refreshing');
                try {
                    const fresh = await service.refreshTile(dashboardId, tileId);
                    updateTile(dashboardId, tileId, () => fresh);
                } catch (error) {
                    // The server was not reached (or refused): the tile keeps its numbers and says so.
                    updateTile(dashboardId, tileId, (tile) => ({ ...tile, refresh_error: messageOf(error, "Couldn't refresh this tile.") }));
                } finally {
                    setTileStatus(tileId, null);
                    set((state) => (state.refreshRun?.dashboardId === dashboardId ? { refreshRun: { ...state.refreshRun, done: state.refreshRun.done + 1 } } : state), false, 'dashboards/refreshProgress');
                }
            }, 3);

            const enqueue = (dashboardId: string, tileIds: string[]): Promise<void[]> => {
                const waiting = tileIds.filter((id) => !get().tileStatus[id]);
                waiting.forEach((id) => setTileStatus(id, 'queued'));
                return Promise.all(tileIds.map((id) => queue.enqueue(keyOf(dashboardId, id))));
            };

            // ── saving the arrangement ───────────────────────────────────────────────────────────────────────
            const scheduleLayoutSave = (dashboardId: string) => {
                clearTimeout(layoutTimers.get(dashboardId));
                layoutTimers.set(dashboardId, setTimeout(() => { void get().flushLayout(dashboardId); }, LAYOUT_SAVE_DELAY_MS));
            };

            return {
                ...initial(),

                fetchDashboards: async () => {
                    set({ dashboardsStatus: 'loading', dashboardsError: null }, false, 'dashboards/fetch');
                    try {
                        const page = await service.fetchDashboards(0, DASHBOARDS_PAGE);
                        set({ dashboards: page.dashboards, maxTiles: page.max_tiles, dashboardsStatus: 'ready' }, false, 'dashboards/fetched');
                    } catch (error) {
                        set({ dashboardsStatus: 'error', dashboardsError: messageOf(error, "Couldn't load your dashboards.") }, false, 'dashboards/fetchFailed');
                    }
                },

                openDashboard: async (dashboardId) => {
                    // What was queued for another dashboard is not needed any more; what is running finishes and is kept.
                    const dropped = queue.cancelQueued((key) => !key.startsWith(`${dashboardId}/`));
                    dropped.forEach((key) => setTileStatus(key.split('/')[1], null));
                    set((state) => ({ refreshRun: state.refreshRun && state.refreshRun.dashboardId !== dashboardId ? null : state.refreshRun }), false, 'dashboards/open');

                    // An arrangement not yet saved goes first, so the board that comes back has it.
                    if (layoutTimers.has(dashboardId)) await get().flushLayout(dashboardId);

                    const seq = (boardSeq.get(dashboardId) ?? 0) + 1;
                    boardSeq.set(dashboardId, seq);
                    const cached = !!get().boards[dashboardId];
                    if (!cached) set((state) => ({ boardStatus: { ...state.boardStatus, [dashboardId]: 'loading' } }), false, 'dashboards/boardLoading');
                    try {
                        const board = await service.fetchBoard(dashboardId);
                        if (boardSeq.get(dashboardId) !== seq) return;
                        queue.setConcurrency(board.refresh_concurrency);
                        set((state) => ({
                            boards: { ...state.boards, [dashboardId]: boardOf(board) },
                            boardStatus: { ...state.boardStatus, [dashboardId]: 'ready' },
                        }), false, 'dashboards/boardLoaded');
                        countInList(dashboardId, () => board.total);
                    } catch (error) {
                        if (boardSeq.get(dashboardId) !== seq) return;
                        // With a cached board the user keeps seeing it; without one, the page shows the error and a retry.
                        if (!cached || (error instanceof DashboardApiError && error.code === 'dashboard_not_found')) {
                            set((state) => ({
                                boardStatus: { ...state.boardStatus, [dashboardId]: 'error' },
                                boardErrors: { ...state.boardErrors, [dashboardId]: messageOf(error, "Couldn't load this dashboard.") },
                            }), false, 'dashboards/boardFailed');
                        }
                    }
                },

                createDashboard: async (name) => {
                    const created = await service.createDashboard(name);
                    set((state) => ({ dashboards: [{ dashboard_id: created.dashboard_id, dashboard_name: created.dashboard_name, visuals_present: 0 }, ...state.dashboards] }), false, 'dashboards/created');
                    return created.dashboard_id;
                },

                renameDashboard: async (dashboardId, name) => {
                    const before = get().dashboards.find((d) => d.dashboard_id === dashboardId)?.dashboard_name;
                    const apply = (value: string) => {
                        set((state) => ({ dashboards: state.dashboards.map((d) => (d.dashboard_id === dashboardId ? { ...d, dashboard_name: value } : d)) }), false, 'dashboards/rename');
                        updateBoard(dashboardId, (board) => ({ ...board, name: value }));
                    };
                    apply(name);
                    try {
                        const saved = await service.renameDashboard(dashboardId, name);
                        apply(saved.dashboard_name);
                    } catch (error) {
                        if (before !== undefined) apply(before);
                        throw error;
                    }
                },

                duplicateDashboard: async (dashboardId) => {
                    const copy = await service.duplicateDashboard(dashboardId);
                    await get().fetchDashboards();
                    return copy.dashboard_id;
                },

                deleteDashboard: async (dashboardId) => {
                    const before = get();
                    clearTimeout(layoutTimers.get(dashboardId));
                    layoutTimers.delete(dashboardId);
                    set((state) => {
                        const boards = { ...state.boards };
                        delete boards[dashboardId];
                        return { dashboards: state.dashboards.filter((d) => d.dashboard_id !== dashboardId), boards };
                    }, false, 'dashboards/delete');
                    try {
                        await service.deleteDashboard(dashboardId);
                    } catch (error) {
                        set({ dashboards: before.dashboards, boards: before.boards }, false, 'dashboards/deleteRevert');
                        throw error;
                    }
                },

                pinVisual: async (dashboardId, messageId, title, periodMode) => {
                    const result = await service.pinVisual(dashboardId, messageId, title, periodMode);
                    if (!result.already_pinned) {
                        // The board is out of date: drop it, so the next open loads it with the new tile.
                        set((state) => {
                            const boards = { ...state.boards };
                            delete boards[dashboardId];
                            return { boards };
                        }, false, 'dashboards/pinned');
                        countInList(dashboardId, (count) => count + 1);
                    }
                    return result;
                },

                removeTile: async (dashboardId, tileId) => {
                    const before = get().boards[dashboardId];
                    updateBoard(dashboardId, (board) => ({ ...board, tiles: board.tiles.filter((tile) => tile.id !== tileId) }));
                    countInList(dashboardId, (count) => count - 1);
                    try {
                        await service.removeTile(dashboardId, tileId);
                    } catch (error) {
                        if (before) set((state) => ({ boards: { ...state.boards, [dashboardId]: before } }), false, 'dashboards/removeRevert');
                        countInList(dashboardId, (count) => count + 1);
                        throw error;
                    }
                },

                renameTile: async (dashboardId, tileId, title) => {
                    const before = get().boards[dashboardId]?.tiles.find((tile) => tile.id === tileId)?.chart_title;
                    updateTile(dashboardId, tileId, (tile) => ({ ...tile, chart_title: title }));
                    try {
                        await service.renameTile(dashboardId, tileId, title);
                    } catch (error) {
                        if (before !== undefined) updateTile(dashboardId, tileId, (tile) => ({ ...tile, chart_title: before }));
                        throw error;
                    }
                },

                setTileSize: (dashboardId, tileId, size) => {
                    updateTile(dashboardId, tileId, (tile) => ({ ...tile, size }));
                    scheduleLayoutSave(dashboardId);
                },

                reorderTiles: (dashboardId, activeId, overId) => {
                    updateBoard(dashboardId, (board) => ({ ...board, tiles: renumber(moveTile(board.tiles, activeId, overId)) }));
                    scheduleLayoutSave(dashboardId);
                },

                flushLayout: async (dashboardId) => {
                    clearTimeout(layoutTimers.get(dashboardId));
                    layoutTimers.delete(dashboardId);
                    const board = get().boards[dashboardId];
                    if (!board) return;
                    try {
                        await service.saveLayout(dashboardId, layoutPayload(board.tiles));
                    } catch (error) {
                        reportError(`${messageOf(error, "Couldn't save the layout.")} The board was put back as it was saved.`);
                        // What the server holds is the truth: load it again (the board stays on screen until it arrives).
                        await get().openDashboard(dashboardId);
                    }
                },

                refreshTile: async (dashboardId, tileId) => {
                    await enqueue(dashboardId, [tileId]);
                },

                editTilePeriod: async (dashboardId, tileId, request) => {
                    // A re-run of this tile is under way: its answer would land after the edit and put the old dates back.
                    if (get().tileStatus[tileId]) return { ok: false, error: 'This tile is being refreshed. Try again in a moment.' };
                    setTileStatus(tileId, 'refreshing');
                    try {
                        const { tile, chart } = await service.editTilePeriod(dashboardId, tileId, request);
                        updateTile(dashboardId, tileId, () => tile);
                        return { ok: true, chart };
                    } catch (error) {
                        return { ok: false, error: messageOf(error, "Couldn't change the period. Please try again.") };
                    } finally {
                        setTileStatus(tileId, null);
                    }
                },

                refreshAll: async (dashboardId) => {
                    const board = get().boards[dashboardId];
                    if (!board || board.tiles.length === 0 || get().refreshRun?.dashboardId === dashboardId) return;
                    const ids = board.tiles.map((tile) => tile.id);
                    set({ refreshRun: { dashboardId, total: ids.length, done: 0 } }, false, 'dashboards/refreshAll');
                    await enqueue(dashboardId, ids);
                    set((state) => (state.refreshRun?.dashboardId === dashboardId ? { refreshRun: null } : state), false, 'dashboards/refreshAllDone');
                },

                refreshStale: async (dashboardId, tileIds) => {
                    const board = get().boards[dashboardId];
                    if (!board) return;
                    const status = get().tileStatus;
                    const due = board.tiles
                        .filter((tile) => (!tileIds || tileIds.includes(tile.id)) && !status[tile.id] && isStale(tile, board.staleAfterSeconds))
                        .map((tile) => tile.id);
                    if (due.length > 0) await enqueue(dashboardId, due);
                },

                reset: () => {
                    layoutTimers.forEach((timer) => clearTimeout(timer));
                    layoutTimers.clear();
                    boardSeq.clear();
                    queue.cancelQueued();
                    set(initial(), false, 'dashboards/reset');
                },
            };
        },
        { name: 'DashboardStore' }
    )
);
