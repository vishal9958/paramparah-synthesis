import { describe, expect, it } from 'vitest';
import { ALL_FACTS, ANSWER_FACTS, ANSWER_KPIS_FACTS, BREAKDOWN_FACTS, COMPARISON_FACTS, LISTING_FACTS, RANKING_FACTS, TREND_FACTS } from '../chat/formats/fixtures';
import { ageLabel, boardAge, freshnessLine, isStale, lastRunAt } from './freshness';
import { layoutPayload, moveTile, renumber } from './reorder';
import { GAP_PX, ROW_PX, columnsFor, heightOf, spanOf } from './tileSizes';
import { defaultSize, effectiveSize, tileView } from './tileModel';
import { ROWS, legacyTileOf, tileOf } from './tileFixtures';

const NOW = Date.parse('2026-10-14T12:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

describe('the grid', () => {
    it('gives a board as many columns as its own width allows', () => {
        expect([null, 1400, 1000, 999, 600, 599, 320].map(columnsFor)).toEqual([4, 4, 4, 2, 2, 1, 1]);
    });

    it('never gives a tile more columns than the grid has', () => {
        expect(spanOf('l', 4)).toEqual({ cols: 4, rows: 2 });
        expect(spanOf('l', 2)).toEqual({ cols: 2, rows: 2 });
        expect(spanOf('l', 1)).toEqual({ cols: 1, rows: 2 });
        expect(spanOf('w', 1)).toEqual({ cols: 1, rows: 1 });
        expect(spanOf('s', 4)).toEqual({ cols: 1, rows: 1 });
    });

    it('is as tall as its rows and the gaps between them', () => {
        expect(heightOf('s')).toBe(ROW_PX);
        expect(heightOf('m')).toBe(2 * ROW_PX + GAP_PX);
    });
});

describe('tileView', () => {
    it('picks the body from the format of the facts', () => {
        const kinds = (facts: Parameters<typeof tileOf>[0]) => tileView(tileOf(facts)).kind;
        expect(kinds(ANSWER_FACTS)).toBe('kpi');
        expect(kinds(RANKING_FACTS)).toBe('ranking');
        expect(kinds(TREND_FACTS)).toBe('trend');
        expect(kinds(COMPARISON_FACTS)).toBe('comparison');
        expect(kinds(BREAKDOWN_FACTS)).toBe('breakdown');
        expect(kinds(LISTING_FACTS)).toBe('table');
    });

    it('draws every format the answer card knows', () => {
        for (const facts of ALL_FACTS) expect(['kpi', 'trend', 'ranking', 'breakdown', 'comparison', 'table']).toContain(tileView(tileOf(facts)).kind);
    });

    it('keeps the facts and the first rows of the table', () => {
        const view = tileView(tileOf(RANKING_FACTS));
        expect(view.facts?.format).toBe('ranking');
        expect(view.table?.rows).toEqual(ROWS);
        expect(view.table?.total).toBe(40);
        expect(view.table?.schema.map((c) => c.accessor)).toEqual(['name', 'leads']);
    });

    it('is a table for an answer with no visual, and for one in the older chart shape', () => {
        expect(tileView(tileOf(null)).kind).toBe('table');
        const old = tileView(legacyTileOf());
        expect(old.kind).toBe('table');
        expect(old.facts).toBeUndefined();
        expect(old.table?.rows).toEqual(ROWS);
        expect(old.table?.total).toBe(6);
    });

    it('does not break on a tile with no data', () => {
        expect(tileView({ chart_data: null, legacy: false })).toEqual({ kind: 'table', table: null });
        expect(tileView({ chart_data: { version: 2, table: { rows: 'x' }, facts: null }, legacy: false }).table).toBeNull();
    });
});

describe('sizes', () => {
    it('a lone figure is small, a few are wide, many are medium', () => {
        expect(defaultSize(tileView(tileOf(ANSWER_FACTS)))).toBe('w');                      // two tiles
        expect(defaultSize(tileView(tileOf(ANSWER_KPIS_FACTS)))).toBe('m');                 // ten
        const single = { ...ANSWER_FACTS, tiles: [(ANSWER_FACTS as { tiles: unknown[] }).tiles[0]] } as typeof ANSWER_FACTS;
        expect(defaultSize(tileView(tileOf(single)))).toBe('s');
    });

    it('a chart or a ranking is medium and a list is large', () => {
        expect(defaultSize(tileView(tileOf(TREND_FACTS)))).toBe('m');
        expect(defaultSize(tileView(tileOf(RANKING_FACTS)))).toBe('m');
        expect(defaultSize(tileView(tileOf(null)))).toBe('l');
    });

    it("the user's choice beats the default", () => {
        const tile = tileOf(TREND_FACTS, { size: 'l' });
        expect(effectiveSize(tile, tileView(tile))).toBe('l');
        const plain = tileOf(TREND_FACTS);
        expect(effectiveSize(plain, tileView(plain))).toBe('m');
    });
});

describe('freshness', () => {
    it('knows when a tile was last run: its re-run, else when the answer was computed, else when it was pinned', () => {
        const ran = tileOf(RANKING_FACTS, { refreshed_at: ago(300) });
        expect(lastRunAt(ran)?.getTime()).toBe(NOW - 300_000);
        expect(lastRunAt(tileOf(RANKING_FACTS))?.toISOString()).toBe('2026-10-14T06:30:00.000Z');                 // the snapshot's as_of
        expect(lastRunAt(legacyTileOf())?.toISOString()).toBe('2026-09-01T06:30:00.000Z');                       // naive = UTC, when pinned
        expect(lastRunAt({ refreshed_at: null, chart_data: null, added_at: null })).toBeNull();
    });

    it('a tile is stale when its last run is older than the dashboard trusts it, or unknown', () => {
        expect(isStale(tileOf(RANKING_FACTS, { refreshed_at: ago(60) }), 900, NOW)).toBe(false);
        expect(isStale(tileOf(RANKING_FACTS, { refreshed_at: ago(901) }), 900, NOW)).toBe(true);
        expect(isStale(tileOf(RANKING_FACTS, { refreshed_at: ago(900) }), 900, NOW)).toBe(false);
        expect(isStale({ refreshed_at: null, chart_data: null, added_at: null }, 900, NOW)).toBe(true);
    });

    it('a tile whose period moves with the date is stale as soon as the date has moved, however fresh its last run', () => {
        expect(isStale(tileOf(RANKING_FACTS, { refreshed_at: ago(60), period_stale: true }), 900, NOW)).toBe(true);
        expect(isStale(tileOf(RANKING_FACTS, { refreshed_at: ago(60), period_stale: false }), 900, NOW)).toBe(false);
        expect(isStale(tileOf(RANKING_FACTS, { refreshed_at: ago(60) }), 900, NOW)).toBe(false);
    });

    it('says how long ago in the units a person uses', () => {
        const at = (s: number) => new Date(NOW - s * 1000);
        expect([5, 44, 45, 59 * 60, 3600, 5 * 3600, 86_400, 3 * 86_400].map((s) => ageLabel(at(s), NOW))).toEqual(
            ['just now', 'just now', '1m ago', '59m ago', '1h ago', '5h ago', '1d ago', '3d ago']);
        expect(ageLabel(new Date(NOW + 5000), NOW)).toBe('just now');                                             // a clock a little ahead
    });

    it('writes the line under a tile, and says so when the last re-run failed', () => {
        expect(freshnessLine(tileOf(RANKING_FACTS, { refreshed_at: ago(300) }), NOW)).toBe('Updated 5m ago');
        expect(freshnessLine(tileOf(RANKING_FACTS, { refreshed_at: ago(7200), refresh_error: "Couldn't re-run" }), NOW)).toBe("Couldn't refresh · showing data from 2h ago");
        expect(freshnessLine({ refreshed_at: null, refresh_error: null, chart_data: null, added_at: null }, NOW)).toBe('Not updated yet');
    });

    it("the board's age is its oldest tile's", () => {
        const tiles = [tileOf(RANKING_FACTS, { refreshed_at: ago(60) }), tileOf(RANKING_FACTS, { refreshed_at: ago(3600) })];
        expect(boardAge(tiles, NOW)).toBe('Updated 1h ago');
        expect(boardAge([], NOW)).toBeNull();
    });
});

describe('arranging tiles', () => {
    const tiles = ['a', 'b', 'c', 'd'].map((id, position) => ({ ...tileOf(null), id, position }));

    it('moves a tile to another tile\'s place and shifts the rest', () => {
        expect(moveTile(tiles, 'a', 'c').map((t) => t.id)).toEqual(['b', 'c', 'a', 'd']);
        expect(moveTile(tiles, 'd', 'a').map((t) => t.id)).toEqual(['d', 'a', 'b', 'c']);
    });

    it('changes nothing for an unknown id or the same place, and never touches the list it was given', () => {
        expect(moveTile(tiles, 'a', 'a').map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
        expect(moveTile(tiles, 'x', 'a').map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
        expect(moveTile(tiles, 'a', 'x').map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
        moveTile(tiles, 'a', 'd');
        expect(tiles.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('numbers the tiles in list order', () => {
        expect(renumber(moveTile(tiles, 'a', 'c')).map((t) => [t.id, t.position])).toEqual([['b', 0], ['c', 1], ['a', 2], ['d', 3]]);
    });

    it('saves every tile in order, with a size only where one was chosen', () => {
        const sized = [{ id: 'a', size: 'l' as const }, { id: 'b', size: null }];
        expect(layoutPayload(sized)).toEqual([{ visual_id: 'a', size: 'l' }, { visual_id: 'b' }]);
    });
});
