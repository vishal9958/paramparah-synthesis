import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/axios', () => ({
    default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

import apiClient from '../api/axios';
import { useVisualChartCache } from './Visualchartcache';

const get = vi.mocked(apiClient.get);
const store = () => useVisualChartCache.getState();
const innerOf = (id: string) => store().cache[id].data.chart_data as unknown as Record<string, unknown>;

beforeEach(() => {
    get.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store().clearCache();
});

describe('a pinned card in the older shape', () => {
    const old = (rows: unknown[], over: Record<string, unknown> = {}) => ({ chart_type: 'bar', table_data: rows, default_view: 'chart', ...over });

    it('is fetched once for the plain first load and served from the cache after', async () => {
        get.mockResolvedValueOnce({ data: { id: 'v1', title: 't', chart_data: old([{ n: 1 }]) } });
        await store().fetchChart('v1');
        await store().fetchChart('v1');
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith('/dashboards/chart/v1', { params: { page: 1, limit: 50 } });
    });

    it('asks the backend for a page, a search, a sort and the column filters, and replaces the table with the answer', async () => {
        get.mockResolvedValueOnce({ data: { id: 'v1', title: 't', chart_data: old([{ n: 1 }]) } });
        await store().fetchChart('v1');

        get.mockResolvedValueOnce({ data: { id: 'v1', title: 't', chart_data: old([{ n: 7 }], { default_view: undefined }) } });
        await store().fetchChart('v1', { page: 1, limit: 25, search: 'x', sortBy: 'Revenue', sortDir: 'asc', columnFilters: { Region: 'w' } }, false);

        expect(get).toHaveBeenLastCalledWith('/dashboards/chart/v1', {
            params: { page: 1, limit: 25, search: 'x', sort_by: 'Revenue', sort_dir: 'asc', column_filters: JSON.stringify({ Region: 'w' }) },
        });
        expect(innerOf('v1').table_data).toEqual([{ n: 7 }]);
        expect(innerOf('v1').default_view).toBe('chart');          // carried over: the page does not repeat it
    });

    it('a failed fetch is reported on the card', async () => {
        get.mockRejectedValueOnce({ response: { data: { message: 'gone' } } });
        expect(await store().fetchChart('v2')).toBeNull();
        expect(store().errors.v2).toBe('gone');
        expect(store().loading.v2).toBe(false);
    });
});

describe('a version 2 visual on a dashboard card', () => {
    const snap = (rows: unknown[], over: Record<string, unknown> = {}) => ({
        version: 2, title: 't', layout: 'ranking', as_of: 'x', facts: { version: 2, format: 'ranking' },
        table: { layout: 'standard', rows, schema: [], pagination: { current_page: 1, page_size: 50, total_rows: 3, total_pages: 2 } }, ...over,
    });
    const page = (rows: unknown[]) => ({ version: 2, table: { layout: 'standard', rows, schema: [], pagination: { current_page: 2, page_size: 50, total_rows: 3, total_pages: 2 } } });
    const tableOf = (id: string) => (innerOf(id).table as { rows: unknown[] });

    it('keeps its facts when a later page or a search brings only the table', async () => {
        get.mockResolvedValueOnce({ data: { id: 'v3', title: 't', chart_data: snap([{ n: 1 }]) } });
        await store().fetchChart('v3', { page: 1, limit: 50 }, false);
        expect(innerOf('v3').facts).toEqual({ version: 2, format: 'ranking' });

        get.mockResolvedValueOnce({ data: { id: 'v3', title: 't', chart_data: page([{ n: 2 }]) } });
        await store().fetchChart('v3', { page: 2, limit: 50 }, false);
        expect(tableOf('v3').rows).toEqual([{ n: 2 }]);
        expect(innerOf('v3').facts).toEqual({ version: 2, format: 'ranking' });

        get.mockResolvedValueOnce({ data: { id: 'v3', title: 't', chart_data: page([{ n: 9 }]) } });
        await store().fetchChart('v3', { page: 1, limit: 50, search: 'z' }, false);
        expect(tableOf('v3').rows).toEqual([{ n: 9 }]);
        expect(innerOf('v3').facts).toEqual({ version: 2, format: 'ranking' });
    });

    it('adds the rows of the next page when asked to append', async () => {
        get.mockResolvedValueOnce({ data: { id: 'v5', title: 't', chart_data: snap([{ n: 1 }]) } });
        await store().fetchChart('v5', { page: 1, limit: 50 }, false);
        get.mockResolvedValueOnce({ data: { id: 'v5', title: 't', chart_data: page([{ n: 2 }]) } });
        await store().fetchChart('v5', { page: 2, limit: 50 }, true);
        expect(tableOf('v5').rows).toEqual([{ n: 1 }, { n: 2 }]);
    });

    it('takes the new numbers when the card is loaded fresh', async () => {
        get.mockResolvedValueOnce({ data: { id: 'v4', title: 't', chart_data: snap([{ n: 1 }]) } });
        await store().fetchChart('v4', { page: 1, limit: 50 }, false);
        store().clearCache();
        get.mockResolvedValueOnce({ data: { id: 'v4', title: 't', chart_data: snap([{ n: 5 }], { facts: { version: 2, format: 'ranking', total: 9 } }) } });
        await store().fetchChart('v4', { page: 1, limit: 50 }, false);
        expect(tableOf('v4').rows).toEqual([{ n: 5 }]);
        expect((innerOf('v4').facts as { total: number }).total).toBe(9);
    });
});

describe('a card whose period is changed while a page is on its way', () => {
    const snap = (rows: unknown[], end: string) => ({
        version: 2, title: 'T', facts: null, time_period: { periods: [{ id: 'p1', name: 'X', range_text: `to ${end}`, start: '2026-04-01', end }] },
        table: { layout: 'standard', rows, schema: [], pagination: { current_page: 1, page_size: 50, total_rows: 9, total_pages: 2 } },
    });

    it('drops the page: it belongs to the old dates', async () => {
        get.mockResolvedValueOnce({ data: { id: 'v1', title: 't', chart_data: snap([{ r: 1 }], '2026-10-18') } });
        await store().fetchChart('v1');

        let release!: (value: unknown) => void;
        get.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }) as never);
        const paging = store().fetchChart('v1', { page: 2, limit: 50 }, true);

        // the period is changed meanwhile: the dialog's card is replaced by the one for the new dates
        store().primeCache('v1', { id: 'v1', title: 't', chart_data: snap([{ r: 7 }], '2026-10-17') as never, created_at: '' });
        release({ data: { id: 'v1', title: 't', chart_data: { version: 2, table: { layout: 'standard', rows: [{ r: 'old' }], schema: [], pagination: { current_page: 2, page_size: 50, total_rows: 9, total_pages: 2 } } } } });
        await paging;

        expect((innerOf('v1').table as { rows: unknown[] }).rows).toEqual([{ r: 7 }]);
        expect(store().loading.v1).toBe(false);
    });
});
