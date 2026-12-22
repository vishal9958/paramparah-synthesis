import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useChatStore } from '../../../store/chatStore';
import { useToast } from '../../ui/ToastProvider';
import { readPeriod } from '../../../utils/period';
import { refreshedLabel } from './refreshLabel';

interface RefreshControlProps {
    messageId: string;
    // The answer's stored chart_data (its `refreshed_at` says when the numbers were last re-run).
    chartData: unknown;
}

const NOTE = 'Re-runs the query and updates the table and numbers. The written summary stays as it was written.';
const ROLLING_NOTE = ' A period that moves with the date is brought up to today.';

/**
 * Refresh for any data answer, whichever shape it was stored in: the table and the numbers are re-run
 * against the data as it is now and saved on the answer, so a later visit and the follow-up questions see them.
 * It sits with the answer's other actions, outside the card, so every kind of answer has it.
 */
const RefreshControl: React.FC<RefreshControlProps> = ({ messageId, chartData }) => {
    const refreshMessage = useChatStore((s) => s.refreshMessage);
    const refreshing = useChatStore((s) => s.refreshingId) === messageId;
    const busyElsewhere = useChatStore((s) => s.refreshingId) !== null && !refreshing;
    const { toast } = useToast();
    const label = refreshedLabel(chartData);
    const period = readPeriod(chartData);
    const note = period?.periods.some((p) => p.mode === 'rolling' && p.can_roll) ? NOTE + ROLLING_NOTE : NOTE;

    const run = async () => {
        const before = period?.text_range;
        const ok = await refreshMessage(messageId);
        if (!ok) {
            toast.error("Couldn't refresh this answer. Please try again.");
            return;
        }
        // A rolling period may have moved to today: say so, the numbers on screen are for other dates than a moment ago.
        const after = readPeriod(useChatStore.getState().messages.find((m) => m.id === messageId)?.chart_data)?.text_range;
        if (before && after && before !== after) toast.info(`Now showing ${after}.`);
    };

    return (
        <div className="flex items-center gap-1.5">
            <button
                type="button" onClick={run} disabled={refreshing || busyElsewhere}
                title={label ? `${label}. ${note}` : note} aria-label="Refresh data"
                className="cursor-pointer rounded-md p-1.5 text-secondary transition-all duration-200 hover:bg-input hover:text-primary active:scale-95 disabled:cursor-wait disabled:opacity-60"
            >
                <RefreshCw size={15} strokeWidth={2} className={refreshing ? 'animate-spin' : ''} />
            </button>
            {label && <span className="text-[10px] font-medium tracking-tight text-secondary select-none" title={note}>{label}</span>}
        </div>
    );
};

export default RefreshControl;
