// Arranging tiles: moving one to another's place, and the payload that saves the arrangement.
import type { Tile, TileSize } from '../../types/dashboard';

/** The tiles with `activeId` moved to where `overId` is (the others shift). The list it was given is untouched. */
export function moveTile<T extends { id: string }>(tiles: readonly T[], activeId: string, overId: string): T[] {
    const from = tiles.findIndex((tile) => tile.id === activeId);
    const to = tiles.findIndex((tile) => tile.id === overId);
    if (from < 0 || to < 0 || from === to) return [...tiles];
    const next = [...tiles];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
}

/** The tiles with positions 0..n-1 in list order (what the backend will hold after the layout is saved). */
export const renumber = (tiles: readonly Tile[]): Tile[] => tiles.map((tile, position) => (tile.position === position ? tile : { ...tile, position }));

/** The body of PUT /dashboards/{id}/layout: every tile in order; a size only where the user chose one. */
export function layoutPayload(tiles: readonly Pick<Tile, 'id' | 'size'>[]): Array<{ visual_id: string; size?: TileSize }> {
    return tiles.map((tile) => (tile.size ? { visual_id: tile.id, size: tile.size } : { visual_id: tile.id }));
}
