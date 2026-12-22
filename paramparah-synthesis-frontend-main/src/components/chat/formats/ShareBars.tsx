import React from 'react';
import Expandable from './Expandable';
import { formatFactValue, metricLabel, type BreakdownFacts } from './facts';
import { OTHER_COLOR, SERIES_COLORS } from './theme';

interface ShareBarsProps {
    facts: BreakdownFacts;
}

/** Each part's share of the total: one proportion bar on top, then a row per part. */
// A share too small to show at one decimal reads as "<0.1%", not "0.0%".
const formatShare = (pct: number | null): string => {
    if (pct === null) return '';
    return pct > 0 && pct < 0.1 ? '<0.1%' : `${pct.toFixed(1)}%`;
};

const ShareBars: React.FC<ShareBarsProps> = ({ facts }) => {
    // "Others" and rows with no label (the backend names a NULL "Unassigned") are grey, not a series colour.
    const muted = (item: BreakdownFacts['items'][number]) => item.is_other || item.label === 'Unassigned';
    const colorOf = (i: number, isMuted: boolean) => (isMuted ? OTHER_COLOR : SERIES_COLORS[i % SERIES_COLORS.length]);
    const summary = facts.items.map((i) => `${i.label} ${i.share_pct ?? 0}%`).join(', ');

    return (
        <div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-hover" role="img" aria-label={`Share of ${metricLabel(facts.metric)}: ${summary}`}>
                {facts.items.map((item, i) => (
                    <div
                        key={`${item.label}-${i}`}
                        title={`${item.label}: ${item.share_pct ?? 0}%`}
                        style={{ width: `${item.share_pct ?? 0}%`, background: colorOf(i, muted(item)) }}
                    />
                ))}
            </div>
            <div className="mt-4">
            <Expandable count={facts.items.length}>
            <ul className="space-y-2">
                {facts.items.map((item, i) => (
                    <li key={`${item.label}-${i}`} className="flex items-center gap-3 text-sm">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(i, muted(item)) }} aria-hidden="true" />
                        <span className={`min-w-0 flex-1 truncate ${muted(item) ? 'text-secondary' : 'text-primary'}`} title={item.label}>{item.label}</span>
                        <span className="shrink-0 tabular-nums text-secondary">{formatFactValue(item.value, facts.metric)}</span>
                        <span className="w-14 shrink-0 text-right font-semibold tabular-nums text-primary">
                            {formatShare(item.share_pct)}
                        </span>
                    </li>
                ))}
            </ul>
            </Expandable>
            </div>
        </div>
    );
};

export default ShareBars;
