// The board: tiles on a grid of equal columns and fixed-height rows. In Customize mode a tile is dragged by its handle
// (pointer or keyboard) to another tile's place; otherwise nothing moves. Tiles that are not yet on screen are not
// asked for fresh numbers until they scroll into view.
import { useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import type { TileStatus } from '../../store/dashboardStore';
import type { Tile, TileSize } from '../../types/dashboard';
import type { PeriodEditRequest, PeriodEditResult } from '../../types/period';
import { useContainerWidth, useOnFirstVisible } from './hooks';
import { effectiveSize, tileView } from './tileModel';
import { GAP_PX, ROW_PX, columnsFor, spanOf } from './tileSizes';
import TileFrame from './TileFrame';

interface DashboardGridProps {
    tiles: Tile[];
    tileStatus: Record<string, TileStatus>;
    editing: boolean;
    now: number;
    onOpen: (tile: Tile) => void;
    onRefresh: (tile: Tile) => void;
    onRemove: (tile: Tile) => void;
    onRename: (tile: Tile, title: string) => void;
    onResize: (tile: Tile, size: TileSize) => void;
    onOpenChat: (tile: Tile) => void;
    onEditPeriod: (tile: Tile, request: PeriodEditRequest) => Promise<PeriodEditResult>;
    onReorder: (activeId: string, overId: string) => void;
    // A tile scrolled into view for the first time: the page may re-run it if its numbers are old.
    onVisible: (tile: Tile) => void;
}

interface SortableTileProps extends Omit<DashboardGridProps, 'tiles' | 'tileStatus' | 'onReorder'> {
    tile: Tile;
    status?: TileStatus;
    columns: number;
}

function SortableTile({ tile, status, columns, editing, now, onOpen, onRefresh, onRemove, onRename, onResize, onOpenChat, onEditPeriod, onVisible }: SortableTileProps) {
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: tile.id, disabled: !editing });
    const view = useMemo(() => tileView(tile), [tile]);
    const size = effectiveSize(tile, view);
    const { cols, rows } = spanOf(size, columns);

    const elementRef = useRef<HTMLDivElement | null>(null);
    const setRefs = useCallback((node: HTMLDivElement | null) => { elementRef.current = node; setNodeRef(node); }, [setNodeRef]);
    useOnFirstVisible(elementRef, () => onVisible(tile));

    const style: CSSProperties = {
        gridColumn: `span ${cols}`,
        gridRow: `span ${rows}`,
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 20 : undefined,
        opacity: isDragging ? 0.9 : undefined,
    };

    return (
        <div ref={setRefs} role="listitem" style={style} className="min-w-0">
            <TileFrame
                tile={tile}
                view={view}
                size={size}
                status={status}
                editing={editing}
                now={now}
                handle={(
                    <button
                        ref={setActivatorNodeRef}
                        type="button"
                        aria-label={`Move ${tile.chart_title}`}
                        className="-ml-1 mt-0.5 flex h-6 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-secondary hover:bg-hover active:cursor-grabbing"
                        {...attributes}
                        {...listeners}
                    >
                        <GripVertical size={14} aria-hidden="true" />
                    </button>
                )}
                onOpen={() => onOpen(tile)}
                onRefresh={() => onRefresh(tile)}
                onRemove={() => onRemove(tile)}
                onRename={(title) => onRename(tile, title)}
                onResize={(next) => onResize(tile, next)}
                onOpenChat={tile.conversation_id ? () => onOpenChat(tile) : undefined}
                onEditPeriod={(request) => onEditPeriod(tile, request)}
            />
        </div>
    );
}

export default function DashboardGrid({ tiles, tileStatus, editing, now, onReorder, ...handlers }: DashboardGridProps) {
    const gridRef = useRef<HTMLDivElement>(null);
    const columns = columnsFor(useContainerWidth(gridRef));

    // A small move is a click, not a drag; the keyboard moves a tile with space and the arrow keys.
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (over && active.id !== over.id) onReorder(String(active.id), String(over.id));
    };

    return (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={tiles.map((tile) => tile.id)} strategy={rectSortingStrategy}>
                <div
                    ref={gridRef}
                    role="list"
                    aria-label="Dashboard tiles"
                    className="grid"
                    style={{
                        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                        gridAutoRows: `${ROW_PX}px`,
                        gridAutoFlow: 'row dense',
                        gap: `${GAP_PX}px`,
                    }}
                >
                    {tiles.map((tile) => (
                        <SortableTile key={tile.id} tile={tile} status={tileStatus[tile.id]} columns={columns} editing={editing} now={now} {...handlers} />
                    ))}
                </div>
            </SortableContext>
        </DndContext>
    );
}
