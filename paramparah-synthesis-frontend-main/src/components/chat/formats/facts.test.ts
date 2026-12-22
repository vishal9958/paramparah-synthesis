import { describe, expect, it } from 'vitest';
import {
    formatFactValue, formatPct, formatSigned, hasOwnVisual, highlightsFromFacts, isCostLike, readFacts, type Facts,
} from './facts';
import {
    ALL_FACTS, ANSWER_FACTS, BREAKDOWN_FACTS, COMPARISON_FACTS, LISTING_FACTS, RANKING_FACTS, TREND_FACTS, inChartData,
} from './fixtures';

const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('readFacts', () => {
    it('reads every format the backend builds', () => {
        for (const facts of ALL_FACTS) {
            expect(readFacts(inChartData(facts))).toMatchObject({ format: facts.format });
        }
    });

    it('is undefined when there are no facts or the input is not an object', () => {
        expect(readFacts({ chart_type: 'bar' })).toBeUndefined();
        for (const v of [undefined, null, 'x', 3, [], [{ facts: {} }]]) expect(readFacts(v)).toBeUndefined();
    });

    it('rejects another version, an unknown format and shapes that are too thin to draw', () => {
        expect(readFacts({ facts: { ...inChartData(RANKING_FACTS).facts, version: 3 } })).toBeUndefined();
        expect(readFacts({ facts: { version: 1, format: 'heatmap', items: [] } })).toBeUndefined();
        expect(readFacts(inChartData({ ...RANKING_FACTS, items: [(RANKING_FACTS as { items: unknown[] }).items[0]] }))).toBeUndefined();
        const thin = clone(TREND_FACTS) as unknown as { series: Array<{ points: unknown[] }> };
        thin.series[0].points = thin.series[0].points.slice(0, 2);
        expect(readFacts(inChartData(thin as never))).toBeUndefined();
        expect(readFacts(inChartData({ format: 'answer', tiles: [] }))).toBeUndefined();
        expect(readFacts(inChartData({ format: 'listing', count: 0 }))).toBeUndefined();
    });

    it('rejects non-finite or mistyped numbers instead of drawing NaN', () => {
        const bad = clone(RANKING_FACTS) as unknown as { items: Array<{ value: unknown }> };
        bad.items[1].value = 'lots';
        expect(readFacts(inChartData(bad as never))).toBeUndefined();
        const nan = clone(COMPARISON_FACTS) as unknown as { measures: Array<{ delta: unknown }> };
        nan.measures[0].delta = null;
        expect(readFacts(inChartData(nan as never))).toBeUndefined();
    });

    it('only listing keeps the table widget in place of its own visual', () => {
        expect(ALL_FACTS.filter((f) => !hasOwnVisual(f)).map((f) => f.format)).toEqual(['listing']);
    });
});

describe('formatting', () => {
    it('matches the app tables: short Indian units, and full precision on request', () => {
        const rev = { key: 'TotalSpend', kind: 'currency' as const };
        const adm = { key: 'TotalLeads', kind: 'number' as const };
        expect(formatFactValue(98633010.99, rev)).toBe('₹9.86 Cr');
        expect(formatFactValue(273015, adm)).toBe('2.73 L');
        expect(formatFactValue(273015, adm, true)).toBe('2,73,015');
        expect(formatFactValue(24.01, { key: 'ConversionPercentage', kind: 'percentage' })).toBe('24.0%');
    });

    it('signs percentages and deltas with a real minus', () => {
        expect(formatPct(6.93)).toBe('+6.93%');
        expect(formatPct(-2.97)).toBe('−2.97%');
        expect(formatPct(0)).toBe('0.00%');
        expect(formatSigned(-8400, { key: 'TotalLeads', kind: 'number' })).toBe('−8.4 K');
    });

    it('treats cost-like measures as not-good-or-bad', () => {
        expect(isCostLike({ key: 'OperatingExpense' })).toBe(true);
        expect(isCostLike({ key: 'Rent' })).toBe(true);
        expect(isCostLike({ key: 'TotalSpend' })).toBe(false);
    });
});

describe('highlightsFromFacts', () => {
    it('ranking: leader and the gap to #2', () => {
        const t = texts(RANKING_FACTS);
        expect(t).toContain('Leader: Diwali Mega Sale');
        expect(t).toContain('4.98% ahead of #2');
        expect(t.some((x) => x.startsWith('Top '))).toBe(false);          // all 5 are shown
    });

    it('ranking: a bottom-N list says Lowest and a truncated list says how many', () => {
        const asc = { ...clone(RANKING_FACTS), order: 'asc', gap_to_next_pct: null, shown: 5, total: 40 } as Facts;
        expect(texts(asc)).toEqual(['Lowest: Diwali Mega Sale', 'Top 5 of 40']);
    });

    it('trend: peak, low, change and the period still running', () => {
        expect(texts(TREND_FACTS)).toEqual([
            'Peak: June (48.6 K)', 'Low: April (34.1 K)', '+23.02% April → September', 'October in progress',
        ]);
    });

    it('trend: a falling series is tagged down, and a cost series stays neutral', () => {
        const down = clone(TREND_FACTS) as unknown as { series: Array<Record<string, unknown>> };
        down.series[0].change = { from: 'A', to: 'B', pct: -5 };
        expect(highlightsFromFacts(down as never).find((h) => h.id.startsWith('change'))).toMatchObject({ tone: 'down', icon: 'down' });
        const cost = clone(down);
        cost.series[0].metric = { key: 'OperatingCost', label: 'x', kind: 'currency' };
        expect(highlightsFromFacts(cost as never).find((h) => h.id.startsWith('change'))).toMatchObject({ tone: 'neutral' });
    });

    it('comparison over time: direction decides the colour', () => {
        const h = highlightsFromFacts(COMPARISON_FACTS);
        expect(h.map((x) => x.text)).toEqual(['Total Leads −2.97%', 'Total Spend +6.93%']);
        expect(h.map((x) => x.tone)).toEqual(['down', 'up']);
    });

    it('comparison of two entities stays neutral, flat says unchanged, a missing % falls back to the delta', () => {
        const entities = { ...clone(COMPARISON_FACTS), is_time: false } as Facts;
        expect(highlightsFromFacts(entities).every((x) => x.tone === 'neutral')).toBe(true);
        const odd = clone(COMPARISON_FACTS) as unknown as { measures: Array<Record<string, unknown>> };
        odd.measures[0] = { ...odd.measures[0], direction: 'flat', delta: 0, delta_pct: 0 };
        odd.measures[1] = { ...odd.measures[1], delta_pct: null };
        const t = texts(odd as never);
        expect(t[0]).toBe('Total Leads unchanged');
        expect(t[1]).toBe('Total Spend +₹63.80 L');
    });

    it('breakdown: the top share and the top three', () => {
        const t = texts(BREAKDOWN_FACTS);
        expect(t[0]).toMatch(/^South · \d+\.\d% of total$/);
        expect(t[1]).toMatch(/^Top 3 = \d+\.\d%$/);
    });

    it('listing counts results; a single figure needs no chips', () => {
        expect(texts(LISTING_FACTS)).toEqual(['30 results']);
        expect(texts({ format: 'listing', count: 1 })).toEqual(['1 result']);
        expect(texts(ANSWER_FACTS)).toEqual([]);
    });
});
