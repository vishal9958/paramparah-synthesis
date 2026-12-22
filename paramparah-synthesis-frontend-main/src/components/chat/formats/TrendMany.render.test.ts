import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { highlightsFromFacts, type Facts } from './facts';

// "Total bills a day, and how many of them are 0-100, 100-200, 200-300, 300+": five metrics over the same days.
const DAYS = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-17'];
const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);

function series(key: string, label: string, values: number[], over: Record<string, unknown> = {}) {
    const metric = { key, label, kind: 'number', aggregation: 'sum', polarity: 'neutral', ...over };
    const first = values[0];
    const last = values[values.length - 1];
    const peak = values.indexOf(Math.max(...values));
    const low = values.indexOf(Math.min(...values));
    return {
        metric,
        points: DAYS.map((label, i) => ({ label, value: values[i], in_progress: false })),
        peak: { label: DAYS[peak], value: values[peak] },
        low: { label: DAYS[low], value: values[low] },
        change: { from: DAYS[0], to: DAYS[DAYS.length - 1], pct: first === 0 ? null : Math.round(((last - first) / Math.abs(first)) * 10000) / 100 },
    };
}

const BILLS = [
    series('InvoiceCount', 'Total bills', [233, 380, 360, 487, 318]),
    series('Bills_0_100', 'Bills 0-100', [128, 180, 160, 218, 146]),
    series('Bills_100_200', 'Bills 100-200', [54, 93, 87, 116, 92]),
    series('Bills_200_300', 'Bills 200-300', [21, 40, 38, 60, 25]),
    series('Bills_300_Plus', 'Bills 300+', [30, 67, 75, 93, 55]),
];
const trendOf = (s: unknown[], over: Record<string, unknown> = {}) => ({ format: 'trend', in_progress: null, series: s, ...over }) as unknown as Facts;

describe('a trend with many metrics', () => {
    it('says what stands out in a few chips, not two for every metric', () => {
        const t = texts(trendOf(BILLS));
        expect(t.length).toBeLessThanOrEqual(3);
        expect(t.some((x) => x.includes('Peak'))).toBe(false);
    });

    it('with everything up there is a gain and the count, and no drop', () => {
        expect(texts(trendOf(BILLS))).toEqual(['Biggest gain: Bills 300+ +83.33% 2026-10-01 → 2026-10-17', 'All 5 up']);
    });

    it('names the biggest drop and counts how many rose', () => {
        const down = [...BILLS.slice(0, 2), series('Bills_100_200', 'Bills 100-200', [54, 40, 30, 20, 27]), ...BILLS.slice(3)];
        expect(texts(trendOf(down))).toEqual([
            'Biggest gain: Bills 300+ +83.33% 2026-10-01 → 2026-10-17',
            'Biggest drop: Bills 100-200 −50.00% 2026-10-01 → 2026-10-17',
            '4 of 5 up',
        ]);
    });

    it('a measure whose change has no base is left out of the count', () => {
        const noBase = [...BILLS.slice(0, 4), series('Bills_300_Plus', 'Bills 300+', [0, 67, 75, 93, 55])];
        expect(texts(trendOf(noBase))).toEqual(['Biggest gain: Bills 100-200 +70.37% 2026-10-01 → 2026-10-17', 'All 4 up']);
    });

    it('nothing to say about change is no chip, and a running bucket is still mentioned once', () => {
        const flat = BILLS.map((s) => ({ ...s, change: null }));
        expect(texts(trendOf(flat, { in_progress: '2026-10-17' }))).toEqual(['2026-10-17 in progress']);
    });

    it('a percentage metric changes in points', () => {
        const pct = [...BILLS.slice(0, 4), series('Share', 'Share of bills', [10, 12, 11, 13, 12.5], { kind: 'percentage', aggregation: 'rate' })];
        const moving = { ...pct[4], change: { from: DAYS[0], to: DAYS[4], pct: 25 } };
        const t = texts(trendOf([...pct.slice(0, 4).map((s) => ({ ...s, change: { ...s.change, pct: 1 } })), moving]));
        expect(t[0]).toBe('Biggest gain: Share of bills +2.5 pts 2026-10-01 → 2026-10-17');
    });

    it('three metrics or fewer keep a peak and a change each', () => {
        const t = texts(trendOf(BILLS.slice(0, 3)));
        expect(t.filter((x) => x.includes('Peak'))).toHaveLength(3);
        expect(t.filter((x) => x.includes('→'))).toHaveLength(3);
        expect(t.some((x) => x.startsWith('Biggest'))).toBe(false);
    });

    it('draws a chart per metric under those few chips', () => {
        const html = renderToStaticMarkup(createElement(FormatVisual, { facts: trendOf(BILLS) }));
        expect(html).toContain('Bills 0-100');
        expect(html).toContain('Bills 300+');
        const chips = html.slice(html.indexOf('aria-label="Highlights"'), html.indexOf('</ul>', html.indexOf('aria-label="Highlights"')));
        expect(chips.split('<li ').length - 1).toBe(2);
    });
});
