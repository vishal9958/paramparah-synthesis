import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/dashboardService', () => ({
    fetchDashboards: vi.fn(), fetchBoard: vi.fn(), createDashboard: vi.fn(), renameDashboard: vi.fn(), duplicateDashboard: vi.fn(),
    deleteDashboard: vi.fn(), pinVisual: vi.fn(), removeTile: vi.fn(), renameTile: vi.fn(), saveLayout: vi.fn(), refreshTile: vi.fn(), editTilePeriod: vi.fn(),
}));

import * as service from '../services/dashboardService';
import { DashboardApiError, type Board, type Tile } from '../types/dashboard';
import { RANKING_FACTS } from '../components/chat/formats/fixtures';
import { tileOf } from '../components/dashboard/tileFixtures';
import { useDashboardStore } from './dashboardStore';

const api = vi.mocked(service);
const state = () => useDashboardStore.getState();

const NOW = Date.parse('2026-10-14T12:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

function boardOf(id: string, tiles: Tile[], over: Partial<Board> = {}): Board {
    return { dashboard_id: id, dashboard_name: `Board ${id}`, tiles, total: tiles.length, max_tiles: 12, stale_after_seconds: 900, refresh_concurrency: 2, ...over };
}
const tile = (id: string, over: Partial<Tile> = {}) => ({ ...tileOf(RANKING_FACTS, { id, chart_title: id, refreshed_at: ago(60) }), ...over });
const summary = (id: string, count = 0) => ({ dashboard_id: id, dashboard_name: `Board ${id}`, visuals_present: count });

// A promise the test settles by hand.
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    vi.resetAllMocks();
    vi.useRealTimers();
    useDashboardStore.getState().reset();
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('opening a dashboard', () => {
    it('loads its board and caches it, with the limits the server sent', async () => {
        api.fetchBoard.mockResolvedValue(boardOf('d1', [tile('a'), tile('b')], { max_tiles: 7 }));
        const loading = state().openDashboard('d1');
        expect(state().boardStatus.d1).toBe('loading');
        await loading;
        expect(state().boardStatus.d1).toBe('ready');
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['a', 'b']);
        expect(state().boards.d1.maxTiles).toBe(7);
    });

    it('comes back to a cached board at once and refreshes it quietly', async () => {
        api.fetchBoard.mockResolvedValueOnce(boardOf('d1', [tile('a')]));
        await state().openDashboard('d1');
        const second = deferred<Board>();
        api.fetchBoard.mockReturnValueOnce(second.promise);
        const reopening = state().openDashboard('d1');
        expect(state().boardStatus.d1).toBe('ready');           // no spinner over a board we have
        expect(state().boards.d1.tiles).toHaveLength(1);
        second.resolve(boardOf('d1', [tile('a'), tile('b')]));
        await reopening;
        expect(state().boards.d1.tiles).toHaveLength(2);
    });

    it('keeps the cached board when the quiet refresh fails', async () => {
        api.fetchBoard.mockResolvedValueOnce(boardOf('d1', [tile('a')]));
        await state().openDashboard('d1');
        api.fetchBoard.mockRejectedValueOnce(new DashboardApiError('down', 'network'));
        await state().openDashboard('d1');
        expect(state().boardStatus.d1).toBe('ready');
        expect(state().boards.d1.tiles).toHaveLength(1);
    });

    it('records why a board could not be loaded when there is none to show', async () => {
        api.fetchBoard.mockRejectedValue(new DashboardApiError("Couldn't load this dashboard.", 'network'));
        await state().openDashboard('d1');
        expect(state().boardStatus.d1).toBe('error');
        expect(state().boardErrors.d1).toBe("Couldn't load this dashboard.");
    });

    it('a slow older answer never overwrites a newer one', async () => {
        const slow = deferred<Board>();
        api.fetchBoard.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(boardOf('d1', [tile('new')]));
        const first = state().openDashboard('d1');
        await state().openDashboard('d1');
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['new']);
        slow.resolve(boardOf('d1', [tile('old')]));
        await first;
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['new']);
    });

    it('each dashboard keeps its own board (going back and forth shows no empty state)', async () => {
        api.fetchBoard.mockImplementation(async (id) => boardOf(id, [tile(`${id}-tile`)]));
        await state().openDashboard('a');
        await state().openDashboard('b');
        await state().openDashboard('a');
        expect(state().boards.a.tiles[0].id).toBe('a-tile');
        expect(state().boards.b.tiles[0].id).toBe('b-tile');
    });
});

