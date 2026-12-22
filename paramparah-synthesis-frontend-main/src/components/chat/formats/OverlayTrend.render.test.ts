import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { higherText, periodColors, periodUnit } from './overlayHelpers';
import { ACCENT_HEX } from './theme';
import { highlightsFromFacts, readFacts, type Facts, type OverlayMeasure, type OverlayTrendFacts } from './facts';
import { TREND_FACTS, TREND_OVERLAY_FACTS, TREND_OVERLAY_RUNNING_FACTS, inChartData } from './fixtures';

const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));
const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const overlay = (f: Facts) => f as OverlayTrendFacts;

describe('a trend over periods: monthly ops and finance, FY-26 vs FY-27', () => {
    const html = render(TREND_OVERLAY_FACTS);

    it('is valid facts and reads back as the overlay layout', () => {
        const f = readFacts(inChartData(TREND_OVERLAY_FACTS));
        expect(f).toMatchObject({ format: 'trend', layout: 'overlay', periods: ['FY-26', 'FY-27'] });
        expect(overlay(f as Facts).measures).toHaveLength(7);
    });

    it('draws a chart block for every measure, PAT included, and a legend with the periods', () => {
        for (const label of ['Leads', 'CPL', 'CPA', 'Conversion', 'Profit', 'Revenue', 'PAT']) expect(html).toContain(`>${label}</div>`);
        expect(html).toContain('aria-label="Periods"');
        expect(html).toContain('FY-26');
        expect(html).toContain('FY-27');
        expect(html).not.toContain('Not drawn here');
        expect(html).not.toContain('undefined');
        expect(html).not.toContain('NaN');
    });

    it('says what the newest period did: a total for additive measures, the latest month for rates', () => {
        expect(html).toContain('+2.73%');
        expect(html).toContain('total, April–August');
        expect(html).toContain('+46.75%');
        expect(html).toContain('+14.82%');
        expect(html).toContain('in August');
        expect(html).toContain('+2.9 pts');                      // conversion: points, not a relative percent
    });

    it('says in how many months the newest period was higher', () => {
        expect(html).toContain('FY-27 higher in 3 of 5 months');
    });

    it('puts a summary of every chart where a screen reader finds it', () => {
        expect(html).toContain('Leads by month, FY-26 against FY-27');
    });

    it('chips: the periods and months compared, the biggest gain, and how many measures went up', () => {
        expect(texts(TREND_OVERLAY_FACTS)).toEqual(['FY-26 vs FY-27 · April → August', 'Biggest gain: PAT +124.66%', 'FY-27 up on all 7 measures']);
    });

    it('names a drop and counts the measures that went up', () => {
        const f = clone(TREND_OVERLAY_FACTS) as unknown as OverlayTrendFacts;
        const atp = f.measures[1];
        atp.change = { ...(atp.change as NonNullable<OverlayMeasure['change']>), delta: -20, pct: -6.1 };
        expect(texts(f)).toEqual(['FY-26 vs FY-27 · April → August', 'Biggest gain: PAT +124.66%', 'Biggest drop: CPL −6.10%','FY-27 up on 6 of 7 measures']);
    });

    it('a single measure gets one chip with its change', () => {
        const f = clone(TREND_OVERLAY_FACTS) as unknown as OverlayTrendFacts;
        f.measures = [f.measures[0]];
        expect(texts(f)).toEqual(['FY-26 vs FY-27 · April → August', 'Leads +2.73% FY-27 vs FY-26']);
    });
});

describe('the month still running', () => {
    it('is explained under the charts and named in the chips', () => {
        const html = render(TREND_OVERLAY_RUNNING_FACTS);
        expect(html).toContain('August is still in progress, so it is left out of the totals and the comparison.');
        expect(texts(TREND_OVERLAY_RUNNING_FACTS)).toContain('August in progress');
    });
    it('is not mentioned when there is none', () => {
        expect(render(TREND_OVERLAY_FACTS)).not.toContain('in progress');
    });
});

