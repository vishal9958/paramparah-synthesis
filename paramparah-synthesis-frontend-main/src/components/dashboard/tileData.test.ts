import { afterEach, describe, expect, it } from 'vitest';
import {
    ANSWER_FACTS, ANSWER_KPIS_FACTS, BREAKDOWN_FACTS, COMPARISON_FACTS, COMPARISON_GROUPED_FACTS, COMPARISON_MANY_FACTS, RANKING_FACTS,
    TREND_FACTS, TREND_MULTI_FACTS, TREND_OVERLAY_FACTS, TREND_OVERLAY_RUNNING_FACTS,
} from '../chat/formats/fixtures';
import type { AnswerFacts, BreakdownFacts, ComparisonFacts, OverlayTrendFacts, RankingFacts, TrendFacts } from '../chat/formats';
import { DEFAULT_NUMBER_FORMAT, setNumberFormat } from '../../utils/numberFormat';
import { DENSITY, comparisonRows, formatShare, kpiFigures, miniTable, rankRows, shareRows, trendSummary } from './tileData';

afterEach(() => setNumberFormat(DEFAULT_NUMBER_FORMAT));

describe('density', () => {
    it('gives bigger tiles more of the answer', () => {
        const sizes = ['s', 'w', 'm', 'l'] as const;
        for (const key of ['kpis', 'rows', 'columns'] as const) {
            const values = sizes.map((s) => DENSITY[s][key]);
            expect([...values].sort((a, b) => a - b)).toEqual(values);
        }
        expect(DENSITY.s.kpis).toBe(1);
    });
});

describe('kpiFigures', () => {
    it('splits each figure from its unit and keeps the exact value for a hover', () => {
        const { figures } = kpiFigures(ANSWER_KPIS_FACTS as AnswerFacts, 3);
        expect(figures).toHaveLength(3);
        expect(figures[0]).toMatchObject({ label: 'Revenue', figure: '₹3026.82', unit: 'Cr' });
        expect(figures[0].full).not.toBe('');
    });

    it('says how many it left out', () => {
        expect(kpiFigures(ANSWER_KPIS_FACTS as AnswerFacts, 3).more).toBe(7);
        expect(kpiFigures(ANSWER_FACTS as AnswerFacts, 8).more).toBe(0);
    });

    it('follows the number format', () => {
        setNumberFormat('international');
        expect(kpiFigures(ANSWER_KPIS_FACTS as AnswerFacts, 1).figures[0]).toMatchObject({ figure: '₹30.27', unit: 'B' });
    });
});

// The same facts, with the measure saying how it combines (a version 2 answer always does).
const measured = (facts: TrendFacts, aggregation: 'sum' | 'average' | 'rate'): TrendFacts => ({
    ...facts, series: facts.series.map((s) => ({ ...s, metric: { ...s.metric, aggregation } })),
});

