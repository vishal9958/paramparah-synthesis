import { describe, expect, it } from 'vitest';
import { OPTIONS, TODAY, fixedPeriod, rollingPeriod } from './periodFixtures';
import {
    addDays, buildRequest, currentPresetId, daysBetween, filterGroups, findPreset, initialDraft, pickPreset, pickRange, rangeProblem, resetRequest,
    rollingChoice,
} from './periodPicker.model';

describe('dates', () => {
    it('counts and adds whole days across month ends, leap days and the year', () => {
        expect(daysBetween('2026-10-18', '2026-10-18')).toBe(0);
        expect(daysBetween('2026-10-18', '2026-10-25')).toBe(7);
        expect(daysBetween('2026-10-18', '2026-10-11')).toBe(-7);
        expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
        expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
        expect(daysBetween('2026-10-18', '')).toBeNaN();
        expect(daysBetween('2026-13-45', '2026-10-18')).toBeNaN();
        expect(addDays('2026-10-18', 366)).toBe('2027-10-19');
        expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    });
});

describe('a custom range', () => {
    it('is fine when it is whole, in order, and inside the limits', () => {
        expect(rangeProblem('2026-04-01', '2026-10-18', OPTIONS)).toBeNull();
        expect(rangeProblem('2026-10-18', '2026-10-18', OPTIONS)).toBeNull();
        expect(rangeProblem('2026-04-01', addDays(TODAY, 366), OPTIONS)).toBeNull();
    });

    it('says what is wrong in a sentence', () => {
        expect(rangeProblem('', '2026-10-18', OPTIONS)).toMatch(/start and an end/);
        expect(rangeProblem('2026-10-18', '', OPTIONS)).toMatch(/start and an end/);
        expect(rangeProblem('18/10/2026', '2026-10-18', OPTIONS)).toMatch(/day, month and year/);
        expect(rangeProblem('2026-10-18', '2026-10-17', OPTIONS)).toMatch(/before the start/);
        expect(rangeProblem('2000-01-01', '2026-10-18', OPTIONS)).toBe('That range is longer than 3,660 days.');
        expect(rangeProblem('2026-04-01', addDays(TODAY, 367), OPTIONS)).toBe('The end date is more than 366 days ahead.');
    });

    it('checks the order alone while the limits are not known yet', () => {
        expect(rangeProblem('2000-01-01', '2026-10-18', null)).toBeNull();
        expect(rangeProblem('2026-10-18', '2026-10-17', null)).toMatch(/before the start/);
    });

    it('uses the limits the organisation set', () => {
        const strict = { ...OPTIONS, limits: { max_span_days: 31, max_future_days: 0 } };
        expect(rangeProblem('2026-09-18', '2026-10-18', strict)).toBeNull();
        expect(rangeProblem('2026-09-17', '2026-10-18', strict)).toBe('That range is longer than 31 days.');
        expect(rangeProblem('2026-10-01', '2026-10-19', strict)).toBe('The end date is more than 0 days ahead.');
    });
});

describe('picking', () => {
    it('a moving quick pick starts rolling, a named period is fixed, a custom range is fixed', () => {
        expect(pickPreset(OPTIONS, 'last_7_days')).toEqual({ selection: { kind: 'preset', id: 'last_7_days' }, mode: 'rolling' });
        expect(pickPreset(OPTIONS, 'fy_2026').mode).toBe('fixed');
        expect(pickPreset(null, 'last_7_days').mode).toBe('fixed');
        expect(pickRange('2026-04-01', '2026-06-30')).toEqual({ selection: { kind: 'range', start: '2026-04-01', end: '2026-06-30' }, mode: 'fixed' });
    });

    it('finds a pick by id in any group', () => {
        expect(findPreset(OPTIONS, 'fy_2025')?.label).toBe('FY-25');
        expect(findPreset(OPTIONS, 'nope')).toBeUndefined();
        expect(findPreset(null, 'fy_2025')).toBeUndefined();
    });

    it('offers rolling or fixed only where it means something', () => {
        const rolling = rollingPeriod();
        expect(rollingChoice(initialDraft(rolling), rolling, OPTIONS)).toBe(true);
        expect(rollingChoice(initialDraft(fixedPeriod()), fixedPeriod(), OPTIONS)).toBe(false);
        expect(rollingChoice(pickPreset(OPTIONS, 'last_7_days'), fixedPeriod(), OPTIONS)).toBe(true);
        expect(rollingChoice(pickPreset(OPTIONS, 'fy_2026'), rolling, OPTIONS)).toBe(false);
        expect(rollingChoice(pickRange('2026-04-01', '2026-06-30'), rolling, OPTIONS)).toBe(false);
    });
});

