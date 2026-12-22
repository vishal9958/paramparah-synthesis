import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatFactValue, metricLabel, type AnswerFacts } from './facts';
import { splitUnit, widthEm } from './tileText';

interface StatTilesProps {
    facts: AnswerFacts;
}

const MIN_FONT_PX = 16;
const MAX_FONT_PX = 30;

// As many columns as the card has room for, so a narrow card gets fewer, wider tiles whatever the viewport is.
// A wide card uses roomier tiles (big figures); a narrow one (a phone) packs two small ones side by side.
// Empty tracks collapse, so one or two tiles are wide rather than small.
const COMPACT_TILE_PX = 144;
const ROOMY_TILE_PX = 176;
const ROOMY_FROM_PX = 480;
const columnsFor = (minTilePx: number) => `repeat(auto-fit, minmax(min(${minTilePx}px, 100%), 1fr))`;

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * One font size for every figure: the largest at which the WIDEST figure still fits on one line in the
 * NARROWEST tile (the tiles of one grid are equal, so in practice any of them). Recomputed when the card is
 * resized. Until it is measured (and in a server render) the figures use a fixed class size.
 */
function useFigureFont(
    gridRef: React.RefObject<HTMLDivElement | null>, widestEm: number, count: number,
): { fontPx: number | null; minTilePx: number } {
    const [fontPx, setFontPx] = useState<number | null>(null);
    const [minTilePx, setMinTilePx] = useState(COMPACT_TILE_PX);
    useIsoLayoutEffect(() => {
        const grid = gridRef.current;
        if (!grid || typeof ResizeObserver === 'undefined') return;
        const fit = () => {
            // tile width first (it changes the columns, and this effect runs again for it) ...
            const wanted = grid.clientWidth >= ROOMY_FROM_PX ? ROOMY_TILE_PX : COMPACT_TILE_PX;
            if (wanted !== minTilePx) setMinTilePx(wanted);
            // ... then the font for the tiles as they are now
            const tiles = Array.from(grid.children) as HTMLElement[];
            const inner = Math.min(...tiles.map((el) => {
                const style = getComputedStyle(el);
                return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            }));
            if (inner > 0) setFontPx(Math.max(MIN_FONT_PX, Math.min(MAX_FONT_PX, Math.floor(inner / widestEm))));
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(grid);
        return () => observer.disconnect();
    }, [gridRef, widestEm, count, minTilePx]);
    return { fontPx, minTilePx };
}

/**
 * The figure on one line: the number big, its unit (Cr, L, K ...) as a small suffix beside it, so the unit
 * can never fall to a line of its own.
 */
const Figure: React.FC<{ text: string; fontPx: number | null }> = ({ text, fontPx }) => {
    const { figure, unit } = splitUnit(text);
    return (
        <div
            className="mt-1.5 whitespace-nowrap text-2xl font-semibold leading-none tabular-nums text-primary"
            style={fontPx ? { fontSize: fontPx } : undefined}
            title={text}
        >
            {figure}
            {unit && <span className="ml-[0.25em] font-medium text-secondary" style={{ fontSize: '0.6em' }}>{unit}</span>}
        </div>
    );
};

/** The answer to a "how much / how many" question: each figure on a tile, big, with its exact value beneath. */
const StatTiles: React.FC<StatTilesProps> = ({ facts }) => {
    const gridRef = useRef<HTMLDivElement>(null);
    const shown = useMemo(() => facts.tiles.map((tile) => ({
        tile,
        short: formatFactValue(tile.value, tile),
        full: formatFactValue(tile.value, tile, true),
        label: metricLabel(tile),
    })), [facts.tiles]);
    const widestEm = useMemo(() => Math.max(...shown.map(({ short }) => {
        const { figure, unit } = splitUnit(short);
        return widthEm(figure, unit);
    })), [shown]);
    const { fontPx, minTilePx } = useFigureFont(gridRef, widestEm, shown.length);

    return (
        <div ref={gridRef} className="grid gap-3" style={{ gridTemplateColumns: columnsFor(minTilePx) }}>
            {shown.map(({ tile, short, full, label }) => (
                <div key={tile.key} className="min-w-0 rounded-xl border border-default bg-secondary px-4 py-3.5">
                    <div className="truncate text-xs font-medium uppercase tracking-wide text-secondary" title={label}>{label}</div>
                    <Figure text={short} fontPx={fontPx} />
                    {/* the exact figure, when the headline is abbreviated */}
                    {full !== short && <div className="mt-2 truncate text-xs tabular-nums text-secondary" title={full}>{full}</div>}
                </div>
            ))}
        </div>
    );
};

export default StatTiles;