describe('trendSummary', () => {
    it('headlines the latest complete period when the answer does not say the measure can be added up', () => {
        const s = trendSummary(TREND_FACTS as TrendFacts)!;
        expect(s.label).toBe('Total Leads');
        expect(s.headline).toBe('42.0 K');
        expect(s.basis).toBe('latest');
        expect(s.basisNote).toBe('latest, September');
        expect(s.pill).toMatchObject({ text: '+23.02%', tone: 'up', direction: 'up' });
        expect(s.caption).toBe('April → September');
        expect(s.more).toBe(0);
    });

    it('headlines the TOTAL of the complete periods for a measure that adds up, never the last one alone', () => {
        const s = trendSummary(measured(TREND_FACTS as TrendFacts, 'sum'))!;
        // 34107 + 46807 + 48551 + 36618 + 38930 + 41960 = 246973; October is still running, so it is not in it
        expect(s.headline).toBe('2.47 L');
        expect(s.basis).toBe('total');
        expect(s.basisNote).toBe('total, April → September');
        expect(s.headline).not.toBe('42.0 K');
    });

    it('headlines the latest complete period of an average or a rate, which cannot be added up', () => {
        for (const aggregation of ['average', 'rate'] as const) {
            const s = trendSummary(measured(TREND_FACTS as TrendFacts, aggregation))!;
            expect(s).toMatchObject({ headline: '42.0 K', basis: 'latest', basisNote: 'latest, September' });
        }
    });

    it('a trend over periods totals the newest period\'s complete months', () => {
        const facts = TREND_OVERLAY_FACTS as OverlayTrendFacts;
        const summed: OverlayTrendFacts = { ...facts, measures: facts.measures.map((m) => ({ ...m, metric: { ...m.metric, aggregation: 'sum' as const } })) };
        const s = trendSummary(summed)!;
        // 10973621 + 12496904 + 13036826 + 13243649 + 17018650 = 66769650
        expect(s).toMatchObject({ basis: 'total', basisNote: 'total, April → August', headline: '6.68 Cr' });
    });

    it('marks the highest and the lowest complete point', () => {
        const s = trendSummary(TREND_FACTS as TrendFacts)!;
        expect(s.peak).toEqual({ index: 2, value: 48551 });     // June
        expect(s.low).toEqual({ index: 0, value: 34107 });      // April; October is still running and is neither
    });

    it('marks nothing on a line of one point, or of equal points', () => {
        const flat = (values: number[]): TrendFacts => ({
            ...(TREND_FACTS as TrendFacts), in_progress: null,
            series: [{ ...(TREND_FACTS as TrendFacts).series[0], points: values.map((value, i) => ({ label: `P${i}`, value, in_progress: false })) }],
        });
        expect(trendSummary(flat([5]))).toMatchObject({ peak: null, low: null });
        expect(trendSummary(flat([5, 5, 5]))).toMatchObject({ peak: null, low: null });
    });

    it('takes the first of equal peaks, as the backend does', () => {
        const facts: TrendFacts = {
            ...(TREND_FACTS as TrendFacts), in_progress: null,
            series: [{ ...(TREND_FACTS as TrendFacts).series[0], points: [3, 9, 1, 9, 2].map((value, i) => ({ label: `P${i}`, value, in_progress: false })) }],
        };
        expect(trendSummary(facts)).toMatchObject({ peak: { index: 1, value: 9 }, low: { index: 2, value: 1 } });
    });

    it('draws the running period dashed, never as a drop', () => {
        const s = trendSummary(TREND_FACTS as TrendFacts)!;
        const last = s.points[s.points.length - 1];
        expect(last).toMatchObject({ label: 'October', value: null, running: 26042 });
        expect(s.points[s.points.length - 2]).toMatchObject({ label: 'September', value: 41960, running: 41960 });   // the bridge starts here
        expect(s.headline).not.toContain('26');
    });

    it('names the other metrics it does not draw', () => {
        expect(trendSummary(TREND_MULTI_FACTS as TrendFacts)!.more).toBe(1);
    });

    it('takes the newest period of a trend over periods, against the oldest', () => {
        const s = trendSummary(TREND_OVERLAY_FACTS as OverlayTrendFacts)!;
        expect(s.label).toBe('Leads FY26');                 // the fixtures are the earlier facts version, which names a measure from its column
        expect(s.points.map((p) => p.label)).toEqual(['April', 'May', 'June', 'July', 'August']);
        expect(s.points[4].value).toBe(17018650);
        expect(s.caption).toBe('FY-27 vs FY-26');
        expect(s.pill?.direction).toBe('up');
        expect(s.more).toBe(6);
    });

    it('the running month of an overlay is dashed too', () => {
        const s = trendSummary(TREND_OVERLAY_RUNNING_FACTS as OverlayTrendFacts)!;
        expect(s.points[4]).toMatchObject({ value: null, running: 17018650 });
        expect(s.points[3].running).toBe(13243649);
    });

    it('is nothing for a series with no points', () => {
        expect(trendSummary({ ...(TREND_FACTS as TrendFacts), series: [] })).toBeNull();
    });
});

describe('rankRows', () => {
    it('lists the top rows with their values and bar lengths', () => {
        const { rows, label, more } = rankRows(RANKING_FACTS as RankingFacts, 3);
        expect(label).toBe('Total Leads');
        expect(rows.map((r) => r.label)).toEqual(['Diwali Mega Sale', 'Holi Burst', 'Monsoon Push']);
        expect(rows[0].pct).toBe(100);
        expect(rows[1].pct).toBeLessThan(100);
        expect(more).toBe(2);
    });

    it('keeps even a tiny bar visible', () => {
        const facts = { ...(RANKING_FACTS as RankingFacts), items: [{ rank: 1, label: 'a', value: 1000, pct_of_max: 100 }, { rank: 2, label: 'b', value: 1, pct_of_max: 0.1 }] };
        expect(rankRows(facts, 5).rows[1].pct).toBe(2);
    });
});

