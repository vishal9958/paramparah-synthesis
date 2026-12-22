import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import type { Facts } from './facts';
import {
    ALL_FACTS, ANSWER_FACTS, BREAKDOWN_FACTS, COMPARISON_FACTS, LISTING_FACTS, RANKING_FACTS, TREND_FACTS,
} from './fixtures';

// Rendered to a string in the node test environment (no jsdom): what each visual shows, not how
// it behaves when clicked. recharts needs a measured container, so the trend's line itself is
// checked in the browser; its text (summary, in-progress note) is checked here.
const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));

describe('every format draws something', () => {
    it('renders without throwing and with no stray "undefined" or "NaN"', () => {
        for (const facts of ALL_FACTS) {
            const html = render(facts);
            expect(html.length).toBeGreaterThan(0);
            expect(html).not.toContain('undefined');
            expect(html).not.toContain('NaN');
        }
    });
});

describe('answer: stat tiles', () => {
    const html = render(ANSWER_FACTS);
    it('shows the label, the short figure and the exact one beneath it', () => {
        expect(html).toContain('Total Leads');
        expect(html).toContain('2.73 L');
        expect(html).toContain('2,73,015');
        expect(html).toContain('Total Spend');
        expect(html).toContain('₹9.86 Cr');
    });
    it('leaves the heading to the card: no title and no frame of its own', () => {
        expect(html).not.toContain('<h4');
        expect(html).not.toContain('<section');
    });
});

describe('ranking: leaderboard', () => {
    const html = render(RANKING_FACTS);
    it('lists the entries in order with rank badges', () => {
        const order = ['Diwali Mega Sale', 'Holi Burst', 'Monsoon Push'].map((n) => html.indexOf(n));
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
    it('scales the bars to the leader and shows the second metric', () => {
        expect(html).toContain('width:100%');
        expect(html).toMatch(/width:95\.2\d%/);
        expect(html).toContain('Total Spend');
    });
    it('carries the highlights above the list', () => {
        expect(html).toContain('Leader: Diwali Mega Sale');
        expect(html).toContain('4.98% ahead of #2');
    });
});

describe('trend', () => {
    const html = render(TREND_FACTS);
    it('says which period is still running, in text and for screen readers', () => {
        expect(html).toContain('October is still in progress, so it is not compared with the completed periods.');
        expect(html).toContain('Peak June, 48.6 K');
        expect(html).toContain('Low April, 34.1 K');
    });
    it('puts peak, low, change and the running period in the chips', () => {
        expect(html).toContain('Peak: June');
        expect(html).toContain('+23.02% April → September');
        expect(html).toContain('October in progress');
    });
    it('does not mention a running period when there is none', () => {
        const done = JSON.parse(JSON.stringify(TREND_FACTS)) as { in_progress: string | null; series: Array<{ points: Array<{ in_progress: boolean }> }> };
        done.in_progress = null;
        done.series.forEach((s) => s.points.forEach((p) => { p.in_progress = false; }));
        const complete = done as unknown as Facts;
        expect(render(complete)).not.toContain('in progress');
    });
});

describe('comparison: delta cards', () => {
    const html = render(COMPARISON_FACTS);
    it('shows both sides of each measure and the signed change', () => {
        expect(html).toContain('FY-26');
        expect(html).toContain('FY-27');
        expect(html).toContain('2.81 L');
        expect(html).toContain('2.73 L');
        expect(html).toContain('−2.97%');
        expect(html).toContain('+6.93%');
    });
    it('colours a time comparison by direction, and not an entity comparison', () => {
        expect(html).toContain('text-red-700');
        expect(html).toContain('text-emerald-700');
        const entities = render({ ...COMPARISON_FACTS, is_time: false } as Facts);
        expect(entities).not.toContain('text-red-700');
        expect(entities).not.toContain('text-emerald-700');
    });
});

describe('breakdown: share bars', () => {
    const html = render(BREAKDOWN_FACTS);
    it('draws a proportion bar and a row with the percentage for every part', () => {
        expect(html).toContain('role="img"');
        for (const part of ['South', 'North', 'West', 'Central', 'East', 'TLC', 'Unassigned']) expect(html).toContain(part);
        expect(html).toContain('42.5%');
        expect(html).toContain('&lt;0.1%');
        expect(html).not.toContain('>0.0%<');
    });
    it('describes the shares for screen readers', () => {
        expect(html).toContain('aria-label="Share of Total Leads: South 42.45%');
    });
});

describe('listing', () => {
    it('is only a row-count chip: the table is the answer', () => {
        const html = render(LISTING_FACTS);
        expect(html).toContain('30 results');
        expect(html).not.toContain('<section');
    });
});

describe('the note about metrics left out', () => {
    const omitted = { ...RANKING_FACTS, omitted_metrics: ['Gross Spend'] } as unknown as Facts;
    it('is a button that opens the table when the card can switch', () => {
        const html = renderToStaticMarkup(createElement(FormatVisual, { facts: omitted, onShowTable: () => undefined }));
        expect(html).toContain('Not drawn here');
        expect(html).toContain('<button');
        expect(html).toContain('Show it in the Table');
    });
    it('is plain text when there is no table to switch to', () => {
        const html = render(omitted);
        expect(html).toContain('It is in the table');
        expect(html).not.toContain('<button');
    });
});
