import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { formatChange, formatSigned, highlightsFromFacts, readFacts, type Facts } from './facts';
import { COMPARISON_GROUPED_FACTS, COMPARISON_MANY_FACTS, TREND_FACTS, inChartData } from './fixtures';

const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));
const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('a comparison of seven measures (leads, CPL, CPA, conversion, Profit, revenue, PAT)', () => {
    const html = render(COMPARISON_MANY_FACTS);

    it('draws a card for every one of them, the last included', () => {
        for (const label of ['Total Leads', 'CPL', 'CPA', 'Conversion', 'Profit', 'Revenue', 'PAT']) expect(html).toContain(`>${label}</div>`);
        expect(html).not.toContain('Not drawn here');
    });

    it('says what stands out instead of the first three measures', () => {
        expect(texts(COMPARISON_MANY_FACTS)).toEqual(['Biggest gain: PAT +58.75%', 'All 7 up']);
    });

    it('names the biggest drop and counts how many went up', () => {
        const f = clone(COMPARISON_MANY_FACTS) as unknown as { measures: Array<Record<string, unknown>> };
        Object.assign(f.measures[1], { direction: 'down', delta: -15, delta_pct: -5 });
        expect(texts(f as unknown as Facts)).toEqual(['Biggest gain: PAT +58.75%', 'Biggest drop: CPL −5.00%', '6 of 7 up']);
    });

    it('a cost that went up is not coloured as a gain', () => {
        const f = clone(COMPARISON_MANY_FACTS) as unknown as { measures: Array<Record<string, unknown>> };
        Object.assign(f.measures[6], { key: 'OperatingCost', label: 'Operating Cost' });
        const chip = highlightsFromFacts(f as unknown as Facts)[0];
        expect(chip.text).toBe('Biggest gain: Operating Cost +58.75%');
        expect(chip.tone).toBe('neutral');
    });

    it('with three measures or fewer it is still one chip per measure', () => {
        const f = clone(COMPARISON_MANY_FACTS) as unknown as { measures: unknown[] };
        f.measures = f.measures.slice(0, 3);
        expect(texts(f as unknown as Facts)).toEqual(['Total Leads +2.73%', 'CPL +13.00%', 'CPA +11.91%']);
    });

    it('between entities that are not periods the chips are unchanged (no "gain")', () => {
        const f = { ...clone(COMPARISON_MANY_FACTS), is_time: false } as unknown as Facts;
        const t = texts(f);
        expect(t).toHaveLength(3);
        expect(t.some((x) => x.includes('Biggest'))).toBe(false);
    });
});

describe('a percentage measure changes in points', () => {
    const html = render(COMPARISON_MANY_FACTS);

    it('the conversion card leads with points and gives the relative change second', () => {
        expect(html).toContain('+0.53 pts');
        expect(html).toContain('+2.01% relative');
        expect(html).not.toContain('+0.53%');
    });

    it('the other measures keep percent first and the amount second', () => {
        expect(html).toContain('+13.00%');
        expect(html).toContain('+₹33.7');
        expect(html).toContain('+46.75%');
    });

    it('formatSigned / formatChange', () => {
        const occ = { key: 'Conversion', kind: 'percentage' } as const;
        expect(formatSigned(0.5, occ)).toBe('+0.5 pts');
        expect(formatSigned(-1.234, occ)).toBe('−1.23 pts');
        expect(formatSigned(0.04, occ)).toBe('+0.04 pts');
        expect(formatSigned(0, occ)).toBe('0 pts');
        expect(formatChange(0.53, 2.01, occ)).toBe('+0.53 pts');
        expect(formatChange(177.42, 46.75, { key: 'Profit', kind: 'currency' })).toBe('+46.75%');
        expect(formatChange(8400, null, { key: 'TotalLeads', kind: 'number' })).toBe('+8.4 K');
    });

    it('a single measure keeps its chip, in points', () => {
        const f = clone(COMPARISON_MANY_FACTS) as unknown as { measures: unknown[] };
        f.measures = [f.measures[3]];
        expect(texts(f as unknown as Facts)).toEqual(['Conversion +0.53 pts']);
    });

    it('a trend of a percentage metric says points from first to last period', () => {
        const t = clone(TREND_FACTS) as unknown as { series: Array<{ metric: object; points: Array<{ label: string; value: number }> }> };
        t.series[0].metric = { key: 'Conversion', label: 'Conversion', kind: 'percentage' };
        t.series[0].points[0].value = 20;
        t.series[0].points[5].value = 24.5;
        const facts = readFacts(inChartData(t as unknown as Facts));
        expect(facts).toBeDefined();
        expect(texts(facts as Facts)).toContain('+4.5 pts April → September');
    });

    it('a trend of any other metric keeps its percent', () => {
        expect(texts(TREND_FACTS)).toContain('+23.02% April → September');
    });

    it('grouped bars and their chips show points per category for a percentage metric', () => {
        const g = clone(COMPARISON_GROUPED_FACTS) as unknown as { metric: object; categories: Array<Record<string, unknown>> };
        g.metric = { key: 'Conversion', label: 'Conversion', kind: 'percentage' };
        g.categories = [
            { label: 'South', values: [20, 25], delta: 5, delta_pct: 25 },
            { label: 'North', values: [30, 27], delta: -3, delta_pct: -10 },
        ];
        const out = render(g as unknown as Facts);
        expect(out).toContain('+5 pts');
        expect(out).toContain('−3 pts');
        expect(out).not.toContain('+25.00%');
        expect(texts(g as unknown as Facts)).toEqual(['Biggest gain: South +5 pts', 'Biggest drop: North −3 pts', 'FY-26 → FY-27']);
    });
});
