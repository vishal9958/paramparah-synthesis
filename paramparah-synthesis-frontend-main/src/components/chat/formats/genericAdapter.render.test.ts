import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// What a port gets out of the box: the adapter pointed at the dependency-free formatter.
vi.mock('./formatAdapter', async () => await import('./genericFormat'));

import FormatVisual from './FormatVisual';
import { highlightsFromFacts, formatFactValue } from './facts';
import { ALL_FACTS, ANSWER_FACTS, RANKING_FACTS, TREND_OVERLAY_FACTS } from './fixtures';

describe('the visuals on the generic formatter', () => {
    it('every format renders, with no stray "undefined" or "NaN", and none of the host\'s units', () => {
        for (const facts of ALL_FACTS) {
            const html = renderToStaticMarkup(createElement(FormatVisual, { facts }));
            expect(html.length).toBeGreaterThan(0);
            expect(html).not.toContain('undefined');
            expect(html).not.toContain('NaN');
            expect(html).not.toContain('₹');
            expect(html).not.toMatch(/\d\s?(Cr|L)\b/);
        }
    });

    it('formats through the adapter: the figure and the exact figure beneath it', () => {
        const html = renderToStaticMarkup(createElement(FormatVisual, { facts: ANSWER_FACTS }));
        expect(html).toContain('273.02K');
        expect(html).toContain('273,015');
        expect(html).toContain('$98.63M');
    });

    it('the ranking leader and its second metric', () => {
        const html = renderToStaticMarkup(createElement(FormatVisual, { facts: RANKING_FACTS }));
        expect(html).toContain('1.49M');
        expect(html).toContain('$315.71M');
    });

    it('chips and values use the same formatter', () => {
        expect(highlightsFromFacts(TREND_OVERLAY_FACTS).map((h) => h.text)[0]).toBe('FY-26 vs FY-27 · April → August');
        expect(formatFactValue(5569100000, { key: 'Profit', kind: 'currency' })).toBe('$5.57B');
    });
});
