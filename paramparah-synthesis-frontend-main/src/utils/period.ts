// Reading the period of an answer. Pure: the dates are the backend's, this only checks what arrived and words a few lines.
import type { PeriodView, TimePeriodView } from '../types/period';

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';

function readPeriodView(raw: unknown): PeriodView | null {
    if (!isRec(raw) || !str(raw.id) || !str(raw.name) || !str(raw.range_text)) return null;
    return {
        id: raw.id,
        role: raw.role === 'comparison' ? 'comparison' : 'primary',
        phrase: str(raw.phrase) ? raw.phrase : null,
        name: raw.name,
        label: str(raw.label) ? raw.label : raw.name,
        range_text: raw.range_text,
        start: str(raw.start) ? raw.start : null,
        end: str(raw.end) ? raw.end : null,
        mode: raw.mode === 'fixed' ? 'fixed' : 'rolling',
        can_roll: raw.can_roll === true,
    };
}

/**
 * The period an answer shows, from its chart_data (a snapshot's `time_period`, or a tile's slim copy of it). Undefined for
 * an answer that has none (made before the feature, or a question that named no period) and for anything unreadable.
 */
export function readPeriod(chartData: unknown): TimePeriodView | undefined {
    const raw = isRec(chartData) ? chartData.time_period : undefined;
    if (!isRec(raw) || !Array.isArray(raw.periods)) return undefined;
    const periods = raw.periods.map(readPeriodView).filter((p): p is PeriodView => p !== null);
    if (periods.length === 0) return undefined;
    return {
        v: typeof raw.v === 'number' ? raw.v : 1,
        status: raw.status === 'bound' ? 'bound' : 'unbound',
        editable: raw.editable === true,
        reason: str(raw.reason) ? raw.reason : null,
        edited: raw.edited === true,
        periods,
        text_range: str(raw.text_range) ? raw.text_range : periods[0].range_text,
        summary_range: str(raw.summary_range) ? raw.summary_range : null,
    };
}

/** The written summary above the card describes a different range than the card shows now (the period was edited or moved). */
export function summaryStale(view: TimePeriodView | undefined): boolean {
    return !!view && !!view.summary_range && view.summary_range !== view.text_range;
}

/** "This financial year to date: 1 Apr - 18 Oct 2026" (several periods are joined). */
export function periodLine(view: TimePeriodView): string {
    return view.periods.map((p) => `${p.name}: ${p.range_text}`).join(' vs ');
}

/** A key that changes whenever the dates change: lets a table throw away its search / sort / pages. */
export function periodKey(view: TimePeriodView | undefined): string {
    return view ? view.periods.map((p) => `${p.id}:${p.start ?? ''}..${p.end ?? ''}`).join('|') : '';
}

/** The first period (what a single chip shows). */
export const primaryPeriod = (view: TimePeriodView): PeriodView => view.periods.find((p) => p.role === 'primary') ?? view.periods[0];
