import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { highlightsFromFacts, readFacts, type Facts } from './facts';
import { LEGACY_TREND_FACTS, RANKING_FACTS, TREND_FACTS, TREND_MULTI_FACTS, inChartData } from './fixtures';

const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));
const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe('a trend with several metrics ("leads and Gross Spend")', () => {
    it('reads as one series per metric', () => {
        const f = readFacts(inChartData(TREND_MULTI_FACTS)) as unknown as { series: Array<{ metric: { key: string } }> };
        expect(f.series.map((s) => s.metric.key)).toEqual(['TotalLeads', 'Gross Spend']);
    });

    it('rejects series that do not share the same periods', () => {
        const bad = clone(TREND_MULTI_FACTS) as unknown as { series: Array<{ points: unknown[] }> };
        bad.series[1].points = bad.series[1].points.slice(0, 5);
        expect(readFacts(inChartData(bad as never))).toBeUndefined();
        const none = { ...clone(TREND_MULTI_FACTS), series: [] };
        expect(readFacts(inChartData(none as never))).toBeUndefined();
    });

    it('chips: each metric\'s peak and change, named, no lows, and the running month once', () => {
        const t = texts(TREND_MULTI_FACTS);
        expect(t).toContain('Total Leads · Peak: June (48.6 K)');
        expect(t).toContain('Gross Spend · Peak: August (₹5.60 Cr)');
        expect(t).toContain('Total Leads · +23.02% April → September');
        expect(t).toContain('Gross Spend · +64.52% April → September');
        expect(t.some((x) => x.startsWith('Low:'))).toBe(false);
        expect(t.filter((x) => x === 'October in progress')).toHaveLength(1);
    });

    it('a single metric keeps the plain chips (peak, low, change)', () => {
        expect(texts(TREND_FACTS)).toEqual(['Peak: June (48.6 K)', 'Low: April (34.1 K)', '+23.02% April → September', 'October in progress']);
    });

    it('draws a titled chart per metric and explains the running month once', () => {
        const html = render(TREND_MULTI_FACTS);
        expect(html).toContain('>Total Leads</div>');
        expect(html).toContain('>Gross Spend</div>');
        expect(count(html, 'so it is not compared with the completed periods')).toBe(1);
        expect(count(html, 'Peak June, 48.6 K')).toBe(1);                   // each chart has its own screen-reader summary
        expect(html).toContain('Peak August');
    });

    it('a single metric gets no per-metric heading', () => {
        expect(render(TREND_FACTS)).not.toContain('uppercase tracking-wide');
    });
});

describe('a trend stored with one metric flat on the object', () => {
    it('is wrapped into one series and reads the same as a new one', () => {
        const old = readFacts(inChartData(LEGACY_TREND_FACTS as never));
        expect(old).toMatchObject({ format: 'trend', in_progress: 'October' });
        expect((old as unknown as { series: unknown[] }).series).toHaveLength(1);
        expect(texts(old as Facts)).toEqual(texts(TREND_FACTS));
    });
});

describe('the note about metrics a visual does not draw', () => {
    const withOmitted = (names: string[]) => ({ ...clone(RANKING_FACTS), omitted_metrics: names }) as unknown as Facts;

    it('names them and points at the table', () => {
        const html = render(withOmitted(['Gross Spend', 'Total Spend']));
        expect(html).toContain('Not drawn here:');
        expect(html).toContain('Gross Spend, Total Spend');
        expect(html).toContain('It is in the table');
    });

    it('is absent when nothing is left out, and for an empty list', () => {
        expect(render(RANKING_FACTS)).not.toContain('Not drawn here');
        expect(render(withOmitted([]))).not.toContain('Not drawn here');
    });

    it('is not drawn for a listing (it is the table already)', () => {
        const listing = { format: 'listing', count: 3, omitted_metrics: ['X'] } as unknown as Facts;
        expect(render(listing)).not.toContain('Not drawn here');
    });

    it('a malformed list makes the facts unreadable instead of drawing something wrong', () => {
        const bad = { ...clone(RANKING_FACTS), omitted_metrics: 'Gross Spend' };
        expect(readFacts(inChartData(bad as never))).toBeUndefined();
    });
});