describe('labels are tidied like a trend\'s', () => {
    it('a year every label repeats is dropped, also inside "April–August"', () => {
        const f = clone(TREND_OVERLAY_FACTS) as unknown as OverlayTrendFacts;
        f.labels = f.labels.map((l) => `2026 ${l}`);
        f.range = { from: '2026 April', to: '2026 August', months: 5 };
        f.measures[0].change = { ...(f.measures[0].change as NonNullable<OverlayMeasure['change']>), label: '2026 April–2026 August' };
        const read = readFacts(inChartData(f as unknown as Facts)) as OverlayTrendFacts;
        expect(read.labels).toEqual(['April', 'May', 'June', 'July', 'August']);
        expect(read.range).toEqual({ from: 'April', to: 'August', months: 5 });
        expect(read.measures[0].change?.label).toBe('April–August');
    });
});

describe('validation: a malformed overlay is not drawn, the widget is shown instead', () => {
    const broken = (mutate: (f: Record<string, unknown>) => void) => {
        const f = clone(TREND_OVERLAY_FACTS) as unknown as Record<string, unknown>;
        mutate(f);
        return readFacts(inChartData(f as unknown as Facts));
    };

    it('wrong number of series or values', () => {
        expect(broken((f) => { (f.measures as Array<{ series: unknown[] }>)[0].series.pop(); })).toBeUndefined();
        expect(broken((f) => { ((f.measures as Array<{ series: Array<{ values: unknown[] }> }>)[0].series[0].values).pop(); })).toBeUndefined();
    });
    it('too few or too many periods, missing labels, a bad change', () => {
        expect(broken((f) => { f.periods = ['FY-26']; })).toBeUndefined();
        expect(broken((f) => { f.periods = ['a', 'b', 'c', 'd', 'e']; })).toBeUndefined();
        expect(broken((f) => { f.labels = ['April']; })).toBeUndefined();
        expect(broken((f) => { (f.measures as Array<{ change: unknown }>)[0].change = { basis: 'sum', label: 'x', from: 'a', to: 'b', delta: 1, pct: 1 }; })).toBeUndefined();
        expect(broken((f) => { f.measures = []; })).toBeUndefined();
    });
    it('gaps (null) in a series are fine, a string is not', () => {
        expect(broken((f) => { ((f.measures as Array<{ series: Array<{ values: unknown[] }> }>)[0].series[1].values)[4] = null; })).toBeDefined();
        expect(broken((f) => { ((f.measures as Array<{ series: Array<{ values: unknown[] }> }>)[0].series[1].values)[4] = '17'; })).toBeUndefined();
    });
    it('a plain trend (no layout) still reads as before', () => {
        expect(readFacts(inChartData(TREND_FACTS))).toMatchObject({ format: 'trend' });
        expect((readFacts(inChartData(TREND_FACTS)) as { layout?: string }).layout).toBeUndefined();
    });
});

describe('helpers', () => {
    it('periodColors: the newest period is the accent, earlier ones are different slates', () => {
        for (const n of [2, 3, 4]) {
            const c = periodColors(n);
            expect(c).toHaveLength(n);
            expect(new Set(c).size).toBe(n);
            expect(c[n - 1]).toBe(ACCENT_HEX);
        }
    });

    it('periodUnit: months for month names, else periods', () => {
        expect(periodUnit(['April', 'May'])).toBe('months');
        expect(periodUnit(['2026 April', '2026 May'])).toBe('months');
        expect(periodUnit(['Week 1', 'Week 2'])).toBe('periods');
    });

    it('higherText', () => {
        const m = (months: number, newer: number) => ({ ahead: { months, newer } }) as unknown as OverlayMeasure;
        expect(higherText(m(5, 3), 'FY-27', 'months')).toBe('FY-27 higher in 3 of 5 months');
        expect(higherText(m(5, 5), 'FY-27', 'months')).toBe('FY-27 higher in all 5 months');
        expect(higherText(m(5, 0), 'FY-27', 'months')).toBe('FY-27 lower in all 5 months');
        expect(higherText(m(1, 1), 'FY-27', 'months')).toBeNull();
        expect(higherText({ ahead: null } as unknown as OverlayMeasure, 'FY-27', 'months')).toBeNull();
    });
});
