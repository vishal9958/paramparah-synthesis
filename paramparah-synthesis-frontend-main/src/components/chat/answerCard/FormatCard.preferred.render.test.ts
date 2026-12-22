import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Pin / Save / Export need the toast, chart and dashboard providers; here only the preferred-view handling matters.
vi.mock('./FormatActions', () => ({
    default: () => createElement('div', { id: 'actions-stub' }),
}));

import FormatCard from './FormatCard';
import { LISTING_FACTS, RANKING_FACTS } from '../formats/fixtures';

const ROWS = [{ name: 'Diwali Mega Sale', leads: 54000 }, { name: 'Holi Burst', leads: 51500 }];
const chartData = (over: Record<string, unknown> = {}) => ({
    chart_type: 'bar', title: 'Top Campaigns by Leads', chart_data: ROWS, table_data: ROWS,
    table_schema: [{ header: 'Campaign Name', accessor: 'name', type: 'string' }, { header: 'Leads', accessor: 'leads', type: 'number' }],
    pagination: { current_page: 1, page_size: 50, total_rows: 2, total_pages: 1 },
    ...over,
});

const render = (props: Record<string, unknown>, data: unknown = chartData()) =>
    renderToStaticMarkup(createElement(FormatCard, {
        facts: RANKING_FACTS, title: 'Top Campaigns by Leads', chartData: data, chartType: 'bar', messageId: 'real-id', canAct: true, ...props,
    } as never));

describe('a card with a preferred view', () => {
    it('opens on the table when that is the preference', () => {
        const html = render({ preferredView: 'table' });
        expect(html).toContain('Campaign Name');                 // the table is mounted
        expect(html).not.toContain('Leader: Diwali Mega Sale');  // the visual is not shown
    });

    it('opens on the visual when that is the preference, even where the format would default to the table', () => {
        const html = render({ preferredView: 'visual' }, chartData({ default_view: 'table' }));
        expect(html).toContain('Leader: Diwali Mega Sale');
        expect(html).not.toContain('Campaign Name');
    });

    it('keeps what the question asked for, whatever the preference', () => {
        const html = render({ preferredView: 'table' }, chartData({ default_view: 'chart', default_view_explicit: true }));
        expect(html).toContain('Leader: Diwali Mega Sale');
        expect(html).not.toContain('Campaign Name');
    });

    it('a pinned side still beats the preference (a dashboard card opens on the visual)', () => {
        const html = render({ preferredView: 'table', initialView: 'visual' });
        expect(html).toContain('Leader: Diwali Mega Sale');
    });
});

describe('the Always open on button', () => {
    const save = () => undefined;

    it('is not offered while the card shows the side the user prefers', () => {
        expect(render({ preferredView: 'visual', onSetPreferredView: save })).not.toContain('Always open on');
        expect(render({ preferredView: 'table', onSetPreferredView: save })).not.toContain('Always open on');
    });

    it('is offered when the card opened on a side other than the preference (a question asked for the table)', () => {
        const html = render({ preferredView: 'visual', onSetPreferredView: save }, chartData({ default_view: 'table', default_view_explicit: true }));
        expect(html).toContain('Always open on Table');
    });

    it('is not offered where the page cannot save a preference', () => {
        const html = render({ preferredView: 'visual' }, chartData({ default_view: 'table', default_view_explicit: true }));
        expect(html).not.toContain('Always open on');
    });

    it('is not offered for a list, which has only its table', () => {
        expect(render({ facts: LISTING_FACTS, preferredView: 'visual', onSetPreferredView: save })).not.toContain('Always open on');
    });
});
