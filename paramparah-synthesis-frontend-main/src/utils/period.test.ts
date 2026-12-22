import { describe, expect, it } from 'vitest';
import { fixedPeriod, inChartData, rollingPeriod, timePeriod } from '../components/period/periodFixtures';
import { periodKey, periodLine, primaryPeriod, readPeriod, summaryStale } from './period';

describe('reading the period of an answer', () => {
    it('reads what the backend sent', () => {
        const view = readPeriod(inChartData(timePeriod()));
        expect(view?.status).toBe('bound');
        expect(view?.editable).toBe(true);
        expect(view?.periods).toHaveLength(1);
        expect(view?.periods[0]).toMatchObject({ id: 'p1', name: 'This financial year to date', mode: 'rolling', can_roll: true, start: '2026-04-01' });
        expect(view?.text_range).toBe('1 Apr - 18 Oct 2026');
    });

    it('is undefined for an answer with no period, and for anything that is not one', () => {
        for (const value of [undefined, null, 'x', 4, [], {}, { time_period: null }, { time_period: 'x' }, { time_period: {} }, { time_period: { periods: [] } }]) {
            expect(readPeriod(value)).toBeUndefined();
        }
    });

    it('drops a period that is missing its words, and keeps the ones that are whole', () => {
        const raw = { time_period: { ...timePeriod(), periods: [{ id: 'p1' }, rollingPeriod({ id: 'p2' })] } };
        expect(readPeriod(raw)?.periods.map((p) => p.id)).toEqual(['p2']);
        expect(readPeriod({ time_period: { ...timePeriod(), periods: [{ id: 'p1' }] } })).toBeUndefined();
    });

    it('is careful with what it does not know: a missing flag is the cautious value', () => {
        const view = readPeriod({ time_period: { periods: [{ id: 'p1', name: 'Last 7 days', range_text: '11 Oct - 17 Oct 2026' }] } });
        expect(view).toMatchObject({ status: 'unbound', editable: false, edited: false, text_range: '11 Oct - 17 Oct 2026', summary_range: null });
        expect(view?.periods[0]).toMatchObject({ role: 'primary', mode: 'rolling', can_roll: false, label: 'Last 7 days', start: null });
    });
});

describe('the summary and the card', () => {
    it('the summary is out of date when it was written for other dates than the card shows now', () => {
        expect(summaryStale(timePeriod())).toBe(false);
        expect(summaryStale(timePeriod({ text_range: '1 Apr - 19 Oct 2026' }))).toBe(true);
        expect(summaryStale(timePeriod({ summary_range: null, text_range: '1 Apr - 19 Oct 2026' }))).toBe(false);
        expect(summaryStale(undefined)).toBe(false);
    });
});

describe('words and keys', () => {
    it('says each period with its dates, side by side for a comparison', () => {
        expect(periodLine(timePeriod())).toBe('This financial year to date: 1 Apr - 18 Oct 2026');
        const comparison = timePeriod({ periods: [rollingPeriod(), fixedPeriod({ id: 'p2', role: 'comparison' })] });
        expect(periodLine(comparison)).toBe('This financial year to date: 1 Apr - 18 Oct 2026 vs FY-26: 1 Apr 2025 - 31 Mar 2026');
        expect(primaryPeriod(comparison).id).toBe('p1');
        expect(primaryPeriod(timePeriod({ periods: [fixedPeriod({ role: 'comparison' })] })).id).toBe('p1');
    });

    it('the key changes with the dates and with nothing else', () => {
        const a = timePeriod();
        expect(periodKey(a)).toBe(periodKey(timePeriod({ edited: true, summary_range: null })));
        expect(periodKey(a)).not.toBe(periodKey(timePeriod({ periods: [rollingPeriod({ end: '2026-10-19' })] })));
        expect(periodKey(undefined)).toBe('');
    });
});
