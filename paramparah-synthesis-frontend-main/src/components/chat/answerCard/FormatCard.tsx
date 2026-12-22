import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, Maximize2, Minimize2, Table as TableIcon, Trash2 } from 'lucide-react';
import ChartTable from '../../charts/ChartTable';
import { normalizeChartData } from '../../charts/chart.utils';
import type { FetchRowsParams } from '../../charts/chart.types';
import type { Facts } from '../formats/facts';
import { isSnapshot, tableInLegacyShape } from '../../../utils/snapshot';
import { periodKey, readPeriod } from '../../../utils/period';
import type { PeriodEditRequest, PeriodEditResult } from '../../../types/period';
import PeriodChip from '../../period/PeriodChip';
import LazyPeriodDialog from '../../period/LazyPeriodDialog';
import PeriodNotice from '../../period/PeriodNotice';
import FormatActions from './FormatActions';
import FormatVisual from '../formats/FormatVisual';
import { hasVisualView, initialCardView, type CardView } from './cardView';

interface FormatCardProps {
    // The numbers behind the visual. Undefined when the answer has none: the card is then its table.
    facts?: Facts;
    // The chart's own title (e.g. "Top 5 Campaigns by Leads"), shown once as the card heading.
    title?: string;
    // The raw chart_data of the message: a version 2 snapshot, or an earlier shape. Its rows are what the table shows.
    chartData: unknown;
    chartType?: string;
    messageId?: string;
    isLoading?: boolean;
    onFetchRows?: (message_id: string, params: FetchRowsParams, append: boolean) => void;
    // Pin / Save / Export are offered (a stored answer, on a page that allows saving).
    canAct: boolean;
    // Which side to open on, for a caller that must not follow the backend's default_view (a dashboard).
    initialView?: CardView;
    // The user's preferred side (Settings): opens the card on it unless the question asked for a view.
    preferredView?: CardView;
    // Offers "Always open on ..." beside the toggle once the user has switched to the other side; saves the choice.
    onSetPreferredView?: (view: CardView) => void;
    // A dashboard card: a Remove button in the header (the visual leaves the dashboard).
    onDeleteRequest?: () => void;
    // Changes the period the answer is for. Without it the period is shown, not editable (a shared page, a view that
    // cannot save). Resolves ok once the card's data was replaced; a refusal carries the sentence to show.
    onEditPeriod?: (request: PeriodEditRequest) => Promise<PeriodEditResult>;
}

const TOGGLE_ON = 'bg-card text-primary shadow-sm';
const TOGGLE_OFF = 'text-secondary hover:text-primary';
const ICON_BUTTON = 'flex cursor-pointer items-center rounded-md border border-default bg-card px-2.5 py-1.5 text-primary shadow-sm transition-colors hover:bg-hover';

/**
 * One card per data answer: the visual, and — behind a Visual | Table toggle — the table of the same rows.
 * No second chart. An answer with no visual (a list, or one the backend could not draw) is its table.
 * The table is mounted the first time it is opened and then kept (hidden), so its search, sort and loaded
 * pages survive switching back and forth.
 *
 * The full screen button opens the whole card (its visual or its table, the period, the actions) over the page: Escape or
 * the same button closes it. The card moves to <body>, so what is inside it is drawn again; the answer and the side it is
 * on are kept, and the card leaves a gap of its own height behind so the page does not jump.
 */
