import React from 'react';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import {
    formatChange, formatFactValue, metricLabel, toneOf,
    type GroupedComparisonFacts, type HighlightTone,
} from './facts';
import Expandable from './Expandable';
import { SERIES_COLORS, TIME_RAMP, TONE_CLASSES } from './theme';

interface GroupedBarsProps {
    facts: GroupedComparisonFacts;
}

/** The same measure for several series (periods, formats, ...) across categories: a bar per series per row. */
const GroupedBars: React.FC<GroupedBarsProps> = ({ facts }) => {
    const n = facts.series.length;
    const colors = facts.is_time && n <= TIME_RAMP.length ? TIME_RAMP.slice(TIME_RAMP.length - n) : SERIES_COLORS.slice(0, n);
    const top = Math.max(1, ...facts.categories.flatMap((c) => c.values.filter((v): v is number => v !== null).map(Math.abs)));

    return (
        <div>
            <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary" aria-label={`Series of ${metricLabel(facts.metric)}`}>
                {facts.series.map((s, i) => (
                    <li key={s} className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colors[i] }} aria-hidden="true" />
                        {s}
                    </li>
                ))}
            </ul>

            <Expandable count={facts.categories.length}>
            <ul className="space-y-4">
                {facts.categories.map((c) => {
                    const direction = c.delta === null || c.delta === 0 ? 'flat' : c.delta > 0 ? 'up' : 'down';
                    const tone: HighlightTone = toneOf(direction, facts.metric, facts.is_time);
                    const Icon = direction === 'up' ? ArrowUp : direction === 'down' ? ArrowDown : Minus;
                    return (
                        <li key={c.label}>
                            <div className="mb-1.5 flex items-center justify-between gap-3">
                                <span className="min-w-0 truncate text-sm font-medium text-primary" title={c.label}>{c.label}</span>
                                {c.delta_pct !== null && (
                                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}>
                                        <Icon className="h-3 w-3" />
                                        {formatChange(c.delta ?? 0, c.delta_pct, facts.metric)}
                                    </span>
                                )}
                            </div>
                            <div className="space-y-1">
                                {c.values.map((v, i) => (
                                    <div key={facts.series[i]} className="flex items-center gap-2">
                                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-hover" role="presentation">
                                            {v !== null && (
                                                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (Math.abs(v) / top) * 100)}%`, background: colors[i] }} />
                                            )}
                                        </div>
                                        <span className="w-20 shrink-0 text-right text-xs tabular-nums text-secondary" title={facts.series[i]}>
                                            {v === null ? '–' : formatFactValue(v, facts.metric)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </li>
                    );
                })}
            </ul>
            </Expandable>
            {facts.more > 0 && <p className="mt-3 text-xs text-secondary">+ {facts.more} more not shown</p>}
        </div>
    );
};

export default GroupedBars;
