import React from 'react';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import {
    formatChange, formatFactValue, formatPct, formatSigned, metricLabel, toneOf as measureTone,
    type ComparisonMeasure, type HighlightTone, type MeasuresComparisonFacts,
} from './facts';
import { ACCENT, TONE_CLASSES } from './theme';

interface DeltaCardsProps {
    facts: MeasuresComparisonFacts;
}

function toneOf(m: ComparisonMeasure, isTime: boolean): HighlightTone {
    // Good/bad colours only for a change over time, and only where the measure says which way is good.
    return measureTone(m.direction, m, isTime);
}

const DeltaPill: React.FC<{ m: ComparisonMeasure; tone: HighlightTone }> = ({ m, tone }) => {
    const Icon = m.direction === 'up' ? ArrowUp : m.direction === 'down' ? ArrowDown : Minus;
    // A percentage measure (a rate) leads with points; the relative change is then the second figure.
    const main = m.direction === 'flat' ? 'No change' : formatChange(m.delta, m.delta_pct, m);
    return (
        <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}>
                <Icon className="h-3.5 w-3.5" />
                {main}
            </span>
            {m.direction !== 'flat' && m.delta_pct !== null && (
                <span className="text-xs text-secondary">{m.kind === 'percentage' ? `${formatPct(m.delta_pct)} relative` : formatSigned(m.delta, m)}</span>
            )}
        </div>
    );
};

/**
 * Entities (two or more periods or stores) side by side, one card per measure: a bar and a value for
 * each entity, and for a change over time the step from one entity to the next plus the overall change.
 * When the last period is still running, its figure is shown but not compared: a part of a month is not a month.
 */
const DeltaCards: React.FC<DeltaCardsProps> = ({ facts }) => {
    const n = facts.entities.length;
    const running = facts.is_time ? facts.in_progress ?? null : null;
    return (
        // One measure is one card across the whole width; two or more sit side by side.
        <div className={`grid grid-cols-1 gap-3 ${facts.measures.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {facts.measures.map((m) => {
                const top = Math.max(...m.values.map(Math.abs)) || 1;
                // Periods: the newest is the one that matters. Entities that are not periods: the largest is.
                const strong = facts.is_time || n === 2 ? n - 1 : m.values.indexOf(Math.max(...m.values));
                // Between stores (not periods) the first-to-last change means nothing, except for a plain A vs B.
                const showPill = (facts.is_time || n === 2) && running === null;
                return (
                    <div key={m.key} className="rounded-xl border border-default bg-secondary p-4">
                        <div className="text-xs font-medium uppercase tracking-wide text-secondary">{metricLabel(m)}</div>
                        <div className="mt-3 space-y-2.5">
                            {facts.entities.map((entity, i) => {
                                const step = facts.is_time && n > 2 && !(running !== null && i === n - 1) ? m.steps_pct[i] : null;
                                return (
                                    <div key={entity}>
                                        <div className="flex items-baseline justify-between gap-3">
                                            <span className="truncate text-xs text-secondary" title={entity}>{entity}</span>
                                            <span className="flex shrink-0 items-baseline gap-2">
                                                {step !== null && <span className="text-[11px] tabular-nums text-secondary">{formatPct(step)}</span>}
                                                <span className={`tabular-nums ${i === strong ? 'text-base font-semibold text-primary' : 'text-sm text-primary'}`}>
                                                    {formatFactValue(m.values[i], m)}
                                                </span>
                                            </span>
                                        </div>
                                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-hover" role="presentation">
                                            <div
                                                className={`h-full rounded-full ${i === strong ? ACCENT.bar : ACCENT.barSoft}`}
                                                style={{ width: `${Math.max(2, (Math.abs(m.values[i]) / top) * 100)}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        {showPill && (
                            <div className="mt-3">
                                <DeltaPill m={m} tone={toneOf(m, facts.is_time)} />
                            </div>
                        )}
                        {running !== null && (
                            <p className="mt-3 text-xs text-secondary">{running} is still in progress, so it is not compared with the finished {n > 2 ? 'periods' : facts.entities[0]}.</p>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

export default DeltaCards;
