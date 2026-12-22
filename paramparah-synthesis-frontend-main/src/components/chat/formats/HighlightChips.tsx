import React from 'react';
import { ArrowDown, ArrowUp, Clock, Hash, Percent, Trophy, TrendingDown, TrendingUp } from 'lucide-react';
import type { Highlight, HighlightIcon } from './facts';
import { TONE_CLASSES } from './theme';

const ICONS: Record<HighlightIcon, React.ComponentType<{ className?: string }>> = {
    up: ArrowUp,
    down: ArrowDown,
    peak: TrendingUp,
    low: TrendingDown,
    clock: Clock,
    leader: Trophy,
    share: Percent,
    count: Hash,
};

interface HighlightChipsProps {
    highlights: Highlight[];
    className?: string;
}

/** A short row of computed facts under the opening text ("Peak: June", "+6.93% Sales"). */
const HighlightChips: React.FC<HighlightChipsProps> = ({ highlights, className = '' }) => {
    if (highlights.length === 0) return null;
    return (
        <ul className={`flex flex-wrap gap-2 ${className}`} aria-label="Highlights">
            {highlights.map((h) => {
                const Icon = ICONS[h.icon];
                return (
                    <li
                        key={h.id}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${TONE_CLASSES[h.tone]}`}
                    >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{h.text}</span>
                    </li>
                );
            })}
        </ul>
    );
};

export default HighlightChips;
