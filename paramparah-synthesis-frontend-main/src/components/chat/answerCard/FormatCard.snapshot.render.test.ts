import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./FormatActions', () => ({
    default: () => createElement('div', { id: 'actions-stub' }),
}));

import FormatCard from './FormatCard';
import { readFacts } from '../formats/facts';
import { inChartData, RANKING_FACTS } from '../formats/fixtures';
import { snapshot, tableOnlySnapshot } from './snapshotFixtures';

const render = (chartData: unknown, props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FormatCard, {
        facts: readFacts(chartData), title: 'Top Campaigns by Leads', chartData, messageId: 'real-id', canAct: true, ...props,
    } as never));

describe('a version 2 answer in the card', () => {
    const html = render(snapshot());

    it('shows its visual first, with the Visual | Table toggle', () => {
        expect(html).toContain('Leader: Diwali Mega Sale');
        expect(html).toContain('aria-label="View"');
        expect(html).not.toContain('Campaign Name');                 // the table is mounted when first opened
    });

    it('opens on the table when the answer asks, with the rows of its snapshot', () => {
        const t = render(snapshot({ default_view: 'table' }));
        expect(t).toContain('Campaign Name');
        expect(t).toContain('Holi Burst');
        expect(t).not.toContain('Leader: Diwali Mega Sale');
    });

    it('offers Pin / Save / Export, and a Remove button when it sits on a dashboard', () => {
        expect(html).toContain('id="actions-stub"');
        expect(render(snapshot(), { canAct: false, onDeleteRequest: () => undefined })).toContain('Remove from dashboard');
    });
});

describe('the full screen button', () => {
    it('is on every card: a visual, a table-only answer, and one that cannot act (a dashboard or a shared page)', () => {
        for (const html of [render(snapshot()), render(tableOnlySnapshot(), { facts: undefined }), render(snapshot(), { canAct: false })]) {
            expect(html).toContain('aria-label="Full screen"');
            expect(html).toContain('aria-pressed="false"');
            expect(html).not.toContain('Exit full screen');
        }
    });

    it('sits before the actions, so the toggle and the actions keep their order', () => {
        const html = render(snapshot());
        expect(html.indexOf('aria-label="Full screen"')).toBeLessThan(html.indexOf('id="actions-stub"'));
        expect(html.indexOf('aria-label="View"')).toBeLessThan(html.indexOf('aria-label="Full screen"'));
    });

    it('does not change the card in the page: the same section, no overlay classes', () => {
        const html = render(snapshot());
        expect(html).toContain('<section');
        expect(html).not.toContain('fixed inset-0');
    });
});

describe('an answer with no visual', () => {
    const html = render(tableOnlySnapshot(), { facts: undefined });

    it('is its table: the rows are there at once and there is nothing to toggle', () => {
        expect(html).toContain('Campaign Name');
        expect(html).toContain('Diwali Mega Sale');
        expect(html).not.toContain('aria-label="View"');
        expect(html).not.toContain('Leader:');
    });

    it('still has its title once and the actions', () => {
        expect(html.split('>Top Campaigns by Leads</h4>')).toHaveLength(2);
        expect(html).toContain('id="actions-stub"');
    });
});

describe('an earlier formatted answer', () => {
    it('renders exactly as before', () => {
        const old = inChartData(RANKING_FACTS, {
            table_data: [{ name: 'A', leads: 1 }], table_schema: [{ header: 'Campaign Name', accessor: 'name', type: 'string' }],
        });
        const h = render(old);
        expect(h).toContain('Leader: Diwali Mega Sale');
        expect(h).toContain('aria-label="View"');
    });
});
