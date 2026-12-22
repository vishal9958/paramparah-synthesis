import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { highlightsFromFacts, readFacts, type Facts } from './facts';
import { COMPARISON_FACTS, COMPARISON_GROUPED_FACTS, COMPARISON_MULTI_FACTS, inChartData } from './fixtures';

const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));
const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('comparison facts validation', () => {
    it('reads both layouts', () => {
        for (const f of [COMPARISON_FACTS, COMPARISON_MULTI_FACTS, COMPARISON_GROUPED_FACTS]) {
            expect(readFacts(inChartData(f))).toMatchObject({ format: 'comparison' });
        }
    });

    it('rejects the old two-value shape and a missing layout instead of guessing', () => {
        const old = { format: 'comparison', entities: ['FY-26', 'FY-27'], is_time: true, measures: [{ key: 'a', label: 'A', kind: 'number', a: 1, b: 2, delta: 1, delta_pct: 100, direction: 'up' }] };
        expect(readFacts(inChartData(old))).toBeUndefined();
        const noLayout = clone(COMPARISON_FACTS) as unknown as Record<string, unknown>;
        delete noLayout.layout;
        expect(readFacts(inChartData(noLayout))).toBeUndefined();
    });

    it('rejects values that do not line up with the entities or series', () => {
        const short = clone(COMPARISON_MULTI_FACTS) as unknown as { measures: Array<{ values: number[] }> };
        short.measures[0].values = [1, 2];
        expect(readFacts(inChartData(short as never))).toBeUndefined();
        const grouped = clone(COMPARISON_GROUPED_FACTS) as unknown as { categories: Array<{ values: Array<number | null> }> };
        grouped.categories[0].values = [1];
        expect(readFacts(inChartData(grouped as never))).toBeUndefined();
        const oneSeries = { ...clone(COMPARISON_GROUPED_FACTS), series: ['FY-26'] };
        expect(readFacts(inChartData(oneSeries as never))).toBeUndefined();
    });

    it('allows a missing cell (null) in a grouped comparison', () => {
        const g = clone(COMPARISON_GROUPED_FACTS) as unknown as { categories: Array<{ values: Array<number | null>; delta: number | null; delta_pct: number | null }> };
        g.categories[1].values = [100, null];
        g.categories[1].delta = null;
        g.categories[1].delta_pct = null;
        expect(readFacts(inChartData(g as never))).toBeDefined();
    });
});

describe('comparison highlights', () => {
    it('several periods: the overall change, labelled with the range', () => {
        expect(texts(COMPARISON_MULTI_FACTS)).toEqual(['Total Leads −41.74% FY-25 → FY-27', 'Total Spend −57.46% FY-25 → FY-27']);
        // a plain A vs B keeps the short form
        expect(texts(COMPARISON_FACTS)[0]).toBe('Total Leads −2.97%');
    });

    it('entities that are not periods: who is highest, not a made-up change', () => {
        const campaigns = { ...clone(COMPARISON_MULTI_FACTS), is_time: false, entities: ['A', 'B', 'C'] } as Facts;
        const t = texts(campaigns);
        expect(t[0]).toBe('Highest Total Leads: B');
        expect(t[1]).toBe('Highest Total Spend: B');
        expect(highlightsFromFacts(campaigns).every((h) => h.tone === 'info')).toBe(true);
    });

    it('grouped over time: the biggest gain, the biggest drop and the range', () => {
        // TLC 39889730 -> 44200000 is +10.8%; East 59091060 -> 52800000 is -10.65%
        const t = texts(COMPARISON_GROUPED_FACTS);
        expect(t[0]).toMatch(/^Biggest gain: TLC \+10\.\d+%$/);
        expect(t[1]).toMatch(/^Biggest drop: East −10\.\d+%$/);
        expect(t[2]).toBe('FY-26 → FY-27');
    });

    it('grouped, not over time: the top category and the size, no gain/drop claims', () => {
        const g = { ...clone(COMPARISON_GROUPED_FACTS), is_time: false, more: 4, series: ['IMAX', '3D'] } as Facts;
        expect(texts(g)).toEqual(['Highest: South', '2 series · 10 categories']);
    });

    it('grouped with only gains has no "drop" chip', () => {
        const up = clone(COMPARISON_GROUPED_FACTS) as unknown as { categories: Array<{ delta_pct: number; delta: number }> };
        up.categories.forEach((c) => { c.delta_pct = Math.abs(c.delta_pct) + 1; c.delta = Math.abs(c.delta); });
        expect(texts(up as never).some((x) => x.startsWith('Biggest drop'))).toBe(false);
    });
});

describe('several periods as cards', () => {
    const html = render(COMPARISON_MULTI_FACTS);
    it('shows every period with its value and the step from the previous one', () => {
        for (const fy of ['FY-25', 'FY-26', 'FY-27']) expect(html).toContain(fy);
        expect(html).toContain('4.68 L');
        expect(html).toContain('+3.33%');
        expect(html).toContain('−43.62%');
    });
    it('and the overall change as a pill', () => {
        expect(html).toContain('−41.74%');
        expect(html).toContain('text-red-700');
    });
    it('for entities that are not periods there is no pill and no red/green', () => {
        const entities = render({ ...clone(COMPARISON_MULTI_FACTS), is_time: false } as Facts);
        expect(entities).not.toContain('text-red-700');
        expect(entities).not.toContain('text-emerald-700');
        expect(entities).not.toContain('−41.74%');
    });
});

describe('grouped comparison', () => {
    const html = render(COMPARISON_GROUPED_FACTS);
    it('shows a legend, every category, and its values per series', () => {
        expect(html).toContain('FY-26');
        expect(html).toContain('FY-27');
        for (const r of ['South', 'North', 'West', 'Central', 'East', 'TLC']) expect(html).toContain(r);
        expect(html).toContain('38.44 Cr');
        expect(html).toContain('40.15 Cr');
    });
    it('puts the change from the first to the last series beside each category', () => {
        expect(html).toMatch(/\+10\.\d+%/);
        expect(html).toMatch(/−10\.\d+%/);
    });
    it('uses colour for direction only for a change over time', () => {
        expect(html).toContain('text-emerald-700');
        // what the backend sends for series that are not periods: no deltas at all
        const noDeltas = clone(COMPARISON_GROUPED_FACTS) as unknown as { is_time: boolean; categories: Array<{ delta: number | null; delta_pct: number | null }> };
        noDeltas.is_time = false;
        noDeltas.categories.forEach((c) => { c.delta = null; c.delta_pct = null; });
        const nonTime = render(noDeltas as never);
        expect(nonTime).not.toContain('text-emerald-700');
        expect(nonTime).not.toContain('text-red-700');
        expect(nonTime).not.toMatch(/\+10\.\d+%/);
    });
    it('says how many categories are not shown, and draws a gap for a missing cell', () => {
        expect(render({ ...clone(COMPARISON_GROUPED_FACTS), more: 3 } as Facts)).toContain('+ 3 more not shown');
        const g = clone(COMPARISON_GROUPED_FACTS) as unknown as { categories: Array<{ values: Array<number | null> }> };
        g.categories[0].values = [100, null];
        expect(render(g as never)).toContain('–');
    });
    it('describes itself for screen readers', () => {
        expect(html).toContain('aria-label="Series of Revenue"');
    });
});
