import React, { useState } from 'react';
import { Download, Pin } from 'lucide-react';
import type { NormalizedChartData } from '../../charts/chart.types';
import DashSelectionModel from '../../ui/DashSelectionModel';
import { csvColumns, exportAnswerCsv } from '../../../utils/exportCsv';
import type { TimePeriodView } from '../../../types/period';

interface FormatActionsProps {
    messageId: string;
    title: string;
    // What the table holds: the export falls back to these rows if the backend export is unavailable.
    normalized: NormalizedChartData;
    // The period the answer is for: the pin dialog says what the tile will do with it (keep moving, or stay).
    period?: TimePeriodView;
}

const BUTTON = 'flex cursor-pointer items-center gap-1 rounded-md border border-default bg-card px-2.5 py-1.5 text-xs font-medium text-primary shadow-sm transition-colors hover:bg-hover';

/**
 * Pin to a dashboard and Export CSV for a stored answer: the same stores, modals and export
 * endpoint as the generic chart widget's toolbar, for answers that no longer render that widget.
 */
const FormatActions: React.FC<FormatActionsProps> = ({ messageId, title, normalized, period }) => {
    const [pinOpen, setPinOpen] = useState(false);
    const [exporting, setExporting] = useState(false);

    const exportCsv = async () => {
        setExporting(true);
        try {
            await exportAnswerCsv({
                messageId,
                title,
                columns: csvColumns(normalized.schema, normalized.tableData),
                rows: normalized.tableData as Record<string, unknown>[],
            });
        } finally {
            setExporting(false);
        }
    };

    return (
        <>
            <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => setPinOpen(true)} className={BUTTON} title="Pin to a dashboard" aria-label="Pin to a dashboard">
                    <Pin className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={exportCsv} disabled={exporting} className={`${BUTTON} disabled:cursor-wait disabled:opacity-60`} title="Export as CSV" aria-label="Export as CSV">
                    {exporting
                        ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-secondary border-t-transparent" />
                        : <Download className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">Export</span>
                </button>
            </div>
            <DashSelectionModel isOpen={pinOpen} onClose={() => setPinOpen(false)} messageId={messageId} title={title || 'Chart from analysis'} period={period} />
        </>
    );
};

export default FormatActions;
