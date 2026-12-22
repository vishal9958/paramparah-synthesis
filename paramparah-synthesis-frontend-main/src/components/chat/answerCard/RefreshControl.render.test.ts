import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const state = { refreshMessage: vi.fn(), refreshingId: null as string | null };
vi.mock('../../../store/chatStore', () => ({
    useChatStore: (selector: (s: unknown) => unknown) => selector(state),
}));
vi.mock('../../ui/ToastProvider', () => ({ useToast: () => ({ toast: { error: vi.fn() } }) }));

import RefreshControl from './RefreshControl';

const render = (chartData: unknown, id = 'a-1') => renderToStaticMarkup(createElement(RefreshControl, { messageId: id, chartData }));

describe('the refresh control', () => {
    it('is a button that says what it does, and that the written text is not changed', () => {
        state.refreshingId = null;
        const html = render({ chart_type: 'bar' });
        expect(html).toContain('aria-label="Refresh data"');
        expect(html).toContain('The written summary stays as it was written.');
        expect(html).not.toContain('Data refreshed');
        expect(html).not.toContain('disabled=""');
    });

    it('says when the data was refreshed, for any stored shape', () => {
        state.refreshingId = null;
        expect(render({ chart_type: 'bar', refreshed_at: '2026-10-14T15:00:00' })).toContain('Data refreshed');
        expect(render({ version: 2, refreshed_at: '2026-10-14T15:00:00', table: { rows: [] }, facts: null })).toContain('Data refreshed');
    });

    it('spins and is disabled while its own answer is refreshing', () => {
        state.refreshingId = 'a-1';
        const html = render({ chart_type: 'bar' });
        expect(html).toContain('animate-spin');
        expect(html).toContain('disabled=""');
    });

    it('is disabled (not spinning) while another answer is refreshing', () => {
        state.refreshingId = 'other';
        const html = render({ chart_type: 'bar' });
        expect(html).not.toContain('animate-spin');
        expect(html).toContain('disabled=""');
    });
});