describe('the dashboards list', () => {
    it('loads, creates (newest first), renames with a rollback, and deletes with a rollback', async () => {
        api.fetchDashboards.mockResolvedValue({ dashboards: [summary('a', 2)], total_count: 1, max_tiles: 12 });
        await state().fetchDashboards();
        expect(state().dashboardsStatus).toBe('ready');
        expect(state().maxTiles).toBe(12);

        api.createDashboard.mockResolvedValue({ dashboard_id: 'b', dashboard_name: 'New' });
        expect(await state().createDashboard('New')).toBe('b');
        expect(state().dashboards.map((d) => d.dashboard_id)).toEqual(['b', 'a']);

        api.renameDashboard.mockRejectedValueOnce(new Error('no'));
        await expect(state().renameDashboard('a', 'Renamed')).rejects.toThrow('no');
        expect(state().dashboards.find((d) => d.dashboard_id === 'a')?.dashboard_name).toBe('Board a');
        api.renameDashboard.mockResolvedValueOnce({ dashboard_id: 'a', dashboard_name: 'Renamed' });
        await state().renameDashboard('a', 'Renamed');
        expect(state().dashboards.find((d) => d.dashboard_id === 'a')?.dashboard_name).toBe('Renamed');

        api.deleteDashboard.mockRejectedValueOnce(new Error('no'));
        await expect(state().deleteDashboard('a')).rejects.toThrow('no');
        expect(state().dashboards.map((d) => d.dashboard_id)).toEqual(['b', 'a']);
        api.deleteDashboard.mockResolvedValueOnce();
        await state().deleteDashboard('a');
        expect(state().dashboards.map((d) => d.dashboard_id)).toEqual(['b']);
    });

    it('says why the list could not load', async () => {
        api.fetchDashboards.mockRejectedValue(new Error('offline'));
        await state().fetchDashboards();
        expect([state().dashboardsStatus, state().dashboardsError]).toEqual(['error', 'offline']);
    });

    it('a duplicate shows up in the list and its id comes back', async () => {
        api.duplicateDashboard.mockResolvedValue({ dashboard_id: 'copy', dashboard_name: 'Board a (copy)' });
        api.fetchDashboards.mockResolvedValue({ dashboards: [summary('copy'), summary('a')], total_count: 2, max_tiles: null });
        expect(await state().duplicateDashboard('a')).toBe('copy');
        expect(state().dashboards.map((d) => d.dashboard_id)).toEqual(['copy', 'a']);
    });

    it('deleting the open dashboard drops its board', async () => {
        api.fetchBoard.mockResolvedValue(boardOf('a', [tile('t')]));
        await state().openDashboard('a');
        api.deleteDashboard.mockResolvedValue();
        await state().deleteDashboard('a');
        expect(state().boards.a).toBeUndefined();
    });
});

describe('pinning', () => {
    beforeEach(async () => {
        api.fetchDashboards.mockResolvedValue({ dashboards: [summary('d1', 2)], total_count: 1, max_tiles: null });
        await state().fetchDashboards();
        api.fetchBoard.mockResolvedValue(boardOf('d1', [tile('a'), tile('b')]));
        await state().openDashboard('d1');
    });

    it('adds a tile: the board is dropped (it loads again with the new tile) and the count goes up', async () => {
        api.pinVisual.mockResolvedValue({ visual_id: 'new', already_pinned: false });
        const result = await state().pinVisual('d1', 'm1', 'Title');
        expect(result).toEqual({ visual_id: 'new', already_pinned: false });
        expect(state().boards.d1).toBeUndefined();
        expect(state().dashboards[0].visuals_present).toBe(3);
    });

    it('an answer that is already there changes nothing', async () => {
        api.pinVisual.mockResolvedValue({ visual_id: 'a', already_pinned: true });
        const result = await state().pinVisual('d1', 'm1', 'Title');
        expect(result.already_pinned).toBe(true);
        expect(state().boards.d1.tiles).toHaveLength(2);
        expect(state().dashboards[0].visuals_present).toBe(2);
    });

    it('a refusal reaches the caller with its code, and changes nothing', async () => {
        api.pinVisual.mockRejectedValue(new DashboardApiError('This dashboard already has 12 tiles.', 'dashboard_full', 409, 12));
        await expect(state().pinVisual('d1', 'm1', 'Title')).rejects.toMatchObject({ code: 'dashboard_full', limit: 12 });
        expect(state().boards.d1.tiles).toHaveLength(2);
        expect(state().dashboards[0].visuals_present).toBe(2);
    });
});

