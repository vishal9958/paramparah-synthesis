// A tile opened: the full answer card with its table (the same card the chat shows, loaded fresh for this tile).
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, X } from 'lucide-react';
import VisualChartCard from '../charts/Visualchartcard';
import type { Tile } from '../../types/dashboard';
import type { PeriodEditRequest, PeriodEditResult } from '../../types/period';

interface TileDialogProps {
    tile: Tile;
    onClose: () => void;
    onOpenChat?: () => void;
    // Changes the period of the tile (the card in the dialog offers it when the answer's period can be changed).
    onEditPeriod?: (request: PeriodEditRequest) => Promise<PeriodEditResult>;
}

export default function TileDialog({ tile, onClose, onOpenChat, onEditPeriod }: TileDialogProps) {
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    return createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
            <div
                role="dialog"
                aria-modal="true"
                aria-label={tile.chart_title}
                className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-default bg-primary shadow-xl"
            >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-default px-4 py-3">
                    <h2 className="min-w-0 truncate text-sm font-semibold text-primary">{tile.chart_title}</h2>
                    <div className="flex shrink-0 items-center gap-1">
                        {onOpenChat && (
                            <button type="button" onClick={onOpenChat} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-secondary hover:bg-hover hover:text-fg-primary">
                                <MessageSquare size={14} aria-hidden="true" /> Open in chat
                            </button>
                        )}
                        <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer rounded-md p-1.5 text-secondary hover:bg-hover hover:text-fg-primary">
                            <X size={16} />
                        </button>
                    </div>
                </div>
                {/* min-h: the dialog keeps its size while the card loads, so it does not jump open */}
                <div className="min-h-[22rem] flex-1 overflow-y-auto p-4">
                    <VisualChartCard chartId={tile.id} chartTitle={tile.chart_title} onEditPeriod={onEditPeriod} />
                </div>
            </div>
        </div>,
        document.body,
    );
}