describe('what is sent', () => {
    const rolling = rollingPeriod();

    it('nothing while nothing has changed', () => {
        expect(buildRequest(initialDraft(rolling), rolling, OPTIONS)).toBeNull();
        expect(buildRequest(initialDraft(fixedPeriod()), fixedPeriod(), OPTIONS)).toBeNull();
    });

    it('only a change of mode, for a period that moves', () => {
        expect(buildRequest({ ...initialDraft(rolling), mode: 'fixed' }, rolling, OPTIONS)).toEqual({ period_id: 'p1', choice: { kind: 'mode' }, mode: 'fixed' });
        // a fixed period has nothing to roll: a mode on it is not a change
        expect(buildRequest({ ...initialDraft(fixedPeriod()), mode: 'rolling' }, fixedPeriod(), OPTIONS)).toBeNull();
    });

    it('a quick pick, with the mode only when the pick can move', () => {
        expect(buildRequest(pickPreset(OPTIONS, 'last_7_days'), rolling, OPTIONS)).toEqual({ period_id: 'p1', choice: { kind: 'preset', id: 'last_7_days' }, mode: 'rolling' });
        expect(buildRequest({ ...pickPreset(OPTIONS, 'last_7_days'), mode: 'fixed' }, rolling, OPTIONS)).toEqual({ period_id: 'p1', choice: { kind: 'preset', id: 'last_7_days' }, mode: 'fixed' });
        expect(buildRequest(pickPreset(OPTIONS, 'fy_2026'), rolling, OPTIONS)).toEqual({ period_id: 'p1', choice: { kind: 'preset', id: 'fy_2026' } });
    });

    it('a custom range, never with a mode, and only a valid one', () => {
        expect(buildRequest(pickRange('2026-04-01', '2026-06-30'), rolling, OPTIONS)).toEqual({ period_id: 'p1', choice: { kind: 'range', start: '2026-04-01', end: '2026-06-30' } });
        expect(buildRequest(pickRange('2026-06-30', '2026-04-01'), rolling, OPTIONS)).toBeNull();
        expect(buildRequest(pickRange('2000-01-01', '2026-06-30'), rolling, OPTIONS)).toBeNull();
    });

    it('going back to what the question asked for', () => {
        expect(resetRequest(rolling)).toEqual({ period_id: 'p1', choice: { kind: 'reset' } });
    });
});

describe('the choices on screen', () => {
    it('marks the pick whose dates are the dates now; the name tells equal dates apart', () => {
        expect(currentPresetId(OPTIONS, rollingPeriod())).toBe('fytd');
        expect(currentPresetId(OPTIONS, fixedPeriod())).toBe('fy_2026');
        expect(currentPresetId(OPTIONS, rollingPeriod({ range_text: '5 Jan - 9 Jan 2026' }))).toBeNull();
        expect(currentPresetId(null, rollingPeriod())).toBeNull();
        const twins = { ...OPTIONS, groups: [{ id: 'g', label: 'G', items: [
            { id: 'a', label: 'This month', range_text: '1 Oct - 31 Oct 2026', rolling: true },
            { id: 'b', label: 'October 2026', range_text: '1 Oct - 31 Oct 2026', rolling: false },
        ] }] };
        expect(currentPresetId(twins, rollingPeriod({ name: 'October 2026', range_text: '1 Oct - 31 Oct 2026' }))).toBe('b');
        expect(currentPresetId(twins, rollingPeriod({ name: 'Something else', range_text: '1 Oct - 31 Oct 2026' }))).toBe('a');
    });

    it('searches the labels and the dates, and drops the groups with nothing left', () => {
        expect(filterGroups(OPTIONS, '')).toBe(OPTIONS.groups);
        expect(filterGroups(OPTIONS, '  ')).toBe(OPTIONS.groups);
        expect(filterGroups(OPTIONS, 'fy-2').map((g) => g.id)).toEqual(['fiscal_years']);
        expect(filterGroups(OPTIONS, 'FY-25')[0].items.map((i) => i.id)).toEqual(['fy_2025']);
        expect(filterGroups(OPTIONS, '11 oct')[0].items.map((i) => i.id)).toEqual(['last_7_days']);
        expect(filterGroups(OPTIONS, 'zzz')).toEqual([]);
        expect(filterGroups(null, 'x')).toEqual([]);
    });
});
