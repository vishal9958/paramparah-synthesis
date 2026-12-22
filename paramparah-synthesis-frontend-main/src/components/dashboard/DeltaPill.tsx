import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { TONE_CLASSES } from '../chat/formats/theme';
import type { Pill } from './tileData';

const ICONS = { up: ArrowUp, down: ArrowDown, flat: Minus } as const;

/** A change as a small coloured pill: the arrow and the number are always there, so colour is never the only signal. */
export default function DeltaPill({ pill, className = '' }: { pill: Pill; className?: string }) {
    const Icon = ICONS[pill.direction];
    return (
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${TONE_CLASSES[pill.tone]} ${className}`}>
            <Icon size={12} aria-hidden="true" />
            {pill.text}
        </span>
    );
}
