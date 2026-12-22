import { RANKING_FACTS } from '../formats/fixtures';

// What the backend's visual-spec pipeline sends for an answer (`chart_data.version === 2`), for tests.

const rankingMetric = (RANKING_FACTS as unknown as { metric: Record<string, unknown> }).metric;

export const RANKING_FACTS_V2 = {
    ...(RANKING_FACTS as object), version: 2,
    metric: { ...rankingMetric, polarity: 'higher_better', aggregation: 'sum' },
} as Record<string, unknown>;

export const TABLE_ROWS = [
    { name: 'Diwali Mega Sale', leads: 54000 },
    { name: 'Holi Burst', leads: 51500 },
];

export const SNAPSHOT_TABLE = {
    layout: 'standard',
    rows: TABLE_ROWS,
    schema: [{ header: 'Campaign Name', accessor: 'name', type: 'string' }, { header: 'Leads', accessor: 'leads', type: 'number' }],
    pagination: { current_page: 1, page_size: 50, total_rows: 2, total_pages: 1 },
};

export const snapshot = (over: Record<string, unknown> = {}) => ({
    version: 2, title: 'Top Campaigns by Leads', layout: 'ranking', as_of: '2026-10-14T12:00:00+05:30',
    facts: RANKING_FACTS_V2, table: SNAPSHOT_TABLE, ...over,
});

/** An answer with no visual: its table only. */
export const tableOnlySnapshot = (over: Record<string, unknown> = {}) => snapshot({ layout: 'table_only', facts: null, ...over });
