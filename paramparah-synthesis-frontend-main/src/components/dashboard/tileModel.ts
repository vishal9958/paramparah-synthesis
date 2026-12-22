// What a tile shows, worked out from the tile the backend sent: which kind of body draws it, the facts or the table
// behind it, and the size it has when the user has not chosen one.
import { readFacts, type Facts } from '../chat/formats';
import { isSnapshot } from '../../utils/snapshot';
import type { Tile, TileSize } from '../../types/dashboard';

export type TileKind = 'kpi' | 'trend' | 'ranking' | 'breakdown' | 'comparison' | 'table';

export interface TileColumn {
    header: string;
    accessor: string;
    type: string;
}

export interface TileTable {
    schema: TileColumn[];
    rows: Array<Record<string, unknown>>;
    // The rows the whole result has (the tile carries only the first few).
    total: number | null;
}

export interface TileView {
    kind: TileKind;
    facts?: Facts;
    table: TileTable | null;
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function readTable(schema: unknown, rows: unknown, pagination: unknown): TileTable | null {
    if (!Array.isArray(rows)) return null;
    const total = isRec(pagination) && typeof pagination.total_rows === 'number' ? pagination.total_rows : null;
    return {
        schema: Array.isArray(schema) ? (schema as TileColumn[]) : [],
        rows: rows.filter(isRec),
        total,
    };
}

const KIND_OF_FORMAT: Record<Facts['format'], TileKind> = {
    answer: 'kpi', trend: 'trend', ranking: 'ranking', breakdown: 'breakdown', comparison: 'comparison', listing: 'table',
};

/** Which body draws the tile and with what: the facts of a visual answer, otherwise its table. */
export function tileView(tile: Pick<Tile, 'chart_data' | 'legacy'>): TileView {
    const data = tile.chart_data;
    if (!isRec(data)) return { kind: 'table', table: null };

    // An answer in the older chart shape has no facts: its few rows are all there is to show.
    if (tile.legacy || !isSnapshot(data)) {
        return { kind: 'table', table: readTable(data.table_schema, data.table_data, data.pagination) };
    }

    const table = isRec(data.table) ? readTable(data.table.schema, data.table.rows, data.table.pagination) : null;
    const facts = readFacts(data);
    return facts ? { kind: KIND_OF_FORMAT[facts.format], facts, table } : { kind: 'table', table };
}

/** The size a tile has until the user picks one: a lone figure is small, a chart or a ranking medium, a list large. */
export function defaultSize(view: TileView): TileSize {
    switch (view.kind) {
        case 'kpi': {
            const count = view.facts?.format === 'answer' ? view.facts.tiles.length : 1;
            return count <= 1 ? 's' : count <= 3 ? 'w' : 'm';
        }
        case 'table':
            return 'l';
        default:
            return 'm';
    }
}

export const effectiveSize = (tile: Pick<Tile, 'size'>, view: TileView): TileSize => tile.size ?? defaultSize(view);
