import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { readFacts, type Facts } from './facts';
import { ANSWER_FACTS, ANSWER_KPIS_FACTS, inChartData } from './fixtures';

const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));
const count = (html: string, part: string) => html.split(part).length - 1;

describe('ten KPIs in one row', () => {
    const html = render(ANSWER_KPIS_FACTS);

    it('are valid facts with a tile for each, nothing left out', () => {
        const f = readFacts(inChartData(ANSWER_KPIS_FACTS));
        expect(f).toMatchObject({ format: 'answer' });
        expect((f as { tiles: unknown[] }).tiles).toHaveLength(10);
        expect(html).not.toContain('Not drawn here');
        for (const label of ['Revenue', 'Leads', 'Referral Revenue', 'Gross Spend', 'Net Spend', 'CPL', 'Conversion', 'CPA', 'Profit', 'Profit Margin']) {
            expect(html).toContain(label);
        }
    });

    it('each figure is on one line: never wraps, whatever its length', () => {
        expect(count(html, 'whitespace-nowrap')).toBe(10);
    });

    it('the unit is a small suffix beside the number, not a word that can fall to the next line', () => {
        expect(html).toContain('₹3026.82<span');
        expect(html).toMatch(/₹3026\.82<span[^>]*>Cr<\/span>/);
        expect(html).toMatch(/>6\.68<span[^>]*>Cr<\/span>/);
    });

    it('a figure without a unit has no suffix', () => {
        expect(html).toContain('₹292.79</div>');
        expect(html).toContain('26.9%</div>');
    });

    it('the full formatted figure is the tile\'s tooltip, and the exact value sits beneath', () => {
        expect(html).toContain('title="₹3026.82 Cr"');
        expect(html).toContain('₹30,26,81,75,156');
        expect(html).toContain('26.91%');
    });

    it('the grid fits as many columns as the card has room for, whatever the viewport', () => {
        expect(html).toContain('repeat(auto-fit');
        expect(html).toContain('minmax(min(144px, 100%), 1fr)');
        expect(html).not.toContain('lg:grid-cols');                 // no viewport breakpoints
    });

    it('before it is measured every figure has the same fixed size, so the tiles look alike', () => {
        expect(count(html, 'text-2xl')).toBe(10);
        // the shared size is set only once measured: until then the only inline font size is the unit suffix's
        const inline = html.match(/font-size:[^;"]+/g) ?? [];
        expect(inline.every((v) => v === 'font-size:0.6em')).toBe(true);
    });
});

describe('a single figure', () => {
    it('is one tile, still on one line', () => {
        const html = render(ANSWER_FACTS);
        expect(html).toContain('whitespace-nowrap');
    });

    it('one tile alone is as wide as the card: empty columns collapse', () => {
        const one = { format: 'answer', tiles: [{ key: 'Revenue', label: 'Revenue', kind: 'currency', value: 98633010.99 }] } as unknown as Facts;
        expect(render(one)).toContain('repeat(auto-fit');
    });
});

describe('KPIs that are left out are named, not dropped', () => {
    it('shows the note and the way into the table', () => {
        const withOmitted = { ...(ANSWER_KPIS_FACTS as object), omitted_metrics: ['Margin 2', 'Margin 3'] } as unknown as Facts;
        const html = render(withOmitted);
        expect(html).toContain('Not drawn here');
        expect(html).toContain('Margin 2, Margin 3');
    });

    it('answer facts with the list are still valid', () => {
        const withOmitted = inChartData({ ...(ANSWER_KPIS_FACTS as object), omitted_metrics: ['X'] } as unknown as Facts);
        expect(readFacts(withOmitted)).toBeDefined();
        expect(readFacts(inChartData({ ...(ANSWER_KPIS_FACTS as object), omitted_metrics: 'X' } as unknown as Facts))).toBeUndefined();
    });
});
