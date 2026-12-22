// The period picker's decisions, apart from the screen: what the user has chosen so far, whether it can be applied, what is
// sent. Pure and dated by the caller, so a test can say what the picker does on any day. No calendar math beyond comparing
// ISO dates: the backend resolves every preset, and it checks the limits again.
import type { PeriodEditRequest, PeriodMode, PeriodOption, PeriodOptions, PeriodView } from '../../types/period';

/** What is picked: nothing yet (the period stays as it is), a preset, or a custom range. */
export type Selection =
    | { kind: 'current' }
    | { kind: 'preset'; id: string }
    | { kind: 'range'; start: string; end: string };

export interface Draft {
    selection: Selection;
    mode: PeriodMode;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Whole days from one ISO date to another (UTC, so no daylight-saving drift); NaN when either is not a date. */
export function daysBetween(from: string, to: string): number {
    if (!ISO.test(from) || !ISO.test(to)) return NaN;
    const a = Date.parse(`${from}T00:00:00Z`);
    const b = Date.parse(`${to}T00:00:00Z`);
    return Number.isNaN(a) || Number.isNaN(b) ? NaN : Math.round((b - a) / DAY_MS);
}

/** An ISO date plus a number of days. */
export function addDays(iso: string, days: number): string {
    const base = Date.parse(`${iso}T00:00:00Z`);
    return Number.isNaN(base) ? iso : new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

export function initialDraft(period: PeriodView): Draft {
    return { selection: { kind: 'current' }, mode: period.mode };
}

export const findPreset = (options: PeriodOptions | null, id: string): PeriodOption | undefined => {
    if (!options) return undefined;
    for (const group of options.groups) {
        const item = group.items.find((candidate) => candidate.id === id);
        if (item) return item;
    }
    return undefined;
};

/** Picks a preset: a moving one starts rolling (what the question's own relative words would do), a fixed one is fixed. */
export function pickPreset(options: PeriodOptions | null, id: string): Draft {
    const item = findPreset(options, id);
    return { selection: { kind: 'preset', id }, mode: item?.rolling ? 'rolling' : 'fixed' };
}

/** A custom range is always fixed. */
export const pickRange = (start: string, end: string): Draft => ({ selection: { kind: 'range', start, end }, mode: 'fixed' });

/**
 * Why a custom range cannot be applied, in a sentence for the user; null when it can. The limits are the organisation's
 * (the calendar in the semantic layer), as GET /periods/options reports them.
 */
export function rangeProblem(start: string, end: string, options: PeriodOptions | null): string | null {
    if (!start || !end) return 'Choose a start and an end date.';
    const span = daysBetween(start, end);
    if (Number.isNaN(span)) return 'Enter the dates as day, month and year.';
    if (span < 0) return 'The end date is before the start date.';
    if (!options) return null;
    const { max_span_days: maxSpan, max_future_days: maxFuture } = options.limits;
    if (span + 1 > maxSpan) return `That range is longer than ${maxSpan.toLocaleString('en-US')} days.`;
    if (daysBetween(options.today, end) > maxFuture) return `The end date is more than ${maxFuture.toLocaleString('en-US')} days ahead.`;
    return null;
}

/** Whether the rolling / fixed choice means anything for what is picked. */
export function rollingChoice(draft: Draft, period: PeriodView, options: PeriodOptions | null): boolean {
    const { selection } = draft;
    if (selection.kind === 'range') return false;
    if (selection.kind === 'preset') return !!findPreset(options, selection.id)?.rolling;
    return period.can_roll;
}

/** The request for what is picked, or null while there is nothing to apply (nothing changed, or the range is not valid). */
export function buildRequest(draft: Draft, period: PeriodView, options: PeriodOptions | null): PeriodEditRequest | null {
    const { selection } = draft;
    if (selection.kind === 'current') {
        if (!period.can_roll || draft.mode === period.mode) return null;
        return { period_id: period.id, choice: { kind: 'mode' }, mode: draft.mode };
    }
    if (selection.kind === 'preset') {
        const mode = rollingChoice(draft, period, options) ? draft.mode : undefined;
        return { period_id: period.id, choice: { kind: 'preset', id: selection.id }, ...(mode ? { mode } : {}) };
    }
    if (rangeProblem(selection.start, selection.end, options)) return null;
    return { period_id: period.id, choice: { kind: 'range', start: selection.start, end: selection.end } };
}

/** Back to the period the question asked for. */
export const resetRequest = (period: PeriodView): PeriodEditRequest => ({ period_id: period.id, choice: { kind: 'reset' } });

/**
 * Which preset shows as the current one: the one whose dates are the dates now. Presets that share dates (a quarter that is
 * also "this quarter") are told apart by the name the answer carries.
 */
export function currentPresetId(options: PeriodOptions | null, period: PeriodView): string | null {
    if (!options) return null;
    const same = options.groups.flatMap((group) => group.items).filter((item) => item.range_text === period.range_text);
    if (same.length === 0) return null;
    return (same.find((item) => item.label.toLowerCase() === period.name.toLowerCase()) ?? same[0]).id;
}

/** The groups that have an item matching the words typed in the search box (all of them for an empty box). */
export function filterGroups(options: PeriodOptions | null, query: string): PeriodOptions['groups'] {
    if (!options) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return options.groups;
    return options.groups
        .map((group) => ({ ...group, items: group.items.filter((item) => item.label.toLowerCase().includes(needle) || item.range_text.toLowerCase().includes(needle)) }))
        .filter((group) => group.items.length > 0);
}
