// The period dialog, loaded the first time it is opened. A card or a tile shows the period chip all the time but the picker
// (its choices, its store and the requests behind them) is only needed by the user who changes a period.
import { lazy, Suspense } from 'react';
import type { PeriodDialogProps } from './PeriodDialog';

const PeriodDialog = lazy(() => import('./PeriodDialog'));

export default function LazyPeriodDialog(props: PeriodDialogProps) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <PeriodDialog {...props} />
        </Suspense>
    );
}
