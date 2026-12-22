// The answer snapshot (`chart_data.version === 2`, written by the backend's visual-spec pipeline):
//
//   { version: 2, title, layout, as_of, default_view?, facts, table: { layout, rows, schema, pagination } }
//
// One shape for the table and the numbers behind the visual, and the only thing a refresh replaces. Answers
// stored before it keep their earlier shapes (`table_data` + chart series, with or without `facts`) and are
// never converted: `answerKind` tells the three apart, and each keeps rendering the way it always did.

export interface SnapshotTable {
    layout: 'standard' | 'vertical';
    rows: Array<Record<string, unknown>>;
    schema: Array<{ header: string; accessor: string; type: string }>;
    pagination?: { current_page: number; page_size: number; total_rows: number; total_pages: number };
}

export interface Snapshot {
    version: 2;
    title?: string;
    layout?: string;
    as_of?: string;
    refreshed_at?: string;
    default_view?: 'chart' | 'table';
    // The question asked for that view, so the user's preferred view does not override it.
    default_view_explicit?: boolean;
    // The raw facts (readFacts validates them); null when this answer has no visual and is its table.
    facts?: unknown;
    table: SnapshotTable;
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A table page (`{version: 2, table}`) or a whole snapshot: anything the v2 endpoints return. */
function hasV2Table(v: unknown): v is { version: 2; table: SnapshotTable } {
    return isRec(v) && v.version === 2 && isRec(v.table) && Array.isArray(v.table.rows);
}

/** A whole snapshot: the table AND the facts key (null when there is no visual). */
export function isSnapshot(v: unknown): v is Snapshot {
    return hasV2Table(v) && 'facts' in v;
}

/** One page of the table only, as /paginate, a search or a sort returns it. */
export function isTablePage(v: unknown): v is { version: 2; table: SnapshotTable } {
    return hasV2Table(v) && !('facts' in v);
}

/**
 * When the numbers of an answer were last re-run by a refresh (the backend stamps `refreshed_at` on every
 * refresh, whichever shape the answer is stored in). Undefined for an answer showing its original data.
 */
export function refreshedAt(chartData: unknown): string | undefined {
    return isRec(chartData) && typeof chartData.refreshed_at === 'string' ? chartData.refreshed_at : undefined;
}

/**
 * The snapshot's table in the shape the table component already reads (`table_data` / `table_schema` /
 * `pagination`), so the table, its search, sort and load-more work the same for every generation.
 */
export function tableInLegacyShape(snapshot: Snapshot): Record<string, unknown> {
    return {
        chart_type: 'table',
        title: snapshot.title,
        chart_data: [],
        table_data: snapshot.table.rows,
        table_schema: snapshot.table.schema,
        pagination: snapshot.table.pagination,
    };
}

/**
 * Folds a page the backend returned into what a message holds. Returns the new `chart_data`, or undefined when
 * `next` is not version 2 (the caller then does what it always did for the earlier shapes).
 *
 *   - a whole snapshot (the plain first page): replaces everything;
 *   - a table page: replaces the table (a search, a sort, a filter) or adds its rows to it (scrolling), and
 *     keeps the facts, which describe the whole result, not the page.
 */
export function mergeSnapshotPage(prev: unknown, next: unknown, append: boolean): unknown | undefined {
    if (!hasV2Table(next)) return undefined;
    if (isSnapshot(next) && !append) return next;
    const rows = isSnapshot(prev) && append ? [...prev.table.rows, ...next.table.rows] : next.table.rows;
    const table = { ...next.table, rows };
    if (isSnapshot(next)) return { ...next, table };
    return isSnapshot(prev) ? { ...prev, table } : { ...next, facts: null, table };
}
