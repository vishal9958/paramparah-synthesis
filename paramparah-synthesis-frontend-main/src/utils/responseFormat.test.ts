import { describe, expect, it } from 'vitest';
import { carryDefaultView, isExplicitView, normalizeResponseFormat, readDefaultView, resolveInitialView } from './responseFormat';
import { RANKING_FACTS, TREND_FACTS, inChartData } from '../components/chat/formats/fixtures';

describe('normalizeResponseFormat', () => {
    it('passes every known format name through', () => {
        for (const name of ['answer', 'ranking', 'trend', 'comparison', 'breakdown', 'listing', 'legacy']) {
            expect(normalizeResponseFormat(name)).toBe(name);
        }
    });

    it('treats null, undefined, unknown names and non-strings as legacy', () => {
        expect(normalizeResponseFormat(null)).toBe('legacy');
        expect(normalizeResponseFormat(undefined)).toBe('legacy');
        expect(normalizeResponseFormat('overview_report')).toBe('legacy');
        expect(normalizeResponseFormat({ format: 'answer' })).toBe('legacy');
        expect(normalizeResponseFormat(42)).toBe('legacy');
    });
});

describe('readDefaultView', () => {
    it('reads a valid default_view', () => {
        expect(readDefaultView({ default_view: 'chart' })).toBe('chart');
        expect(readDefaultView({ default_view: 'table' })).toBe('table');
    });

    it('ignores absent, null and unknown values and non-objects', () => {
        expect(readDefaultView({})).toBeUndefined();
        expect(readDefaultView({ default_view: null })).toBeUndefined();
        expect(readDefaultView({ default_view: 'heatmap' })).toBeUndefined();
        expect(readDefaultView(null)).toBeUndefined();
        expect(readDefaultView('table')).toBeUndefined();
    });
});

describe('resolveInitialView', () => {
    it('honours the requested tab for V2 data', () => {
        expect(resolveInitialView('chart', true)).toBe('chart');
        expect(resolveInitialView('table', true)).toBe('table');
    });

    it('falls back to the existing defaults when nothing is requested', () => {
        expect(resolveInitialView(undefined, true)).toBe('table');
        expect(resolveInitialView(undefined, false)).toBe('chart');
    });

    it('never opens legacy data on the table, which has no toggle to leave it', () => {
        expect(resolveInitialView('table', false)).toBe('chart');
    });
});

describe('carryDefaultView', () => {
    it('copies the previous default_view onto a response that lacks one', () => {
        const next = { table_data: [1] };
        const result = carryDefaultView(next, { default_view: 'chart' });
        expect(result).toEqual({ table_data: [1], default_view: 'chart' });
        expect(next).toEqual({ table_data: [1] });
    });

    it('keeps the new response untouched when it has its own default_view', () => {
        const next = { default_view: 'table' };
        expect(carryDefaultView(next, { default_view: 'chart' })).toBe(next);
    });

    it('returns the same object when there is nothing to carry', () => {
        const next = { table_data: [] };
        expect(carryDefaultView(next, undefined)).toBe(next);
        expect(carryDefaultView(next, { default_view: 'nope' })).toBe(next);
    });
});

describe('carryDefaultView also carries facts', () => {
    const prev = inChartData(RANKING_FACTS, { default_view: 'chart' });

    it('copies the facts onto a refetch that lacks them', () => {
        const next = { table_data: [{ a: 1 }] };
        expect(carryDefaultView(next, prev)).toEqual({ table_data: [{ a: 1 }], default_view: 'chart', facts: prev.facts });
    });

    it('keeps the response untouched when it has its own facts and tab', () => {
        const next = inChartData(TREND_FACTS, { default_view: 'table' });
        expect(carryDefaultView(next, prev)).toBe(next);
    });

    it('does not carry invalid facts, and leaves a plain response alone', () => {
        const next = { table_data: [] };
        expect(carryDefaultView(next, { facts: { version: 9 } })).toBe(next);
    });
});

describe('isExplicitView', () => {
    it('is true only for an explicit flag set to true', () => {
        expect(isExplicitView({ default_view: 'table', default_view_explicit: true })).toBe(true);
        expect(isExplicitView({ default_view: 'table' })).toBe(false);
        expect(isExplicitView({ default_view_explicit: 'true' })).toBe(false);
        expect(isExplicitView(null)).toBe(false);
        expect(isExplicitView('table')).toBe(false);
    });
});

describe('carryDefaultView and an explicit ask', () => {
    it('carries the explicit flag together with the tab it belongs to', () => {
        const next = carryDefaultView({ table_data: [] }, { default_view: 'table', default_view_explicit: true });
        expect(next).toMatchObject({ default_view: 'table', default_view_explicit: true });
    });

    it('does not invent the flag for a tab that was only the format default', () => {
        expect(carryDefaultView({ table_data: [] }, { default_view: 'chart' })).not.toHaveProperty('default_view_explicit');
    });

    it('leaves a response that has its own tab alone', () => {
        const next = { default_view: 'chart' };
        expect(carryDefaultView(next, { default_view: 'table', default_view_explicit: true })).toBe(next);
    });
});
