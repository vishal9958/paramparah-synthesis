import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface ExpandableProps {
    children: React.ReactNode;
    // How many rows the list holds, for the button ("Show all 23").
    count: number;
    // How tall the list may be before it is cut short, in px. Measured, not counted: a list of two-line rows
    // and a list of one-line rows both show what fits and never lose a row.
    maxHeightPx?: number;
}

/**
 * A list that shows as much as fits (the answer never drops a row) with a "Show all N" button once it is taller
 * than `maxHeightPx`. Short lists render exactly as they are, with no button. Before the first measurement
 * (server render, first paint) the whole list is shown.
 */
const Expandable: React.FC<ExpandableProps> = ({ children, count, maxHeightPx = 440 }) => {
    const ref = useRef<HTMLDivElement>(null);
    const [overflowing, setOverflowing] = useState(false);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        // scrollHeight is the full height even while the box is cut short, so this stays true once it overflows.
        const measure = () => setOverflowing(el.scrollHeight > maxHeightPx + 48);
        measure();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, [maxHeightPx, count]);

    const clipped = overflowing && !open;
    return (
        <div>
            <div ref={ref} className="relative" style={clipped ? { maxHeight: maxHeightPx, overflow: 'hidden' } : undefined}>
                {children}
                {clipped && (
                    <div
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-16"
                        style={{ background: 'linear-gradient(to top, var(--bg-card), transparent)' }}
                        aria-hidden="true"
                    />
                )}
            </div>
            {overflowing && (
                <button
                    type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                    className="mt-2 flex cursor-pointer items-center gap-1 text-xs font-medium text-secondary transition-colors hover:text-primary"
                >
                    {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {open ? 'Show less' : `Show all ${count}`}
                </button>
            )}
        </div>
    );
};

export default Expandable;
