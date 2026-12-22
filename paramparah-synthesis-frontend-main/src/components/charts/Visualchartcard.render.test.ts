import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The card's own states are what is tested: the store it reads is stood in for (a server render sees a store's initial
// state only), and the chart widget and the answer card are not drawn.
const store = vi.hoisted(() => ({
    cache: {} as Record<string, unknown>, loading: {} as Record<string, boolean>, errors: {} as Record<string, string>, fetchChart: () => undefined,
}));
vi.mock('../../store/Visualchartcache', () => ({ useVisualChartCache: () => store }));
vi.mock('./Chart', () => ({ default: () => null }));
vi.mock('../chat/answerCard/FormatCard', () => ({ default: () => null }));

import VisualChartCard from './Visualchartcard';

const render = () => renderToStaticMarkup(createElement(VisualChartCard, { chartId: 'tile-1', chartTitle: 'Leads by month' }));

beforeEach(() => {
    store.cache = {};
    store.loading = {};
    store.errors = {};
});

describe('a pinned chart card', () => {
    it('shows a loader, not an "empty" message, until its first request has settled', () => {
        // The first render, before the effect that starts the request has run: nothing cached, nothing in flight yet.
        const html = render();
        expect(html).toContain('Loading chart');
        expect(html).toContain('role="status"');
        expect(html).not.toContain('No chart data');
    });

    it('keeps showing the loader while the request is in flight', () => {
        store.loading = { 'tile-1': true };
        const html = render();
        expect(html).toContain('Loading chart');
        expect(html).not.toContain('No chart data');
    });

    it('says what went wrong, with a way to try again, when the request failed', () => {
        store.errors = { 'tile-1': 'Failed to load chart tile-1' };
        const html = render();
        expect(html).toContain('Failed to load chart tile-1');
        expect(html).toContain('Try again');
        expect(html).not.toContain('Loading chart');
    });
});
