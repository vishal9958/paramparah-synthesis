import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Pin / Save / Export need the toast, chart and dashboard providers; here only whether they are offered matters.
vi.mock('./FormatActions', () => ({
    default: () => createElement('div', { id: 'actions-stub' }),
}));

import FormatCard from './FormatCard';
import type { Facts } from '../formats/facts';
import { LISTING_FACTS, RANKING_FACTS, TREND_FACTS } from '../formats/fixtures';

// What the backend sends for a V2 answer: the rows for the table, how to order its columns, and the facts.
const TABLE_ROWS = [
    { name: 'Diwali Mega Sale', leads: 54000 },
    { name: 'Holi Burst', leads: 51500 },
];
const chartData = (over: Record<string, unknown> = {}) => ({
    chart_type: 'bar', title: 'Top Campaigns by Leads', x_axis_key: 'name', y_axis_keys: ['leads'],
    chart_data: TABLE_ROWS, table_data: TABLE_ROWS,
    table_schema: [{ header: 'Campaign Name', accessor: 'name', type: 'string' }, { header: 'Leads', accessor: 'leads', type: 'number' }],
    pagination: { current_page: 1, page_size: 50, total_rows: 2, total_pages: 1 },
    ...over,
});

const render = (facts: Facts, data: unknown = chartData(), props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FormatCard, {
        facts, title: 'Top Campaigns by Leads', chartData: data, chartType: 'bar', messageId: 'real-id', canAct: true, ...props,
    } as never));

describe('the card on its visual', () => {
    const html = render(RANKING_FACTS);

    it('shows the visual and not the table, with the title once', () => {
        expect(html).toContain('Leader: Diwali Mega Sale');
        expect(html.split('>Top Campaigns by Leads</h4>')).toHaveLength(2);
        expect(html).not.toContain('Campaign Name');             // the table has not been opened, so it is not mounted
    });

    it('has a Visual | Table toggle with the visual pressed', () => {
        expect(html).toMatch(/aria-pressed="true"[^>]*>[^<]*<svg[^>]*>.*?<\/svg> Visual/s);
        expect(html).toMatch(/aria-pressed="false"[^>]*>[^<]*<svg[^>]*>.*?<\/svg> Table/s);
    });

    it('draws no second chart: the generic widget\'s toolbar and chart-type controls are absent', () => {
        expect(html).not.toContain('View chart');
        expect(html).not.toContain('Top / Bottom');
        expect(html).not.toContain('recharts-responsive-container');
    });
});

describe('the card asked to open on the table', () => {
    const html = render(RANKING_FACTS, chartData({ default_view: 'table' }));

    it('mounts the table with the real rows and hides the visual', () => {
        expect(html).toContain('Campaign Name');
        expect(html).toContain('Holi Burst');
        expect(html).not.toContain('Leader: Diwali Mega Sale');
    });

    it('has the table pressed in the toggle', () => {
        expect(html).toMatch(/aria-pressed="false"[^>]*>[^<]*<svg[^>]*>.*?<\/svg> Visual/s);
        expect(html).toMatch(/aria-pressed="true"[^>]*>[^<]*<svg[^>]*>.*?<\/svg> Table/s);
    });
});

describe('a list', () => {
    const html = render(LISTING_FACTS, chartData({ default_view: 'table' }));
    it('is the row count above its table, with no toggle', () => {
        expect(html).toContain('30 results');
        expect(html).toContain('Campaign Name');
        expect(html).not.toContain('aria-label="View"');
    });
    it('is a table even when the backend did not say so', () => {
        const plain = render(LISTING_FACTS, chartData());
        expect(plain).toContain('Campaign Name');
        expect(plain).not.toContain('aria-label="View"');
    });
});

describe('Pin / Save / Export', () => {
    it('are offered when the answer can be acted on', () => {
        expect(render(RANKING_FACTS)).toContain('id="actions-stub"');
    });
    it('are not offered otherwise, and the rest of the header stays', () => {
        const html = render(RANKING_FACTS, chartData(), { canAct: false });
        expect(html).not.toContain('id="actions-stub"');
        expect(html).toContain('aria-label="View"');
    });
    it('are not offered without a message id even if the caller said yes', () => {
        expect(render(RANKING_FACTS, chartData(), { messageId: undefined })).not.toContain('id="actions-stub"');
    });
    it('are offered for a list too', () => {
        expect(render(LISTING_FACTS, chartData())).toContain('id="actions-stub"');
    });
});

describe('on a dashboard', () => {
    it('opens on the visual when told to, even if the backend asked for the table', () => {
        const html = render(RANKING_FACTS, chartData({ default_view: 'table' }), { initialView: 'visual' });
        expect(html).toContain('Leader: Diwali Mega Sale');
        expect(html).not.toContain('Campaign Name');
    });
    it('has a Remove button when asked, and none otherwise', () => {
        expect(render(RANKING_FACTS, chartData(), { canAct: false, onDeleteRequest: () => undefined })).toContain('aria-label="Remove from dashboard"');
        expect(render(RANKING_FACTS)).not.toContain('Remove from dashboard');
    });
});

describe('a metric the visual leaves out', () => {
    const trend = { ...TREND_FACTS, omitted_metrics: ['Gross Spend'] } as unknown as Facts;
    it('is named, with a way into the table', () => {
        const html = render(trend);
        expect(html).toContain('Not drawn here');
        expect(html).toContain('Gross Spend');
        expect(html).toContain('Show it in the Table');
    });
});

describe('a title that is missing', () => {
    it('falls back to a plain heading', () => {
        const html = renderToStaticMarkup(createElement(FormatCard, {
            facts: RANKING_FACTS, chartData: chartData(), chartType: 'bar', messageId: 'real-id', canAct: false,
        } as never));
        expect(html).toContain('>Answer</h4>');
    });
});
