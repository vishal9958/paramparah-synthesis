import React from 'react';
import Expandable from './Expandable';
import { formatFactValue, metricLabel, type RankingFacts } from './facts';
import { ACCENT } from './theme';

interface LeaderboardProps {
    facts: RankingFacts;
}

// Top three get a podium accent; the rest a plain number.
const BADGE: Record<number, string> = {
    1: ACCENT.rankFirst,
    2: 'bg-gray-300 text-gray-800 dark:bg-gray-500 dark:text-gray-100',
    3: 'bg-amber-700/80 text-amber-50',
};

/** A ranked list with a bar per row, scaled to the largest value. */
const Leaderboard: React.FC<LeaderboardProps> = ({ facts }) => {
    return (
        <Expandable count={facts.items.length}>
        <ol className="space-y-3" aria-label={`Ranking by ${metricLabel(facts.metric)}`}>
            {facts.items.map((item) => (
                <li key={`${item.rank}-${item.label}`}>
                    <div className="flex items-center gap-3">
                        <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${BADGE[item.rank] ?? 'bg-secondary text-secondary'}`}
                        >
                            {item.rank}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-primary" title={item.label}>{item.label}</span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{formatFactValue(item.value, facts.metric)}</span>
                    </div>
                    <div className="mt-1.5 pl-9">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover" role="presentation">
                            <div
                                className={`h-full rounded-full ${item.rank === 1 ? ACCENT.bar : ACCENT.barMuted}`}
                                style={{ width: `${Math.max(2, Math.min(100, item.pct_of_max ?? 0))}%` }}
                            />
                        </div>
                        {item.extras && item.extras.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-secondary">
                                {item.extras.map((e) => e.value !== null && (
                                    <span key={e.key}>{metricLabel(e)} {formatFactValue(e.value, e)}</span>
                                ))}
                            </div>
                        )}
                    </div>
                </li>
            ))}
        </ol>
        </Expandable>
    );
};

export default Leaderboard;
