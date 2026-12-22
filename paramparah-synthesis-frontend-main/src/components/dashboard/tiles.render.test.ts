import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
    ALL_FACTS, ANSWER_KPIS_FACTS, BREAKDOWN_FACTS, COMPARISON_FACTS, LISTING_FACTS, RANKING_FACTS, TREND_FACTS,
} from '../chat/formats/fixtures';
import { DEFAULT_NUMBER_FORMAT, setNumberFormat } from '../../utils/numberFormat';
import type { Tile, TileSize } from '../../types/dashboard';
import { BoardError, MissingDashboard, NoDashboards, NoTiles } from './DashboardStates';
import { DashboardActions, DashboardSwitcher } from './DashboardToolbar';
import NameDialog from './NameDialog';
import TileBody from './TileBodies';
import TileFrame from './TileFrame';
import { effectiveSize, tileView } from './tileModel';
import { legacyTileOf, tileOf } from './tileFixtures';

afterEach(() => setNumberFormat(DEFAULT_NUMBER_FORMAT));

const SIZES: TileSize[] = ['s', 'w', 'm', 'l'];
const body = (tile: Tile, size: TileSize) => renderToStaticMarkup(createElement(TileBody, { view: tileView(tile), size }));
const NOW = Date.parse('2026-10-14T12:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

const frame = (tile: Tile, over: Record<string, unknown> = {}) => {
    const view = tileView(tile);
    return renderToStaticMarkup(createElement(TileFrame, {
        tile, view, size: effectiveSize(tile, view), editing: false, now: NOW,
        onOpen: () => undefined, onRefresh: () => undefined, onRemove: () => undefined, onRename: () => undefined, onResize: () => undefined, ...over,
    }));
};

describe('tile bodies', () => {
    it('draw every format the answer card knows, at every size, with something to read', () => {
        for (const facts of ALL_FACTS) {
            for (const size of SIZES) {
                const html = body(tileOf(facts), size);
                expect(html.length, `${facts.format} at ${size}`).toBeGreaterThan(60);
                expect(html, `${facts.format} at ${size}`).not.toContain('No data yet');
            }
        }
    });

    it('a lone figure shows the first of an answer\'s figures, large, and none of the others', () => {
        const html = body(tileOf(ANSWER_KPIS_FACTS), 's');
        expect(html).toContain('Revenue');
        expect(html).toContain('₹3026.82');
        expect(html).toContain('Cr');
        expect(html).toContain('text-[clamp(1.25rem');
        expect(html).not.toContain('Leads<');
        expect(html).not.toContain('more in the full view');          // one row high: no room for a note
    });

    it('a medium tile says how many figures it left out', () => {
        expect(body(tileOf(ANSWER_KPIS_FACTS), 'm')).toContain('+4 more in the full view');
    });

    it('a bigger tile shows more of the figures', () => {
        const wide = body(tileOf(ANSWER_KPIS_FACTS), 'w');
        const large = body(tileOf(ANSWER_KPIS_FACTS), 'l');
        expect((wide.match(/uppercase leading-4 tracking-wide/g) ?? []).length).toBe(3);
        expect((large.match(/uppercase leading-4 tracking-wide/g) ?? []).length).toBe(8);
    });

    it('figures follow the number format', () => {
        setNumberFormat('international');
        expect(body(tileOf(ANSWER_KPIS_FACTS), 's')).toContain('₹30.27');
    });

    it('a trend shows its headline, its change and what the change spans', () => {
        const html = body(tileOf(TREND_FACTS), 'm');
        expect(html).toContain('Total Leads');
        expect(html).toContain('42.0');
        expect(html).toContain('+23.02%');
        expect(html).toContain('April → September');
        expect(html).toContain('<span>April</span><span>October</span>');
    });

    it('a trend says whether its figure is a total or the latest value', () => {
        const summed = { ...TREND_FACTS, series: (TREND_FACTS as { series: Array<{ metric: object }> }).series.map((s) => ({ ...s, metric: { ...s.metric, aggregation: 'sum' } })) } as unknown as typeof TREND_FACTS;
        const total = body(tileOf(summed), 'm');
        expect(total).toContain('2.47');
        expect(total).toContain('>total<');
        expect(total).toContain('title="total, April → September"');
        const latest = body(tileOf(TREND_FACTS), 'm');
        expect(latest).toContain('>latest<');
        expect(body(tileOf(summed), 's')).toContain('>total<');
    });

    it('a small trend tile has no chart, a wide one has', () => {
        expect(body(tileOf(TREND_FACTS), 's')).not.toContain('recharts-responsive-container');
        expect(body(tileOf(TREND_FACTS), 'w')).toContain('recharts-responsive-container');
    });

    it('a ranking lists the top rows, with the leader first', () => {
        const html = body(tileOf(RANKING_FACTS), 'm');
        expect(html.indexOf('Diwali Mega Sale')).toBeGreaterThan(-1);
        expect(html.indexOf('Diwali Mega Sale')).toBeLessThan(html.indexOf('Holi Burst'));
        expect(html).not.toContain('Onam Fest +');        // five shown of five: nothing left over
        expect(body(tileOf(RANKING_FACTS), 's')).not.toContain('Holi Burst');
    });

    it('a breakdown shows the top share in the ring and the parts beside it', () => {
        const html = body(tileOf(BREAKDOWN_FACTS), 'm');
        expect(html).toContain('top share');
        expect(html).toContain('recharts-responsive-container');
    });

    it('a comparison shows each measure\'s latest value with its change', () => {
        const html = body(tileOf(COMPARISON_FACTS), 'm');
        expect(html).toContain('tabular-nums');
        expect(html).toMatch(/[+−]\d/);
    });

    it('a table shows its first rows, and a bigger tile says how many more there are', () => {
        const small = body(tileOf(LISTING_FACTS), 's');
        expect(small).toContain('Campaign');
        expect(small).toContain('Diwali Mega Sale');
        expect(small).not.toContain('Holi Burst');                    // one row high: one row
        expect(small).not.toContain('more rows');
        const large = body(tileOf(LISTING_FACTS), 'l');
        expect(large).toContain('Pongal');
        expect(large).toContain('+34 more rows in the full view');    // of the 40 the result has
    });

    it('an answer in the older chart shape is a table too', () => {
        const html = body(legacyTileOf(), 'l');
        expect(html).toContain('Leads');
        expect(html).toContain('54.0 K');
    });

    it('says so when there is nothing to draw', () => {
        expect(renderToStaticMarkup(createElement(TileBody, { view: { kind: 'table', table: null }, size: 'm' }))).toContain('No data yet');
        expect(renderToStaticMarkup(createElement(TileBody, { view: { kind: 'table', table: { schema: [], rows: [], total: 0 } }, size: 'm' }))).toContain('No rows');
    });
});

describe('the tile frame', () => {
    it('shows the title, when the numbers were last run, and a menu', () => {
        const html = frame(tileOf(RANKING_FACTS, { chart_title: 'Top campaigns', refreshed_at: ago(300) }));
        expect(html).toContain('Top campaigns');
        expect(html).toContain('Updated 5m ago');
        expect(html).toContain('aria-haspopup="menu"');
        expect(html).toContain('aria-label="Options for Top campaigns"');
        expect(html).not.toContain('role="menu"');                 // closed
    });

    it('says when the last re-run failed, and from when the numbers are', () => {
        const html = frame(tileOf(RANKING_FACTS, { refreshed_at: ago(7200), refresh_error: "Couldn't re-run this tile's query." }));
        expect(html).toContain("Couldn&#x27;t refresh · showing data from 2h ago");
        expect(html).toContain('text-red-600');
    });

    it('shows a tile being re-run, or waiting for its turn, instead of its age', () => {
        expect(frame(tileOf(RANKING_FACTS), { status: 'refreshing' })).toContain('Refreshing…');
        expect(frame(tileOf(RANKING_FACTS), { status: 'refreshing' })).toContain('aria-busy="true"');
        expect(frame(tileOf(RANKING_FACTS), { status: 'queued' })).toContain('Waiting to refresh');
    });

    it('has no size picker or handle outside Customize mode', () => {
        const html = frame(tileOf(RANKING_FACTS), { handle: createElement('button', { id: 'handle' }) });
        expect(html).not.toContain('id="handle"');
        expect(html).not.toContain('aria-label="Tile size"');
    });

    it('in Customize mode shows the handle and a size picker with the current size pressed', () => {
        const tile = tileOf(RANKING_FACTS, { size: 'w' });
        const html = frame(tile, { editing: true, handle: createElement('button', { id: 'handle' }) });
        expect(html).toContain('id="handle"');
        expect(html).toContain('aria-label="Tile size"');
        expect(html).toMatch(/aria-pressed="true"[^>]*title="Wide"|title="Wide"[^>]*aria-pressed="true"/);
        expect(html).toContain('border-dashed');
    });
});

describe('the toolbar', () => {
    const dashboards = [{ dashboard_id: 'a', dashboard_name: 'Sales', visuals_present: 4 }, { dashboard_id: 'b', dashboard_name: 'Marketing', visuals_present: 0 }];
    const actions = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(DashboardActions, {
        refreshRun: null, editing: false, hasTiles: true, onRefreshAll: () => undefined, onToggleEditing: () => undefined,
        onRename: () => undefined, onDuplicate: () => undefined, onDelete: () => undefined, ...over,
    }));

    it('names the open dashboard as the title, as a switcher', () => {
        const html = renderToStaticMarkup(createElement(DashboardSwitcher, { dashboards, activeId: 'a', name: 'Sales', onSelect: () => undefined, onCreate: () => undefined }));
        expect(html).toContain('Sales');
        expect(html).toContain('aria-label="Switch dashboard"');
    });

    it('offers Refresh all and Customize', () => {
        const html = actions();
        expect(html).toContain('Refresh all');
        expect(html).toContain('Customize');
        expect(html).toContain('aria-label="Dashboard options"');
    });

    it('counts the refresh off while it runs, and cannot be started twice', () => {
        const html = actions({ refreshRun: { dashboardId: 'a', total: 5, done: 1 } });
        expect(html).toContain('Refreshing 2 of 5');
        expect(html).toMatch(/<button[^>]* disabled=""[^>]*>.*Refreshing 2 of 5/s);
    });

    it('says Done while arranging, and cannot arrange an empty board', () => {
        expect(actions({ editing: true })).toContain('Done');
        expect(actions({ editing: true })).toContain('aria-pressed="true"');
        const empty = actions({ hasTiles: false });
        expect(empty.match(/ disabled=""/g)?.length).toBe(2);        // Refresh all and Customize
    });
});