describe('tiles', () => {
    beforeEach(async () => {
        api.fetchDashboards.mockResolvedValue({ dashboards: [summary('d1', 3)], total_count: 1, max_tiles: null });
        await state().fetchDashboards();
        api.fetchBoard.mockResolvedValue(boardOf('d1', [tile('a'), tile('b'), tile('c')]));
        await state().openDashboard('d1');
    });

    it('removing a tile is at once, and comes back if the server refuses', async () => {
        const removing = deferred<void>();
        api.removeTile.mockReturnValueOnce(removing.promise);
        const done = state().removeTile('d1', 'b');
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['a', 'c']);
        expect(state().dashboards[0].visuals_present).toBe(2);
        removing.reject(new Error('no'));
        await expect(done).rejects.toThrow('no');
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['a', 'b', 'c']);
        expect(state().dashboards[0].visuals_present).toBe(3);
    });

    it('renaming a tile is at once, and comes back if the server refuses', async () => {
        api.renameTile.mockRejectedValueOnce(new Error('no'));
        const done = state().renameTile('d1', 'a', 'Better');
        expect(state().boards.d1.tiles[0].chart_title).toBe('Better');
        await expect(done).rejects.toThrow('no');
        expect(state().boards.d1.tiles[0].chart_title).toBe('a');
    });

    it('reordering is at once and is saved once, a moment later, whatever the number of moves', async () => {
        vi.useFakeTimers();
        api.saveLayout.mockResolvedValue();
        state().reorderTiles('d1', 'a', 'c');
        state().reorderTiles('d1', 'b', 'a');
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['c', 'a', 'b']);
        expect(state().boards.d1.tiles.map((t) => t.position)).toEqual([0, 1, 2]);
        expect(api.saveLayout).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(400);
        expect(api.saveLayout).toHaveBeenCalledTimes(1);
        expect(api.saveLayout).toHaveBeenCalledWith('d1', [{ visual_id: 'c' }, { visual_id: 'a' }, { visual_id: 'b' }]);
    });

    it('a size change is saved with the layout, with the tile in its place', async () => {
        vi.useFakeTimers();
        api.saveLayout.mockResolvedValue();
        state().setTileSize('d1', 'b', 'l');
        expect(state().boards.d1.tiles[1].size).toBe('l');
        await vi.advanceTimersByTimeAsync(400);
        expect(api.saveLayout).toHaveBeenCalledWith('d1', [{ visual_id: 'a' }, { visual_id: 'b', size: 'l' }, { visual_id: 'c' }]);
    });

    it('a layout the server refuses is reported once and the saved board is loaded again', async () => {
        vi.useFakeTimers();
        api.saveLayout.mockRejectedValue(new DashboardApiError('The layout must list every tile.', 'layout_mismatch'));
        api.fetchBoard.mockResolvedValue(boardOf('d1', [tile('a'), tile('b'), tile('c')]));
        state().reorderTiles('d1', 'a', 'c');
        await vi.advanceTimersByTimeAsync(400);
        expect(state().lastError?.message).toContain('The layout must list every tile.');
        expect(state().boards.d1.tiles.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    });

    it('flushing saves a waiting arrangement at once (leaving the page does not lose it)', async () => {
        vi.useFakeTimers();
        api.saveLayout.mockResolvedValue();
        state().reorderTiles('d1', 'a', 'b');
        await state().flushLayout('d1');
        expect(api.saveLayout).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(api.saveLayout).toHaveBeenCalledTimes(1);          // the timer was cleared
    });
});

