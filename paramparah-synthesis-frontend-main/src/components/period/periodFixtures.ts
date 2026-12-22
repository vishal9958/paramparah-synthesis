// A period as the backend sends it (`chart_data.time_period`) and the picker's choices (GET /periods/options), for tests.
// Dates are the ones of a fixed "today", 18 Oct 2026, on an April-March fiscal year.
import type { PeriodOptions, PeriodView, TimePeriodView } from '../../types/period';

export const TODAY = '2026-10-18';

export const rollingPeriod = (over: Partial<PeriodView> = {}): PeriodView => ({
    id: 'p1', role: 'primary', phrase: 'this year till today', name: 'This financial year to date', label: 'FY-27 to date',
    range_text: '1 Apr - 18 Oct 2026', start: '2026-04-01', end: '2026-10-18', mode: 'rolling', can_roll: true, ...over,
});

export const fixedPeriod = (over: Partial<PeriodView> = {}): PeriodView => ({
    id: 'p1', role: 'primary', phrase: 'FY-26', name: 'FY-26', label: 'FY-26',
    range_text: '1 Apr 2025 - 31 Mar 2026', start: '2025-04-01', end: '2026-03-31', mode: 'fixed', can_roll: false, ...over,
});

export const timePeriod = (over: Partial<TimePeriodView> = {}): TimePeriodView => ({
    v: 1, status: 'bound', editable: true, reason: null, edited: false, periods: [rollingPeriod()],
    text_range: '1 Apr - 18 Oct 2026', summary_range: '1 Apr - 18 Oct 2026', ...over,
});

/** The same thing as the JSON the endpoints send, wrapped as a snapshot's top-level field. */
export const inChartData = (view: TimePeriodView | null, over: Record<string, unknown> = {}) => ({ ...(view ? { time_period: view } : {}), ...over });

export const OPTIONS: PeriodOptions = {
    today: TODAY,
    timezone: 'Asia/Kolkata',
    calendar_source: 'semantic_layer',
    fiscal_year_differs: true,
    limits: { max_span_days: 3660, max_future_days: 366 },
    groups: [
        {
            id: 'quick', label: 'Quick picks',
            items: [
                { id: 'today', label: 'Today', range_text: '18 Oct 2026', rolling: true },
                { id: 'last_7_days', label: 'Last 7 days', range_text: '11 Oct - 17 Oct 2026', rolling: true },
                { id: 'fytd', label: 'This financial year to date', range_text: '1 Apr - 18 Oct 2026', rolling: true },
            ],
        },
        {
            id: 'fiscal_years', label: 'Financial years',
            items: [
                { id: 'fy_2026', label: 'FY-26', range_text: '1 Apr 2025 - 31 Mar 2026', rolling: false },
                { id: 'fy_2025', label: 'FY-25', range_text: '1 Apr 2024 - 31 Mar 2025', rolling: false },
            ],
        },
    ],
};