describe('shareRows', () => {
    it('lists the biggest shares and names the top one', () => {
        const out = shareRows(BREAKDOWN_FACTS as BreakdownFacts, 3);
        expect(out.rows).toHaveLength(3);
        expect(out.topShare).toBe(formatShare((BREAKDOWN_FACTS as BreakdownFacts).top_share_pct));
        expect(out.more).toBe((BREAKDOWN_FACTS as BreakdownFacts).items.length - 3);
    });

    it('writes a tiny share as <0.1% and greys Others and unnamed parts', () => {
        expect(formatShare(0.04)).toBe('<0.1%');
        expect(formatShare(0)).toBe('0.0%');
        expect(formatShare(12.345)).toBe('12.3%');
        expect(formatShare(null)).toBe('');
        const facts = { ...(BREAKDOWN_FACTS as BreakdownFacts), items: [{ label: 'A', value: 5, share_pct: 50 }, { label: 'Other', value: 4, share_pct: 40, is_other: true }, { label: 'Unassigned', value: 1, share_pct: 10 }] };
        expect(shareRows(facts, 5).rows.map((r) => r.muted)).toEqual([false, true, true]);
    });
});

describe('comparisonRows', () => {
    it('takes the last entity\'s value of each measure with its change', () => {
        const { rows } = comparisonRows(COMPARISON_FACTS as ComparisonFacts, 5);
        expect(rows.length).toBeGreaterThan(0);
        expect(rows[0].value).not.toBe('');
        expect(rows[0].caption).not.toBe('');
    });

    it('leaves out what does not fit and says how many', () => {
        const all = (COMPARISON_MANY_FACTS as ComparisonFacts & { measures: unknown[] }).measures.length;
        const { rows, more } = comparisonRows(COMPARISON_MANY_FACTS as ComparisonFacts, 2);
        expect(rows).toHaveLength(2);
        expect(more).toBe(all - 2);
    });

    it('reads a grouped comparison by category, newest series', () => {
        const { rows } = comparisonRows(COMPARISON_GROUPED_FACTS as ComparisonFacts, 3);
        expect(rows).toHaveLength(3);
        expect(rows[0].caption).toBe((COMPARISON_GROUPED_FACTS as { series: string[] }).series.slice(-1)[0]);
    });
});

describe('miniTable', () => {
    const table = {
        schema: [{ header: 'Campaign', accessor: 'name', type: 'string' }, { header: 'Leads', accessor: 'leads', type: 'number' }, { header: 'Spend', accessor: 'spend', type: 'currency' }, { header: 'Day', accessor: 'day', type: 'date' }],
        rows: [{ name: 'Diwali', leads: 54000, spend: 1500000, day: '2026-10-01' }, { name: 'Holi', leads: null, spend: 'x', day: '' }, { name: 'Eid', leads: 3, spend: 4, day: '2026-10-03' }],
        total: 40,
    };

    it('shows the first columns and rows, numbers in the app\'s format', () => {
        const t = miniTable(table, 3, 2);
        expect(t.headers).toEqual(['Campaign', 'Leads', 'Spend']);
        expect(t.rows[0]).toEqual(['Diwali', '54.0 K', '₹15.00 L']);
        expect(t.numeric).toEqual([false, true, true]);
        expect(t.more).toBe(38);                                    // of the 40 the result has
    });

    it('shows an empty value as a dash and a value that is not a number as it is', () => {
        expect(miniTable(table, 3, 3).rows[1]).toEqual(['Holi', '–', 'x']);
    });

    it('follows the number format', () => {
        setNumberFormat('international');
        expect(miniTable(table, 3, 1).rows[0]).toEqual(['Diwali', '54.0 K', '₹1.50 M']);
    });

    it('works without a schema, from the first row\'s keys', () => {
        const t = miniTable({ schema: [], rows: [{ a: 1, b: 'x' }], total: null }, 5, 5);
        expect(t.headers).toEqual(['a', 'b']);
        expect(t.rows).toEqual([['1', 'x']]);
        expect(t.more).toBe(0);
    });

    it('is empty for no rows', () => {
        expect(miniTable({ schema: [], rows: [], total: 0 }, 3, 3)).toEqual({ headers: [], rows: [], numeric: [], more: 0 });
    });
});
