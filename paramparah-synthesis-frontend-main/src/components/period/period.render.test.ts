import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OPTIONS, fixedPeriod, rollingPeriod, timePeriod } from './periodFixtures';

// The dialog's choices come from the period store, which asks the server; the body under test is given them.
vi.mock('../../services/periodService', () => ({ fetchPeriodOptions: vi.fn() }));

import PeriodChip from './PeriodChip';
import PeriodNotice from './PeriodNotice';
import { PeriodDialogBody, type PeriodDialogBodyProps } from './PeriodDialog';

const chip = (period = timePeriod(), props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(PeriodChip, { period, ...props }));

describe('the period chip', () => {
    it('says the name and the dates, and that the period moves with the date', () => {
        const html = chip();
        expect(html).toContain('This financial year to date');
        expect(html).toContain('>1 Apr - 18 Oct 2026<');
        expect(html).toContain('data-testid="period-rolling"');
        expect(html).toContain('Moves with the date.');
    });

    it('is a button that opens the picker only when the answer can be changed and the caller can change it', () => {
        expect(chip(timePeriod(), { onEdit: () => undefined })).toMatch(/^<button[^>]*title="Change the period"/);
        expect(chip(timePeriod({ editable: false, reason: 'Its dates are in the query.' }), { onEdit: () => undefined })).not.toContain('<button');
        expect(chip(timePeriod())).not.toContain('<button');
    });

    it('a period that stays has no mark for moving', () => {
        const html = chip(timePeriod({ periods: [fixedPeriod()] }));
        expect(html).toContain('FY-26');
        expect(html).toContain('1 Apr 2025 - 31 Mar 2026');
        expect(html).not.toContain('data-testid="period-rolling"');
    });

    it('says when the user changed it from the question', () => {
        expect(chip(timePeriod({ edited: true }))).toContain('>edited<');
        expect(chip(timePeriod({ edited: true }))).toContain('Changed from the question.');
        expect(chip()).not.toContain('>edited<');
    });

    it('an answer whose dates are in its own query shows them, with the reason it cannot change', () => {
        const html = chip(timePeriod({ status: 'unbound', editable: false, reason: 'The dates are written into this answer.' }), { onEdit: () => undefined });
        expect(html).toContain('1 Apr - 18 Oct 2026');
        expect(html).toContain('title="The dates are written into this answer."');
        expect(html).toContain('data-testid="period-locked"');
        expect(html).not.toContain('<button');
        expect(chip()).not.toContain('data-testid="period-locked"');
    });

    it('a comparison shows both periods and is not changeable', () => {
        const html = chip(timePeriod({ periods: [rollingPeriod(), fixedPeriod({ id: 'p2', role: 'comparison' })], editable: false }), { onEdit: () => undefined });
        expect(html).toContain('This financial year to date: 1 Apr - 18 Oct 2026 vs FY-26: 1 Apr 2025 - 31 Mar 2026');
        expect(html).not.toContain('<button');
    });

    it('the compact form (a tile) is just the dates', () => {
        const html = chip(timePeriod(), { compact: true });
        expect(html).toContain('1 Apr - 18 Oct 2026');
        expect(html).not.toContain('This financial year to date</span>');
    });
});

describe('the note about the written summary', () => {
    const notice = (period: Parameters<typeof PeriodNotice>[0]['period']) => renderToStaticMarkup(createElement(PeriodNotice, { period }));

    it('appears only when the card and the summary are for different dates', () => {
        expect(notice(timePeriod({ text_range: '1 Apr - 19 Oct 2026' }))).toContain('The written summary describes 1 Apr - 18 Oct 2026. The numbers below are for 1 Apr - 19 Oct 2026.');
        expect(notice(timePeriod())).toBe('');
        expect(notice(undefined)).toBe('');
    });
});

describe('the period dialog', () => {
    const props = (over: Partial<PeriodDialogBodyProps> = {}): PeriodDialogBodyProps => ({
        period: timePeriod(), options: OPTIONS, optionsStatus: 'ready', onApply: vi.fn(), onClose: vi.fn(), ...over,
    });
    const dialog = (over: Partial<PeriodDialogBodyProps> = {}) => renderToStaticMarkup(createElement(PeriodDialogBody, props(over)));

    it('says what the answer is for now, and offers the quick picks in their groups with the dates of each', () => {
        const html = dialog();
        expect(html).toContain('role="dialog"');
        expect(html).toContain('Now: ');
        expect(html).toContain('This financial year to date: 1 Apr - 18 Oct 2026');
        expect(html).toContain('aria-label="Quick picks"');
        expect(html).toContain('aria-label="Financial years"');
        expect(html).toContain('Last 7 days');
        expect(html).toContain('11 Oct - 17 Oct 2026');
        expect(html).toContain('FY-25');
    });

    it('marks the pick that is the current one, and nothing is applicable yet', () => {
        const html = dialog();
        expect(html).toContain('aria-label="current"');
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Apply<\/button>|<button[^>]*disabled=""[^>]*>(<svg.*?<\/svg>)?Apply<\/button>/);
    });

    it('offers "keep it moving" / "fix these dates" for a period that moves, not for one that stays', () => {
        expect(dialog()).toContain('Fix these dates');
        expect(dialog()).toContain('Keep it moving');
        const fixed = dialog({ period: timePeriod({ periods: [fixedPeriod()] }) });
        expect(fixed).not.toContain('Fix these dates');
    });

    it('offers the way back only to an answer that was changed', () => {
        expect(dialog()).not.toContain('Back to the original');
        expect(dialog({ period: timePeriod({ edited: true }) })).toContain('Back to the original');
    });

    it('tells that the written summary is not rewritten', () => {
        expect(dialog()).toContain('The written summary above the chart describes 1 Apr - 18 Oct 2026. It is not rewritten when the period changes.');
        expect(dialog({ period: timePeriod({ summary_range: null }) })).not.toContain('not rewritten');
    });

    it('waits for the choices, and tells when they cannot be loaded, leaving the custom range', () => {
        const loading = dialog({ options: null, optionsStatus: 'loading' });
        expect(loading).toContain('Loading the choices');
        expect(loading).not.toContain('Search the choices');
        const failed = dialog({ options: null, optionsStatus: 'error', optionsError: 'The server is busy.', onRetryOptions: () => undefined });
        expect(failed).toContain('The server is busy.');
        expect(failed).toContain('Try again');
        expect(failed).toContain('Custom range');
    });
});
