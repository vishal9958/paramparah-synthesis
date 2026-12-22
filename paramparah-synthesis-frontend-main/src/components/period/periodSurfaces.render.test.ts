// Where the period shows: the answer card (chat, the card of an open tile) and the tile on the board.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../chat/answerCard/FormatActions', () => ({
    default: (props: { period?: { text_range: string } }) => createElement('div', { id: 'actions-stub', 'data-period': props.period?.text_range ?? '' }),
}));

import FormatCard from '../chat/answerCard/FormatCard';
import TileFrame from '../dashboard/TileFrame';
import { effectiveSize, tileView } from '../dashboard/tileModel';
import { tileOf } from '../dashboard/tileFixtures';
import { readFacts } from '../chat/formats/facts';
import { RANKING_FACTS } from '../chat/formats/fixtures';
import { snapshot } from '../chat/answerCard/snapshotFixtures';
import type { Tile } from '../../types/dashboard';
import { fixedPeriod, timePeriod } from './periodFixtures';

const card = (chartData: unknown, props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FormatCard, {
        facts: readFacts(chartData), title: 'Top Campaigns by Leads', chartData, messageId: 'real-id', canAct: true, ...props,
    } as never));

describe('the answer card', () => {
    it('shows the period under the heading, with its dates', () => {
        const html = card(snapshot({ time_period: timePeriod() }));
        expect(html).toContain('This financial year to date');
        expect(html).toContain('1 Apr - 18 Oct 2026');
        expect(html.indexOf('Top Campaigns by Leads')).toBeLessThan(html.indexOf('This financial year to date'));
    });

    it('lets the user change it only when the caller offers the change and the answer allows it', () => {
        const data = snapshot({ time_period: timePeriod() });
        expect(card(data, { onEditPeriod: () => Promise.resolve({ ok: true }) })).toContain('title="Change the period"');
        expect(card(data)).not.toContain('title="Change the period"');
        const locked = snapshot({ time_period: timePeriod({ editable: false, reason: 'Its dates are in the query.' }) });
        expect(card(locked, { onEditPeriod: () => Promise.resolve({ ok: true }) })).not.toContain('title="Change the period"');
        expect(card(locked)).toContain('1 Apr - 18 Oct 2026');
    });

    it('says when the written summary is for other dates than the numbers', () => {
        const html = card(snapshot({ time_period: timePeriod({ text_range: '1 Apr - 19 Oct 2026' }) }));
        expect(html).toContain('The written summary describes 1 Apr - 18 Oct 2026.');
        expect(card(snapshot({ time_period: timePeriod() }))).not.toContain('The written summary describes');
    });

    it('hands the period to the actions, so pinning can say what the tile will do with it', () => {
        expect(card(snapshot({ time_period: timePeriod() }))).toContain('data-period="1 Apr - 18 Oct 2026"');
    });

    it('an answer with no period is exactly what it was', () => {
        const html = card(snapshot());
        expect(html).not.toContain('Time period');
        expect(html).not.toContain('The written summary describes');
        expect(html).toContain('Leader: Diwali Mega Sale');
    });
});

describe('the tile', () => {
    const frame = (tile: Tile, props: Record<string, unknown> = {}) => {
        const view = tileView(tile);
        return renderToStaticMarkup(createElement(TileFrame, {
            tile, view, size: effectiveSize(tile, view), editing: false, now: Date.parse('2026-10-18T12:00:00Z'),
            onOpen: () => undefined, onRefresh: () => undefined, onRemove: () => undefined, onRename: () => undefined, onResize: () => undefined, ...props,
        }));
    };
    const withPeriod = (period = timePeriod()) => {
        const tile = tileOf(RANKING_FACTS);
        return { ...tile, chart_data: { ...(tile.chart_data as object), time_period: period } } as Tile;
    };

    it('shows the dates the numbers are for, under the title', () => {
        const html = frame(withPeriod());
        expect(html).toContain('1 Apr - 18 Oct 2026');
        expect(html).toContain('Moves with the date.');
    });

    it('a period that stays is shown without the mark for moving', () => {
        const html = frame(withPeriod(timePeriod({ periods: [fixedPeriod()], text_range: '1 Apr 2025 - 31 Mar 2026' })));
        expect(html).toContain('1 Apr 2025 - 31 Mar 2026');
        expect(html).not.toContain('Moves with the date.');
    });

    it('can be changed from the chip when the caller allows it', () => {
        expect(frame(withPeriod(), { onEditPeriod: () => Promise.resolve({ ok: true }) })).toContain('Change period.');
        expect(frame(withPeriod())).not.toContain('Change period.');
    });

    it('cannot be changed while it is being re-run', () => {
        expect(frame(withPeriod(), { onEditPeriod: () => Promise.resolve({ ok: true }), status: 'refreshing' })).not.toContain('Change period.');
    });

    it('a tile with no period has no chip', () => {
        expect(frame(tileOf(RANKING_FACTS))).not.toContain('Time period');
    });
});
