import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { highlightsFromFacts, readFacts, type Facts } from './facts';
import { inChartData } from './fixtures';

// "This year's sales month wise" with only two months of data, the second one still running: a trend needs three points,
// so the backend puts the two months side by side, and the running one must not be compared with the finished one.
const total = { key: 'total', label: 'Total sales', kind: 'currency', aggregation: 'sum', polarity: 'higher_better' };
const twoMonths = (over: Record<string, unknown> = {}) => ({
    format: 'comparison', layout: 'measures', is_time: true, entities: ['September', 'October'], in_progress: 'October',
    measures: [{ ...total, values: [1110213, 1337874], delta: 227661, delta_pct: 20.51, direction: 'up', steps_pct: [null, 20.51] }],
    ...over,
}) as unknown as Facts;
const render = (f: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts: f }));
const texts = (f: Facts) => highlightsFromFacts(f).map((h) => h.text);

describe('a comparison whose last period is still running', () => {
    it('is read, and an answer stored before the field existed is read the same', () => {
        expect(readFacts(inChartData(twoMonths() as never))).toMatchObject({ format: 'comparison', in_progress: 'October' });
        expect(readFacts(inChartData(twoMonths({ in_progress: null }) as never))).toMatchObject({ format: 'comparison' });
        const old = { ...(twoMonths() as unknown as Record<string, unknown>) };
        delete old.in_progress;
        expect(readFacts(inChartData(old as never))).toMatchObject({ format: 'comparison' });
        expect(readFacts(inChartData(twoMonths({ in_progress: 7 }) as never))).toBeUndefined();
    });

    it('says only that the period is in progress: a change to a part of a month is not news', () => {
        expect(texts(twoMonths())).toEqual(['October in progress']);
    });

    it('shows both figures and says why they are not compared, with no up or down arrow', () => {
        const html = render(twoMonths());
        expect(html).toContain('September');
        expect(html).toContain('October');
        expect(html).toContain('October is still in progress, so it is not compared with the finished September.');
        expect(html).not.toContain('+20.51%');
        expect(html).not.toContain('No change');
    });

    it('with more periods the note names them all and the last step is not shown', () => {
        const three = twoMonths({
            entities: ['August', 'September', 'October'],
            measures: [{ ...total, values: [1000000, 1110213, 1337874], delta: 337874, delta_pct: 33.79, direction: 'up', steps_pct: [null, 11.02, 20.51] }],
        });
        const html = render(three);
        expect(html).toContain('is still in progress, so it is not compared with the finished periods.');
        expect(html).toContain('+11.02%');
        expect(html).not.toContain('+20.51%');
    });

    it('one measure is one card across the whole width, not half of it', () => {
        expect(render(twoMonths())).not.toContain('sm:grid-cols-2');
        const two = twoMonths({ measures: [
            { ...total, values: [1, 2], delta: 1, delta_pct: 100, direction: 'up', steps_pct: [null, 100] },
            { ...total, key: 'orders', label: 'Orders', kind: 'number', values: [3, 4], delta: 1, delta_pct: 33.33, direction: 'up', steps_pct: [null, 33.33] },
        ] });
        expect(render(two)).toContain('sm:grid-cols-2');
    });

    it('a finished period is compared as before', () => {
        const done = twoMonths({ in_progress: null });
        expect(texts(done)).toEqual(['Total sales +20.51%']);
        const html = render(done);
        expect(html).toContain('+20.51%');
        expect(html).not.toContain('still in progress');
    });

    it('stores that are not periods never carry the note', () => {
        const stores = twoMonths({ is_time: false, entities: ['Store A', 'Store B'], in_progress: 'Store B' });
        expect(render(stores)).not.toContain('still in progress');
    });
});
