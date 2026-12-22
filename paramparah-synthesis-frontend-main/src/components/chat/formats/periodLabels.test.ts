import { describe, expect, it } from 'vitest';
import { highlightsFromFacts, readFacts, tidyLabel, type Facts } from './facts';
import { LEGACY_TREND_FACTS, inChartData } from './fixtures';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

type Pt = { label: string; value: number; in_progress: boolean };
type ReadTrend = { points: Pt[]; peak: { label: string }; low: { label: string }; change: { from: string; to: string }; in_progress: string | null };

const trendOf = (labels: string[], extra: Record<string, unknown> = {}) =>
    inChartData({
        ...clone(LEGACY_TREND_FACTS),
        points: labels.map((label, i) => ({ label, value: i + 1, in_progress: false })),
        in_progress: null, peak: null, low: null, change: null, ...extra,
    } as never);

const read = (labels: string[], extra: Record<string, unknown> = {}): ReadTrend => {
    const f = readFacts(trendOf(labels, extra)) as unknown as { in_progress: string | null; series: ReadTrend[] };
    return { ...f.series[0], in_progress: f.in_progress };
};

describe('tidyLabel', () => {
    it('says each word once, case-insensitively', () => {
        expect(tidyLabel('2026 April April')).toBe('2026 April');
        expect(tidyLabel('2026 october OCTOBER')).toBe('2026 october');
        expect(tidyLabel('June')).toBe('June');
        expect(tidyLabel('  FY-27   May ')).toBe('FY-27 May');
    });
});

describe('a stored trend with doubled months and a repeated year', () => {
    // What was stored for "month leads for this fy" before the backend stopped doubling the month.
    const months = ['April', 'May', 'June', 'July', 'August', 'September', 'October'];
    const stored = (m: string) => `2026 ${m} ${m}`;
    const facts = () => read(months.map(stored), {
        peak: { label: stored('August'), value: 104 },
        low: { label: stored('October'), value: 106 },
        change: { from: stored('April'), to: stored('October'), pct: -29.41 },
    });

    it('reads with every label clean', () => {
        const f = facts();
        expect(f.points.map((p) => p.label)).toEqual(months);
        expect(f.peak.label).toBe('August');
        expect(f.low.label).toBe('October');
        expect(f.change).toMatchObject({ from: 'April', to: 'October' });
    });

    it('so the chips read cleanly too', () => {
        const t = highlightsFromFacts(readFacts(trendOf(months.map(stored), {
            peak: { label: stored('August'), value: 104 },
            change: { from: stored('April'), to: stored('October'), pct: -29.41 },
        })) as Facts).map((h) => h.text);
        expect(t[0]).toBe('Peak: August (104)');
        expect(t.some((x) => x.endsWith('April → October'))).toBe(true);
        expect(t.join(' ')).not.toMatch(/2026|April April/);
    });
});

describe('what is NOT stripped', () => {
    it('keeps the year when the periods span two years: it is what tells them apart', () => {
        expect(read(['2026 Dec', '2027 Jan', '2027 Feb']).points.map((p) => p.label)).toEqual(['2026 Dec', '2027 Jan', '2027 Feb']);
    });

    it('only a leading YEAR or FY goes: "Week 1", "Week 2" stay', () => {
        expect(read(['Week 1', 'Week 2', 'Week 3']).points.map((p) => p.label)).toEqual(['Week 1', 'Week 2', 'Week 3']);
    });

    it('a repeated FY goes, so "FY-27 April" reads "April"', () => {
        expect(read(['FY-27 April', 'FY-27 May', 'FY-27 June']).points.map((p) => p.label)).toEqual(['April', 'May', 'June']);
    });

    it('single-word labels are untouched, including year labels', () => {
        expect(read(['2024', '2025', '2026']).points.map((p) => p.label)).toEqual(['2024', '2025', '2026']);
    });

    it('the running period is cleaned the same way', () => {
        const f = read(['2026 April', '2026 May', '2026 October October'], { in_progress: '2026 October October' });
        expect(f.in_progress).toBe('October');
        expect(f.points.map((p) => p.label)).toEqual(['April', 'May', 'October']);
    });
});
