import { describe, expect, it } from 'vitest';
import { highlightsFromFacts, metricLabel, polarityOf, readFacts, toneOf, type Facts } from './facts';
import { periodColors, periodUnit } from './overlayHelpers';
import { inChartData, RANKING_FACTS, TREND_OVERLAY_FACTS } from './fixtures';

const v2 = (facts: unknown) => ({ facts: { ...(facts as object), version: 2 } });

describe('version 2 facts', () => {
    it('are read like version 1 ones (the shapes did not change)', () => {
        expect(readFacts(v2(RANKING_FACTS))?.format).toBe('ranking');
        expect(readFacts(inChartData(RANKING_FACTS))?.format).toBe('ranking');
    });

    it('an unknown future version is still ignored', () => {
        expect(readFacts({ facts: { ...(RANKING_FACTS as object), version: 3 } })).toBeUndefined();
    });

    it('arrive with clean labels: nothing is tidied by its text', () => {
        const messy = {
            format: 'trend', layout: 'overlay', labels: ['2026 April', '2026 May'], periods: ['A', 'B'], in_progress: null, range: null,
            measures: [{
                metric: { key: 'm', label: 'M', kind: 'number', polarity: 'higher_better' },
                series: [{ period: 'A', values: [1, 2] }, { period: 'B', values: [3, 4] }], change: null, ahead: null,
            }],
        };
        expect((readFacts(v2(messy)) as { labels: string[] }).labels).toEqual(['2026 April', '2026 May']);
        // an answer stored under version 1 still has them tidied, as before
        expect((readFacts({ facts: { ...messy, version: 1 } }) as { labels: string[] }).labels).toEqual(['April', 'May']);
    });

    it('draw any number of periods', () => {
        const wide = JSON.parse(JSON.stringify(TREND_OVERLAY_FACTS));
        const base = wide.measures[0].series[0];
        wide.periods = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
        for (const m of wide.measures) m.series = wide.periods.map((p: string) => ({ period: p, values: base.values }));
        expect(readFacts(v2(wide))).toBeDefined();
        expect(periodColors(6)).toHaveLength(6);
        expect(periodColors(6).every(Boolean)).toBe(true);
    });
});

describe('what a change means comes from the answer, not from the column name', () => {
    it('polarity decides the tone of a change', () => {
        expect(toneOf('up', { key: 'x', polarity: 'higher_better' })).toBe('up');
        expect(toneOf('down', { key: 'x', polarity: 'higher_better' })).toBe('down');
        // more of a bad thing is bad news, less is good news
        expect(toneOf('up', { key: 'x', polarity: 'lower_better' })).toBe('down');
        expect(toneOf('down', { key: 'x', polarity: 'lower_better' })).toBe('up');
        expect(toneOf('up', { key: 'x', polarity: 'neutral' })).toBe('neutral');
        expect(toneOf('flat', { key: 'x', polarity: 'higher_better' })).toBe('neutral');
        expect(toneOf('up', { key: 'x', polarity: 'higher_better' }, false)).toBe('neutral');
    });

    it('a name that merely looks like a cost does not matter for version 2', () => {
        expect(toneOf('up', { key: 'Churned customers won back', polarity: 'higher_better' })).toBe('up');
        expect(toneOf('up', { key: 'Platform fee', polarity: 'lower_better' })).toBe('down');
        expect(polarityOf({ key: 'Platform fee', polarity: 'neutral' })).toBe('neutral');
    });

    it('answers stored without polarity keep the old name-based fallback', () => {
        expect(polarityOf({ key: 'Operating Cost' })).toBe('neutral');
        expect(polarityOf({ key: 'Leads' })).toBe('higher_better');
        expect(toneOf('up', { key: 'Leads' })).toBe('up');
        expect(toneOf('up', { key: 'Operating Cost' })).toBe('neutral');
    });

    it('a version 2 metric carries its own label', () => {
        expect(metricLabel({ key: 'total_net_sales', label: 'Net Sales', polarity: 'higher_better' })).toBe('Net Sales');
        expect(metricLabel({ key: 'TotalLeads' })).toBe('Total Leads');
    });

    it('the chips use the polarity: a drop in a lower_better measure is good news', () => {
        const f = readFacts(v2({
            format: 'comparison', layout: 'measures', is_time: true, entities: ['2025', '2026'],
            measures: [{ key: 'refunds', label: 'Refunds', kind: 'number', polarity: 'lower_better', values: [10, 5], delta: -5, delta_pct: -50, direction: 'down', steps_pct: [null, -50] }],
        })) as Facts;
        const chip = highlightsFromFacts(f).find((h) => h.id === 'm-refunds');
        expect(chip?.tone).toBe('up');
        expect(chip?.icon).toBe('down');
    });
});

describe('the axis unit', () => {
    it('is what the answer says one point is', () => {
        expect(periodUnit(['Q1', 'Q2'], 'quarter')).toBe('quarters');
        expect(periodUnit(['1', '2'], 'week')).toBe('weeks');
        expect(periodUnit(['A', 'B'], 'fortnight')).toBe('periods');
    });

    it('is worked out from month names only for an answer that does not say', () => {
        expect(periodUnit(['April', 'May'])).toBe('months');
        expect(periodUnit(['A', 'B'])).toBe('periods');
        expect(periodUnit(['A', 'B'], null)).toBe('periods');
    });
});
