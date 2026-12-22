// How fresh a tile's numbers are: when they were last run, whether that is old enough to run again, and how to say it.
import { parseServerDate } from '../../utils/groupConversations';
import type { Tile } from '../../types/dashboard';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const asDate = (value: unknown): Date | null => (typeof value === 'string' ? parseServerDate(value) : null);

/**
 * When the tile's numbers were last run: its last re-run, else the moment its answer was computed (the snapshot's
 * `as_of`), else when it was pinned. Null when none is known.
 */
export function lastRunAt(tile: Pick<Tile, 'refreshed_at' | 'chart_data' | 'added_at'>): Date | null {
    const data = tile.chart_data as Record<string, unknown> | null;
    return asDate(tile.refreshed_at) ?? asDate(data?.refreshed_at) ?? asDate(data?.as_of) ?? asDate(tile.added_at);
}

/**
 * A tile is stale when its last run is older than the dashboard trusts it for (or is not known), or when its period moves
 * with the date and the date has moved since (a tile run at 23:55 is out of date at 00:05 whatever the trust window says).
 */
export function isStale(tile: Pick<Tile, 'refreshed_at' | 'chart_data' | 'added_at' | 'period_stale'>, staleAfterSeconds: number, now: number = Date.now()): boolean {
    if (tile.period_stale) return true;
    const at = lastRunAt(tile);
    return !at || (now - at.getTime()) / 1000 > staleAfterSeconds;
}

/** "just now", "5m ago", "3h ago", "2d ago" */
export function ageLabel(at: Date, now: number = Date.now()): string {
    const seconds = Math.max(0, Math.round((now - at.getTime()) / 1000));
    if (seconds < 45) return 'just now';
    if (seconds < HOUR) return `${Math.max(1, Math.round(seconds / MINUTE))}m ago`;
    if (seconds < DAY) return `${Math.round(seconds / HOUR)}h ago`;
    return `${Math.round(seconds / DAY)}d ago`;
}

/** The line under a tile's title: when it was last run, or why the last re-run failed (its numbers are then older). */
export function freshnessLine(tile: Pick<Tile, 'refreshed_at' | 'refresh_error' | 'chart_data' | 'added_at'>, now: number = Date.now()): string {
    const at = lastRunAt(tile);
    const when = at ? ageLabel(at, now) : null;
    if (tile.refresh_error) return when ? `Couldn't refresh · showing data from ${when}` : "Couldn't refresh";
    return when ? `Updated ${when}` : 'Not updated yet';
}

/** The board's own line: how long ago its oldest tile was run ("Updated 4m ago"), or null for an empty board. */
export function boardAge(tiles: Array<Pick<Tile, 'refreshed_at' | 'chart_data' | 'added_at'>>, now: number = Date.now()): string | null {
    const times = tiles.map((tile) => lastRunAt(tile)?.getTime()).filter((t): t is number => typeof t === 'number');
    if (times.length === 0) return null;
    return `Updated ${ageLabel(new Date(Math.min(...times)), now)}`;
}