describe('re-running tiles', () => {
    // Four tiles; a and b are stale (older than the 900 s the board trusts), c and d are fresh.
    const staleBoard = () => boardOf('d1', [
        tile('a', { refreshed_at: ago(5000) }), tile('b', { refreshed_at: ago(5000) }), tile('c', { refreshed_at: ago(60) }), tile('d', { refreshed_at: ago(60) }),
    ]);
    const pending = new Map<string, ReturnType<typeof deferred<Tile>>>();

    beforeEach(async () => {
        pending.clear();
        api.refreshTile.mockImplementation((_dashboardId, tileId) => {
            const job = deferred<Tile>();
            pending.set(tileId, job);
            return job.promise;
        });
        api.fetchBoard.mockResolvedValue(staleBoard());
        await state().openDashboard('d1');
    });

    it('runs only the stale tiles, no more at once than the server allows, and shows each one working', async () => {
        const all = Array.from({ length: 5 }, (_, i) => tile(`s${i}`, { refreshed_at: ago(5000) }));
        api.fetchBoard.mockResolvedValue(boardOf('d1', all, { refresh_concurrency: 2 }));
        await state().openDashboard('d1');

        const running = state().refreshStale('d1');
        expect([...pending.keys()]).toEqual(['s0', 's1']);
        expect(state().tileStatus).toMatchObject({ s0: 'refreshing', s1: 'refreshing', s2: 'queued', s3: 'queued', s4: 'queued' });

        pending.get('s0')!.resolve({ ...all[0], refreshed_at: ago(0) });
        await flush();
        expect([...pending.keys()]).toEqual(['s0', 's1', 's2']);
        for (const id of ['s1', 's2', 's3', 's4']) { await flush(); pending.get(id)?.resolve({ ...all.find((t) => t.id === id)!, refreshed_at: ago(0) }); }
        await running;
        expect(state().tileStatus).toEqual({});
        expect(state().boards.d1.tiles.every((t) => t.refreshed_at === ago(0))).toBe(true);
    });

    it('leaves fresh tiles alone', async () => {
        const running = state().refreshStale('d1');
        expect([...pending.keys()].sort()).toEqual(['a', 'b']);
        pending.get('a')!.resolve(tile('a')); pending.get('b')!.resolve(tile('b'));
        await running;
    });

    it('can be limited to the tiles in view', async () => {
        const running = state().refreshStale('d1', ['b', 'c']);
        expect([...pending.keys()]).toEqual(['b']);              // c is fresh
        pending.get('b')!.resolve(tile('b'));
        await running;
    });

    it('asked twice for a tile that is already queued or running, runs it once', async () => {
        const first = state().refreshStale('d1');
        const second = state().refreshStale('d1');
        expect(api.refreshTile).toHaveBeenCalledTimes(2);        // a and b, once each
        pending.get('a')!.resolve(tile('a')); pending.get('b')!.resolve(tile('b'));
        await Promise.all([first, second]);
    });

    it('Refresh all runs every tile, counts them off, and clears when done; a second ask meanwhile is ignored', async () => {
        const run = state().refreshAll('d1');
        expect(state().refreshRun).toEqual({ dashboardId: 'd1', total: 4, done: 0 });
        await state().refreshAll('d1');                          // ignored
        await flush();
        pending.get('a')!.resolve(tile('a'));
        await flush();
        expect(state().refreshRun?.done).toBe(1);
        for (const id of ['b', 'c', 'd']) { await flush(); pending.get(id)!.resolve(tile(id)); }
        await run;
        expect(state().refreshRun).toBeNull();
        expect(api.refreshTile).toHaveBeenCalledTimes(4);
    });

    it('a tile whose re-run failed on the server keeps what the server sent: its old numbers and the reason', async () => {
        const run = state().refreshStale('d1', ['a']);
        pending.get('a')!.resolve({ ...tile('a'), refresh_error: "Couldn't re-run this tile's query." });
        await run;
        expect(state().boards.d1.tiles[0].refresh_error).toBe("Couldn't re-run this tile's query.");
    });

    it('a tile the server could not be asked about says so and keeps its numbers', async () => {
        const run = state().refreshStale('d1', ['a']);
        pending.get('a')!.reject(new DashboardApiError('Something went wrong. Please try again.', 'network'));
        await run;
        const a = state().boards.d1.tiles[0];
        expect(a.refresh_error).toBe('Something went wrong. Please try again.');
        expect(a.chart_data).not.toBeNull();
        expect(state().tileStatus).toEqual({});
    });

    it('leaving for another dashboard drops what was waiting, and keeps what already runs', async () => {
        const many = Array.from({ length: 4 }, (_, i) => tile(`s${i}`, { refreshed_at: ago(5000) }));
        api.fetchBoard.mockResolvedValue(boardOf('d1', many, { refresh_concurrency: 1 }));
        await state().openDashboard('d1');
        const running = state().refreshStale('d1');
        expect([...pending.keys()]).toEqual(['s0']);
        api.fetchBoard.mockResolvedValue(boardOf('d2', [tile('x')]));
        await state().openDashboard('d2');
        expect(state().tileStatus).toEqual({ s0: 'refreshing' });
        pending.get('s0')!.resolve({ ...many[0], refreshed_at: ago(0) });
        await running;
        expect(api.refreshTile).toHaveBeenCalledTimes(1);
        expect(state().boards.d1.tiles[0].refreshed_at).toBe(ago(0));
    });
});