describe('the states', () => {
    it('each says what happened and what to do', () => {
        const noop = () => undefined;
        const first = renderToStaticMarkup(createElement(NoDashboards, { onCreate: noop }));
        expect(first).toContain('Your answers, on one board');
        expect(first).toContain('Create your first dashboard');
        const empty = renderToStaticMarkup(createElement(NoTiles, { name: 'Sales board', onChat: noop }));
        expect(empty).toContain('Sales board is empty');
        expect(empty).toContain('Ask a question');
        expect(empty).toContain('border-dashed');                    // the sketch of a board is drawn as outlines to fill in
        const error = renderToStaticMarkup(createElement(BoardError, { message: 'It broke', onRetry: noop }));
        expect(error).toContain('It broke');
        expect(error).toContain('Try again');
        expect(renderToStaticMarkup(createElement(MissingDashboard, { onBack: noop }))).toContain('Show my dashboards');
    });

    it('both empty pages show the three steps that fill a board, and a sketch of one that is hidden from screen readers', () => {
        for (const html of [
            renderToStaticMarkup(createElement(NoDashboards, { onCreate: () => undefined })),
            renderToStaticMarkup(createElement(NoTiles, { name: 'Sales board', onChat: () => undefined })),
        ]) {
            expect(html).toContain('Ask in chat');
            expect(html).toContain('Pin the answer');
            expect(html).toContain('Keep it fresh');
            expect(html).toContain('aria-hidden="true"');
        }
    });

    it('a name dialog that is closed draws nothing', () => {
        expect(renderToStaticMarkup(createElement(NameDialog, { open: false, title: 't', label: 'l', confirmText: 'c', onSubmit: async () => undefined, onClose: () => undefined }))).toBe('');
    });
});
