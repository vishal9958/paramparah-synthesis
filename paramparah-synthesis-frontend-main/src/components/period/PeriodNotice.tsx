// One quiet line under an answer's heading when the numbers are for a different range than the written summary above the
// card was (the period was changed, or a rolling period moved to today). The summary is not rewritten, so it says so.
import { Info } from 'lucide-react';
import type { TimePeriodView } from '../../types/period';
import { summaryStale } from '../../utils/period';

export default function PeriodNotice({ period }: { period: TimePeriodView | undefined }) {
    if (!period || !summaryStale(period)) return null;
    return (
        <p className="mb-3 flex items-start gap-1.5 text-xs text-secondary" role="note">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
                The written summary describes {period.summary_range}. The numbers below are for {period.text_range}.
            </span>
        </p>
    );
}