describe('reset', () => {
    it('forgets everything (a different user signs in)', async () => {
        api.fetchDashboards.mockResolvedValue({ dashboards: [summary('a')], total_count: 1, max_tiles: null });
        api.fetchBoard.mockResolvedValue(boardOf('a', [tile('t')]));
        await state().fetchDashboards();
        await state().openDashboard('a');
        state().reset();
        expect(state().dashboards).toEqual([]);
        expect(state().boards).toEqual({});
        expect(state().dashboardsStatus).toBe('idle');
    });

    it('cancels an arrangement that was waiting to be saved', async () => {
        vi.useFakeTimers();
        api.fetchBoard.mockResolvedValue(boardOf('a', [tile('t1'), tile('t2')]));
        await state().openDashboard('a');
        state().reorderTiles('a', 't1', 't2');
        state().reset();
        await vi.advanceTimersByTimeAsync(1000);
        expect(api.saveLayout).not.toHaveBeenCalled();
    });
});

describe('changing the period of a tile', () => {
    const edit = { period_id: 'p1', choice: { kind: 'preset' as const, id: 'last_7_days' } };
    beforeEach(async () => {
        api.fetchBoard.mockResolvedValue(boardOf('d1', [tile('a'), tile('b')]));
        await state().openDashboard('d1');
    });

    it('replaces the tile with the one for the new dates and hands back the card for the open dialog', async () => {
        const changed = tile('a', { chart_title: 'a (new dates)', period_stale: false });
        api.editTilePeriod.mockResolvedValue({ tile: changed, chart: { chart_data: { version: 2 } } });

        const result = await state().editTilePeriod('d1', 'a', edit);

        expect(api.editTilePeriod).toHaveBeenCalledWith('d1', 'a', edit);
        expect(result).toEqual({ ok: true, chart: { chart_data: { version: 2 } } });
        expect(state().boards.d1.tiles.map((t) => t.chart_title)).toEqual(['a (new dates)', 'b']);
        expect(state().tileStatus.a).toBeUndefined();
    });

    it('shows the tile as being refreshed while the query runs', async () => {
        const run = deferred<{ tile: Tile; chart: { chart_data: null } }>();
        api.editTilePeriod.mockReturnValue(run.promise);
        const editing = state().editTilePeriod('d1', 'a', edit);
        expect(state().tileStatus.a).toBe('refreshing');
        run.resolve({ tile: tile('a'), chart: { chart_data: null } });
        await editing;
        expect(state().tileStatus.a).toBeUndefined();
    });

    it('a refusal changes nothing and carries the sentence', async () => {
        api.editTilePeriod.mockRejectedValue(new DashboardApiError('The query could not run for those dates.', 'unknown', 502));
        const before = state().boards.d1.tiles;
        expect(await state().editTilePeriod('d1', 'a', edit)).toEqual({ ok: false, error: 'The query could not run for those dates.' });
        expect(state().boards.d1.tiles).toBe(before);
        expect(state().tileStatus.a).toBeUndefined();
    });

    it('waits while the tile is being re-run: its answer would put the old dates back', async () => {
        useDashboardStore.setState({ tileStatus: { a: 'queued' } });
        const result = await state().editTilePeriod('d1', 'a', edit);
        expect(result.ok).toBe(false);
        expect(api.editTilePeriod).not.toHaveBeenCalled();
    });

    it('pinning an answer tells the backend whether its period keeps moving', async () => {
        api.pinVisual.mockResolvedValue({ visual_id: 'new', already_pinned: false });
        await state().pinVisual('d1', 'm1', 'Title', 'fixed');
        expect(api.pinVisual).toHaveBeenCalledWith('d1', 'm1', 'Title', 'fixed');
        await state().pinVisual('d1', 'm2', 'Title');
        expect(api.pinVisual).toHaveBeenLastCalledWith('d1', 'm2', 'Title', undefined);
    });
});
