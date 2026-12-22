// One tile on the board: its title, when its numbers were last run, a menu of what can be done with it, and the compact
// body of its answer. A click on the title or the body opens the full card; in Customize mode the body does not open
// anything (the tile is being arranged) and a size picker and a drag handle appear.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, CalendarRange, Loader2, MessageSquare, Maximize2, Pencil, RefreshCw, Timer, Trash2 } from 'lucide-react';
import type { Tile, TileSize } from '../../types/dashboard';
import type { PeriodEditRequest, PeriodEditResult } from '../../types/period';
import { readPeriod } from '../../utils/period';
import PeriodChip from '../period/PeriodChip';
import LazyPeriodDialog from '../period/LazyPeriodDialog';
import type { TileStatus } from '../../store/dashboardStore';
import { freshnessLine } from './freshness';
import Menu, { type MenuEntry } from './Menu';
import TileBody from './TileBodies';
import TileBoundary from './TileBoundary';
import { SIZE_ORDER, TILE_SIZES } from './tileSizes';
import type { TileView } from './tileModel';

interface TileFrameProps {
    tile: Tile;
    view: TileView;
    size: TileSize;
    status?: TileStatus;
    editing: boolean;
    now: number;
    // The drag handle, shown in Customize mode.
    handle?: ReactNode;
    onOpen: () => void;
    onRefresh: () => void;
    onRemove: () => void;
    onRename: (title: string) => void;
    onResize: (size: TileSize) => void;
    onOpenChat?: () => void;
    // Changes the period the tile is for (the tile's menu offers it when the answer's period can be changed).
    onEditPeriod?: (request: PeriodEditRequest) => Promise<PeriodEditResult>;
}

export default function TileFrame({ tile, view, size, status, editing, now, handle, onOpen, onRefresh, onRemove, onRename, onResize, onOpenChat, onEditPeriod }: TileFrameProps) {
    const [renaming, setRenaming] = useState(false);
    const [periodOpen, setPeriodOpen] = useState(false);
    const period = readPeriod(tile.chart_data);
    const canEditPeriod = !!onEditPeriod && !!period?.editable;
    const [draft, setDraft] = useState(tile.chart_title);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { if (renaming) inputRef.current?.select(); }, [renaming]);

    const startRename = () => { setDraft(tile.chart_title); setRenaming(true); };
    const finishRename = (save: boolean) => {
        setRenaming(false);
        const title = draft.trim();
        if (save && title && title !== tile.chart_title) onRename(title);
    };

    const busy = status === 'refreshing' || status === 'queued';
    const failed = !!tile.refresh_error && !busy;

    const entries: MenuEntry[] = [
        { id: 'refresh', label: 'Refresh now', icon: <RefreshCw size={15} />, onSelect: onRefresh, disabled: busy },
        { id: 'open', label: 'Open full view', icon: <Maximize2 size={15} />, onSelect: onOpen },
        ...(canEditPeriod ? [{ id: 'period', label: 'Change period…', icon: <CalendarRange size={15} />, onSelect: () => setPeriodOpen(true), disabled: busy }] : []),
        ...(onOpenChat ? [{ id: 'chat', label: 'Open in chat', icon: <MessageSquare size={15} />, onSelect: onOpenChat }] : []),
        { id: 'rename', label: 'Rename', icon: <Pencil size={15} />, onSelect: startRename },
        'separator',
        { heading: 'Size' },
        ...SIZE_ORDER.map((s) => ({ id: `size-${s}`, label: TILE_SIZES[s].label, checked: s === size, onSelect: () => onResize(s) })),
        'separator',
        { id: 'remove', label: 'Remove from dashboard', icon: <Trash2 size={15} />, danger: true, onSelect: onRemove },
    ];

    return (
        <article
            aria-label={tile.chart_title}
            aria-busy={status === 'refreshing'}
            className={`relative flex h-full min-h-0 flex-col rounded-xl border bg-card p-4 shadow-sm ${editing ? 'border-dashed border-edge-3' : 'border-default'}`}
        >
            <header className="mb-2 flex items-start gap-2">
                {editing && handle}
                <div className="min-w-0 flex-1">
                    {renaming ? (
                        <input
                            ref={inputRef}
                            value={draft}
                            maxLength={255}
                            aria-label="Tile title"
                            onChange={(e) => setDraft(e.target.value)}
                            onBlur={() => finishRename(true)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') finishRename(true);
                                if (e.key === 'Escape') finishRename(false);
                            }}
                            className="w-full rounded-md border border-default bg-input px-2 py-0.5 text-sm font-semibold text-primary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                        />
                    ) : (
                        <button
                            type="button"
                            onClick={onOpen}
                            title={tile.chart_title}
                            className="block max-w-full cursor-pointer truncate text-left text-sm font-semibold text-primary hover:underline"
                        >
                            {tile.chart_title}
                        </button>
                    )}
                    {/* One line under the title: the dates the numbers are for (they roll with the date or stay; a click or the
                        menu changes them), then when they were last run. A row of its own would push a small tile's number
                        out of view. */}
                    <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-secondary">
                        {period && (
                            <>
                                <PeriodChip period={period} compact onEdit={canEditPeriod && !busy ? () => setPeriodOpen(true) : undefined} />
                                <span aria-hidden="true">·</span>
                            </>
                        )}
                        <div className={`flex min-w-0 items-center gap-1 ${failed ? 'text-red-600 dark:text-red-400' : ''}`}>
                            {status === 'refreshing' && <Loader2 size={11} className="shrink-0 animate-spin" aria-hidden="true" />}
                            {status === 'queued' && <Timer size={11} className="shrink-0" aria-hidden="true" />}
                            {failed && <AlertCircle size={11} className="shrink-0" aria-hidden="true" />}
                            <span className="truncate" title={failed ? tile.refresh_error ?? undefined : undefined}>
                                {status === 'refreshing' ? 'Refreshing…' : status === 'queued' ? 'Waiting to refresh' : freshnessLine(tile, now)}
                            </span>
                        </div>
                    </div>
                </div>
                <Menu label={`Options for ${tile.chart_title}`} entries={entries} />
            </header>

            <div className={`min-h-0 flex-1 overflow-hidden ${editing ? '' : 'cursor-pointer'}`} onClick={editing ? undefined : onOpen}>
                <TileBoundary resetKey={tile.chart_data}>
                    <TileBody view={view} size={size} />
                </TileBoundary>
            </div>

            {canEditPeriod && period && (
                <LazyPeriodDialog open={periodOpen} period={period} heading={tile.chart_title} onApply={onEditPeriod} onClose={() => setPeriodOpen(false)} />
            )}

            {/* The size picker floats over the tile's corner while arranging, so it takes no room from the tile's content. */}
            {editing && (
                <div role="group" aria-label="Tile size" className="absolute bottom-2 right-2 inline-flex rounded-md border border-default bg-card p-0.5 shadow-sm">
                    {SIZE_ORDER.map((s) => (
                        <button
                            key={s}
                            type="button"
                            aria-pressed={s === size}
                            title={TILE_SIZES[s].label}
                            onClick={() => onResize(s)}
                            className={`h-6 w-6 cursor-pointer rounded text-[11px] font-semibold uppercase transition-colors ${s === size ? 'bg-hover text-primary' : 'text-secondary hover:text-fg-primary'}`}
                        >
                            {s}
                        </button>
                    ))}
                </div>
            )}
        </article>
    );
}
