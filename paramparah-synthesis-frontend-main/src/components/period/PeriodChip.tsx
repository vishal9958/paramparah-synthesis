// The period an answer is for, as a small chip next to its heading: the name ("This financial year to date"), the dates
// ("1 Apr - 18 Oct 2026"), a mark when it moves with the date, and — when the answer can be changed — a click that opens the
// picker. An answer whose dates were written into its own query shows them too, but cannot be changed.
import { CalendarRange, Lock, Pencil, Repeat } from 'lucide-react';
import type { TimePeriodView } from '../../types/period';
import { periodLine, primaryPeriod } from '../../utils/period';

interface PeriodChipProps {
    period: TimePeriodView;
    // Opens the picker. Without it (a shared page, a view that cannot save) the chip only shows the dates.
    onEdit?: () => void;
    // Just the dates, as a line of text with no box: for a tile's status line, where a chip would take a row of its own and
    // push a small tile's numbers out of view.
    compact?: boolean;
}

const CHIP = 'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md border border-default px-2 py-1 text-xs';

export default function PeriodChip({ period, onEdit, compact = false }: PeriodChipProps) {
    const primary = primaryPeriod(period);
    const several = period.periods.length > 1;
    const canEdit = !!onEdit && period.editable;
    const rolling = period.periods.some((p) => p.mode === 'rolling' && p.can_roll);
    // "This financial year to date: 1 Apr - 18 Oct 2026" for one period, the periods side by side for a comparison.
    const text = several ? periodLine(period) : `${primary.name}: ${primary.range_text}`;
    const label = `Time period. ${periodLine(period)}.${rolling ? ' Moves with the date.' : ''}${period.edited ? ' Changed from the question.' : ''}`;
    const title = canEdit ? 'Change the period' : period.reason ?? undefined;

    // The tile's form: the dates in the colour of the line they sit on, the same marks, no border or background.
    if (compact) {
        const marks = (
            <>
                <CalendarRange className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">{several ? periodLine(period) : primary.range_text}</span>
                {period.status === 'unbound' && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" data-testid="period-locked" />}
                {rolling && <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" data-testid="period-rolling" />}
            </>
        );
        if (canEdit) {
            return (
                <button
                    type="button" onClick={onEdit} title={title} aria-label={`${label} Change period.`}
                    className="inline-flex max-w-full min-w-0 shrink-0 cursor-pointer items-center gap-1 rounded-sm text-secondary underline-offset-2 transition-colors hover:text-primary hover:underline"
                >
                    {marks}
                </button>
            );
        }
        return (
            <span title={title} aria-label={label} role="note" className="inline-flex max-w-full min-w-0 shrink-0 items-center gap-1 text-secondary">
                {marks}
            </span>
        );
    }

    const body = (
        <>
            <CalendarRange className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span className="min-w-0 text-left leading-snug text-primary">
                {/* the dates never break in the middle: on a narrow screen they move to the next line as a whole */}
                {several ? text : (
                    <>
                        <span className="font-medium">{primary.name}</span>
                        <span className="text-secondary">{': '}</span>
                        <span className="whitespace-nowrap text-secondary">{primary.range_text}</span>
                    </>
                )}
            </span>
            {period.status === 'unbound' && <Lock className="h-3 w-3 shrink-0 text-secondary" aria-hidden="true" data-testid="period-locked" />}
            {rolling && <Repeat className="h-3 w-3 shrink-0 text-secondary" aria-hidden="true" data-testid="period-rolling" />}
            {period.edited && <span className="shrink-0 rounded-sm bg-hover px-1 text-[10px] font-medium uppercase tracking-wide text-secondary">edited</span>}
            {canEdit && <Pencil className="h-3 w-3 shrink-0 text-secondary" aria-hidden="true" />}
        </>
    );

    if (canEdit) {
        return (
            <button
                type="button" onClick={onEdit} title={title} aria-label={`${label} Change period.`}
                className={`${CHIP} cursor-pointer bg-secondary transition-colors hover:bg-hover`}
            >
                {body}
            </button>
        );
    }
    return (
        <span title={title} aria-label={label} role="note" className={`${CHIP} ${period.status === 'unbound' ? 'bg-card' : 'bg-secondary'}`}>
            {body}
        </span>
    );
}
