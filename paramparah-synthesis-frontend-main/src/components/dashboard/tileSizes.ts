// The grid a dashboard is drawn on: a few columns of equal width, rows of a fixed height, and four tile sizes that take
// a whole number of both. A row unit of fixed height is what makes it look like a board: tiles line up whatever is in them.
import type { TileSize } from '../../types/dashboard';

export interface TileSizeSpec {
    cols: number;
    rows: number;
    label: string;
}

export const TILE_SIZES: Record<TileSize, TileSizeSpec> = {
    s: { cols: 1, rows: 1, label: 'Small' },
    w: { cols: 2, rows: 1, label: 'Wide' },
    m: { cols: 2, rows: 2, label: 'Medium' },
    l: { cols: 4, rows: 2, label: 'Large' },
};

export const SIZE_ORDER: readonly TileSize[] = ['s', 'w', 'm', 'l'];

// Height of one grid row and the gap between tiles, in px.
export const ROW_PX = 148;
export const GAP_PX = 16;

// How many columns a board of this width (px) gets: the page decides by the room the board has, not by the window,
// so it is right beside an open or a collapsed sidebar alike.
export const WIDE_BOARD_PX = 1000;
export const MEDIUM_BOARD_PX = 600;

export function columnsFor(widthPx: number | null): number {
    if (widthPx === null) return 4;                         // not measured yet (and a server render): the full grid
    if (widthPx >= WIDE_BOARD_PX) return 4;
    if (widthPx >= MEDIUM_BOARD_PX) return 2;
    return 1;
}

/** Columns a tile of this size takes on a grid of `columns` (never more than the grid has). */
export function spanOf(size: TileSize, columns: number): { cols: number; rows: number } {
    const spec = TILE_SIZES[size];
    return { cols: Math.min(spec.cols, columns), rows: spec.rows };
}

/** The height of a tile of this size in px: its rows plus the gaps between them. */
export function heightOf(size: TileSize): number {
    const { rows } = TILE_SIZES[size];
    return rows * ROW_PX + (rows - 1) * GAP_PX;
}
