import type { OverlayMeasure } from './facts';
import { ACCENT_HEX, EARLIER_PERIOD_COLORS } from './theme';

const MONTH_WORD = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

/** One colour per period, oldest first: the earlier ones step back, the newest is the accent. Past the palette the earlier colours repeat. */
export function periodColors(count: number): string[] {
    const earlier = EARLIER_PERIOD_COLORS[Math.min(Math.max(count, 2), EARLIER_PERIOD_COLORS.length + 1) - 2];
    return [...Array.from({ length: Math.max(count, 2) - 1 }, (_, i) => earlier[i % earlier.length]), ACCENT_HEX];
}

const GRAIN_UNITS: Record<string, string> = { day: 'days', week: 'weeks', month: 'months', quarter: 'quarters', year: 'years' };

/**
 * What one point on the x axis is, in the plural ("months"), else the neutral "periods". A version 2 answer
 * states its grain; for an answer stored without one the labels are checked for month names.
 */
export function periodUnit(labels: string[], grain?: string | null): string {
    if (grain) return GRAIN_UNITS[grain] ?? 'periods';
    return labels.every((l) => MONTH_WORD.test(l.trim().split(/\s+/).pop() ?? '')) ? 'months' : 'periods';
}

/** "FY-27 higher in 3 of 5 months" — higher, not "ahead": for a cost, more is not better. */
export function higherText(measure: OverlayMeasure, newest: string, unit: string): string | null {
    const a = measure.ahead;
    if (!a || a.months < 2) return null;
    if (a.newer === a.months) return `${newest} higher in all ${a.months} ${unit}`;
    if (a.newer === 0) return `${newest} lower in all ${a.months} ${unit}`;
    return `${newest} higher in ${a.newer} of ${a.months} ${unit}`;
}