const FormatCard: React.FC<FormatCardProps> = ({
    facts, title, chartData, chartType = 'bar', messageId, isLoading = false, onFetchRows, canAct, initialView, preferredView,
    onSetPreferredView, onDeleteRequest, onEditPeriod,
}) => {
    const visualView = hasVisualView(facts);
    const period = useMemo(() => readPeriod(chartData), [chartData]);
    const [periodOpen, setPeriodOpen] = useState(false);
    const [fullScreen, setFullScreen] = useState(false);
    const sectionRef = useRef<HTMLElement>(null);
    const [gap, setGap] = useState(0);
    const [view, setView] = useState<CardView>(() => initialCardView(facts, chartData, initialView, preferredView));
    const [tableOpened, setTableOpened] = useState(() => initialCardView(facts, chartData, initialView, preferredView) === 'table');

    // The table component reads one shape; a version 2 snapshot's table is handed over in it.
    const normalized = useMemo(
        () => normalizeChartData(isSnapshot(chartData) ? tableInLegacyShape(chartData) : chartData, chartType, title),
        [chartData, chartType, title],
    );

    // While open: the page behind does not scroll, and Escape closes it (but not first a period dialog opened on the card).
    useEffect(() => {
        if (!fullScreen) return undefined;
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !periodOpen) setFullScreen(false); };
        const scroll = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.body.style.overflow = scroll;
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [fullScreen, periodOpen]);

    const toggleFullScreen = () => {
        if (!fullScreen) setGap(sectionRef.current?.offsetHeight ?? 0);
        setFullScreen((on) => !on);
    };

    const show = (next: CardView) => {
        setView(next);
        if (next === 'table') setTableOpened(true);
    };

    const heading = title || 'Answer';

    const card = (
        <section
            ref={sectionRef} aria-label={heading}
            className={fullScreen ? 'fixed inset-0 z-[60] overflow-y-auto bg-card p-4 sm:p-6' : 'rounded-xl border border-default bg-card p-4 sm:p-5'}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-40">
                    <h4 className="text-sm font-semibold text-primary">{heading}</h4>
                    {period && (
                        <div className="mt-1.5 flex">
                            <PeriodChip period={period} onEdit={onEditPeriod && period.editable ? () => setPeriodOpen(true) : undefined} />
                        </div>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {visualView && (
                        <div role="group" aria-label="View" className="flex items-center rounded-md border border-default bg-secondary p-0.5">
                            <button
                                type="button" aria-pressed={view === 'visual'} onClick={() => show('visual')}
                                className={`flex cursor-pointer items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium transition-all ${view === 'visual' ? TOGGLE_ON : TOGGLE_OFF}`}
                            >
                                <BarChart3 className="h-3.5 w-3.5" /> Visual
                            </button>
                            <button
                                type="button" aria-pressed={view === 'table'} onClick={() => show('table')}
                                className={`flex cursor-pointer items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium transition-all ${view === 'table' ? TOGGLE_ON : TOGGLE_OFF}`}
                            >
                                <TableIcon className="h-3.5 w-3.5" /> Table
                            </button>
                        </div>
                    )}
                    {visualView && onSetPreferredView && view !== (preferredView ?? 'visual') && (
                        <button
                            type="button" onClick={() => onSetPreferredView(view)}
                            className="cursor-pointer text-xs font-medium text-secondary underline-offset-2 hover:text-primary hover:underline"
                        >
                            Always open on {view === 'table' ? 'Table' : 'Visual'}
                        </button>
                    )}
                    <button
                        type="button" onClick={toggleFullScreen} aria-pressed={fullScreen}
                        title={fullScreen ? 'Exit full screen' : 'Full screen'} aria-label={fullScreen ? 'Exit full screen' : 'Full screen'}
                        className={ICON_BUTTON}
                    >
                        {fullScreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    </button>
                    {canAct && messageId && <FormatActions messageId={messageId} title={title || ''} normalized={normalized} period={period} />}
                    {onDeleteRequest && (
                        <button
                            type="button" onClick={onDeleteRequest} title="Remove from dashboard" aria-label="Remove from dashboard"
                            className="cursor-pointer rounded-md border border-default bg-card p-1.5 text-secondary shadow-sm transition-colors hover:text-red-500"
                        >
                            <Trash2 className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>

            <PeriodNotice period={period} />

            {/* a list shows its row count above the table; every other format shows its visual or its table */}
            {facts && (view === 'visual' || !visualView) && (
                <FormatVisual facts={facts} onShowTable={visualView ? () => show('table') : undefined} />
            )}

            {(tableOpened || !facts) && (
                <div className={`w-full overflow-x-auto ${view === 'table' || !visualView ? '' : 'hidden'}`}>
                    {/* new dates are a new table: its search, sort and loaded pages belong to the old ones */}
                    <ChartTable
                        key={periodKey(period)}
                        data={{ ...normalized, data: normalized.tableData }}
                        id={messageId ?? 'default'}
                        isLoading={isLoading}
                        onFetchRows={onFetchRows}
                    />
                </div>
            )}

            {onEditPeriod && period?.editable && (
                <LazyPeriodDialog open={periodOpen} period={period} heading={heading} onApply={onEditPeriod} onClose={() => setPeriodOpen(false)} />
            )}
        </section>
    );

    if (!fullScreen) return card;
    return (
        <>
            <div style={{ height: gap }} aria-hidden="true" />
            {createPortal(card, document.body)}
        </>
    );
};

export default FormatCard;
