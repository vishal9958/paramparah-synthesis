import type { ResponseFormat, ResponseView } from '../types';
import { readFacts } from '../components/chat/formats/facts';

export const RESPONSE_FORMATS: readonly ResponseFormat[] = [
    'answer',
    'ranking',
    'trend',
    'comparison',
    'breakdown',
    'listing',
    'legacy',
];

// Anything that isn't a format name we know (null, an older message, a future format the
// backend adds before the UI learns about it) renders exactly like a pre-format answer.
export function normalizeResponseFormat(value: unknown): ResponseFormat {
    return typeof value === 'string' && (RESPONSE_FORMATS as readonly string[]).includes(value)
        ? (value as ResponseFormat)
        : 'legacy';
}

export function readDefaultView(chartData: unknown): ResponseView | undefined {
    if (!chartData || typeof chartData !== 'object') return undefined;
    const view = (chartData as { default_view?: unknown }).default_view;
    return view === 'chart' || view === 'table' ? view : undefined;
}

// The question itself asked for the view ("as a table", "as a chart"), as opposed to the answer format's own default:
// the user's preferred view does not override an explicit ask. Only answers written after the flag existed carry it.
export function isExplicitView(chartData: unknown): boolean {
    return !!chartData && typeof chartData === 'object' && (chartData as { default_view_explicit?: unknown }).default_view_explicit === true;
}

// The toggle between the chart and the table only exists for V2 data, so a requested
// 'table' on legacy data would leave the user stuck on a table with no way back.
export function resolveInitialView(requested: ResponseView | undefined, isV2: boolean): ResponseView {
    if (requested === 'table' && !isV2) return 'chart';
    return requested ?? (isV2 ? 'table' : 'chart');
}

// /paginate and similar refetches replace chart_data wholesale with their response. If that
// response doesn't repeat what the backend attached to the ORIGINAL chart_data for the answer's
// format — `default_view` (the tab to open on) and `facts` (the numbers behind the format's
// visual) — carry the previous ones over, so a later remount still shows the same answer.
export function carryDefaultView<T extends object>(next: T, prev: unknown): T {
    if (!next || typeof next !== 'object') return next;
    let result: T = next;
    if (readDefaultView(result) === undefined) {
        const carried = readDefaultView(prev);
        if (carried !== undefined) {
            result = { ...result, default_view: carried };
            if (isExplicitView(prev)) result = { ...result, default_view_explicit: true };
        }
    }
    if (readFacts(result) === undefined && readFacts(prev) !== undefined) {
        result = { ...result, facts: (prev as { facts: unknown }).facts };
    }
    // A refresh's stamp belongs to the answer, not to the page that was just fetched.
    const stamp = (prev as { refreshed_at?: unknown } | null | undefined)?.refreshed_at;
    if (typeof stamp === 'string' && (result as { refreshed_at?: unknown }).refreshed_at === undefined) {
        result = { ...result, refreshed_at: stamp };
    }
    return result;
}

// A whole new answer (a refresh, a change of period) replaces chart_data: only the tab it opens on is carried over.
// Its facts and stamp are the new ones; facts from before must not sit beside the new rows.
export function carryView<T extends object>(fresh: T, prev: unknown): T {
    if (!fresh || typeof fresh !== 'object' || readDefaultView(fresh) !== undefined) return fresh;
    const view = readDefaultView(prev);
    if (view === undefined) return fresh;
    return { ...fresh, default_view: view, ...(isExplicitView(prev) ? { default_view_explicit: true } : {}) };
}
