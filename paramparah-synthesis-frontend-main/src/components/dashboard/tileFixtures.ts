// Tiles as the board endpoint sends them, for tests: a visual answer from facts, or an answer in the older chart shape.
import type { Facts } from '../chat/formats';
import type { Tile } from '../../types/dashboard';

const SCHEMA = [{ header: 'Campaign', accessor: 'name', type: 'string' }, { header: 'Leads', accessor: 'leads', type: 'number' }];
export const ROWS = [
    { name: 'Diwali Mega Sale', leads: 54000 }, { name: 'Holi Burst', leads: 51500 }, { name: 'Monsoon Push', leads: 43270 },
    { name: 'Eid Special', leads: 28085 }, { name: 'Onam Fest', leads: 26201 }, { name: 'Pongal', leads: 12000 },
];

let counter = 0;

/** A tile of a visual answer drawn from `facts` (null: a table-only answer). */
export function tileOf(facts: Facts | null, over: Partial<Tile> = {}): Tile {
    counter += 1;
    return {
        id: `tile-${counter}`, chart_title: `Tile ${counter}`, message_id: `message-${counter}`, conversation_id: 'conversation-1',
        size: null, position: counter - 1, refreshed_at: null, refresh_error: null, added_at: '2026-10-14T06:30:00', legacy: false,
        chart_data: {
            version: 2, title: `Tile ${counter}`, layout: facts ? facts.format : 'table_only', as_of: '2026-10-14T12:00:00+05:30',
            facts: facts ? { version: 1, ...facts } : null,
            table: { layout: 'standard', rows: ROWS, schema: SCHEMA, pagination: { current_page: 1, page_size: 50, total_rows: 40, total_pages: 1 } },
        },
        ...over,
    };
}

/** A tile of an answer stored in the older chart shape. */
export function legacyTileOf(over: Partial<Tile> = {}): Tile {
    counter += 1;
    return {
        id: `legacy-${counter}`, chart_title: `Old chart ${counter}`, message_id: `message-${counter}`, conversation_id: null,
        size: null, position: counter - 1, refreshed_at: null, refresh_error: null, added_at: '2026-09-01T06:30:00', legacy: true,
        chart_data: { chart_type: 'bar', title: 'Old chart', table_data: ROWS, table_schema: SCHEMA, pagination: { total_rows: 6 } },
        ...over,
    };
}
