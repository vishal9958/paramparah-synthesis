// What the dashboard endpoints (paramparah-backend app/schemas/dashboard.py) send, under the names they use.

// The size presets of a tile on the grid: small, wide, medium, large. null on a tile = the default for its kind of answer.
export type TileSize = 's' | 'w' | 'm' | 'l';

export interface DashboardSummary {
    dashboard_id: string;
    dashboard_name: string;
    visuals_present: number;
}

// One pinned answer as the board draws it: a slim copy of its last run (the whole table loads when it is opened).
export interface Tile {
    id: string;
    chart_title: string;
    message_id: string | null;
    // The chat the answer came from; null once that chat was deleted.
    conversation_id: string | null;
    size: TileSize | null;
    position: number;
    // When the numbers were last re-run (ISO, with a zone), and why the last re-run failed (the numbers shown are older then).
    refreshed_at: string | null;
    refresh_error: string | null;
    added_at?: string | null;
    // An answer stored in the older chart shape: chart_data holds only its title and a few rows (`table_data`).
    legacy: boolean;
    // A period that moves with the date whose dates would be different if the tile ran today (a day or month has turned):
    // the board re-runs the tile when it is opened. Absent from a backend that does not track periods.
    period_stale?: boolean;
    chart_data: Record<string, unknown> | null;
}

export interface Board {
    dashboard_id: string;
    dashboard_name: string;
    tiles: Tile[];
    total: number;
    // The most tiles a dashboard takes.
    max_tiles: number;
    // How long a tile's last run is trusted before it is re-run when its dashboard is opened.
    stale_after_seconds: number;
    // How many tile re-runs to ask for at the same time.
    refresh_concurrency: number;
}

export interface PinResult {
    visual_id: string;
    // The answer was already on that dashboard, so nothing was added.
    already_pinned: boolean;
}

// The codes the backend gives a refusal (`detail.code`), plus the two the client adds.
export type DashboardErrorCode =
    | 'dashboard_full' | 'dashboard_not_found' | 'message_not_found' | 'answer_not_ready' | 'no_query' | 'layout_mismatch'
    | 'network' | 'unknown';

export class DashboardApiError extends Error {
    code: DashboardErrorCode;
    status: number | undefined;
    // For dashboard_full: how many tiles a dashboard takes.
    limit: number | undefined;

    constructor(message: string, code: DashboardErrorCode, status?: number, limit?: number) {
        super(message);
        this.name = 'DashboardApiError';
        this.code = code;
        this.status = status;
        this.limit = limit;
    }
}
