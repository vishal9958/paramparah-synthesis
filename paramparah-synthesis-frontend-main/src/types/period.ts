// What the time-period endpoints and every new answer's `chart_data.time_period` carry (paramparah-backend
// app/services/period/model.py `public_view`, app/schemas/period.py, GET /periods/options). The backend does all the
// calendar arithmetic; nothing here computes a date.

export type PeriodMode = 'rolling' | 'fixed';

// One period of an answer as it is shown.
export interface PeriodView {
    id: string;
    role: 'primary' | 'comparison';
    // The words of the question that named it.
    phrase?: string | null;
    // "This financial year to date", "Last 7 days", "FY-26".
    name: string;
    label: string;
    // "1 Apr - 18 Oct 2026": the dates the numbers on screen are for.
    range_text: string;
    start: string | null;
    end: string | null;
    // rolling: moves to today at every refresh; fixed: keeps these dates.
    mode: PeriodMode;
    // A relative period can roll; a named or custom one cannot.
    can_roll: boolean;
}

export interface TimePeriodView {
    v: number;
    // bound: the query uses the period (it can be changed); unbound: the query writes its own dates.
    status: 'bound' | 'unbound';
    editable: boolean;
    // Why it cannot be edited, when it cannot.
    reason: string | null;
    // The user changed it from what the question asked for.
    edited: boolean;
    periods: PeriodView[];
    text_range: string;
    // The range the written summary above the card was produced for (it is not rewritten when the period changes).
    summary_range: string | null;
}

// What the user picked, as the backend takes it.
export type PeriodChoice =
    | { kind: 'preset'; id: string }
    | { kind: 'range'; start: string; end: string }
    | { kind: 'reset' }
    // only freeze / roll again
    | { kind: 'mode' };

export interface PeriodEditRequest {
    period_id?: string;
    choice: PeriodChoice;
    mode?: PeriodMode;
}

export interface PeriodOption {
    id: string;
    label: string;
    range_text: string;
    rolling: boolean;
}

export interface PeriodOptionGroup {
    id: string;
    label: string;
    items: PeriodOption[];
}

export interface PeriodOptions {
    today: string;
    timezone: string;
    calendar_source: 'semantic_layer' | 'fallback';
    fiscal_year_differs: boolean;
    limits: { max_span_days: number; max_future_days: number };
    groups: PeriodOptionGroup[];
}

export type PeriodErrorCode = 'period_not_editable' | 'invalid_period' | 'cannot_roll' | 'query_failed' | 'network' | 'unknown';

/** A refusal of a period edit, with the backend's code and the sentence to show. */
export class PeriodApiError extends Error {
    readonly code: PeriodErrorCode;
    readonly status?: number;
    constructor(message: string, code: PeriodErrorCode = 'unknown', status?: number) {
        super(message);
        this.name = 'PeriodApiError';
        this.code = code;
        this.status = status;
    }
}

/** How an edit ended: for the card to show an error without throwing through React. */
export type PeriodEditResult = { ok: true } | { ok: false; error: string };

/** A tile's edit also returns the full first page of its answer, for the card of the open dialog. */
export type TilePeriodOutcome =
    | { ok: true; chart: { chart_data: Record<string, unknown> | null } }
    | { ok: false; error: string };
