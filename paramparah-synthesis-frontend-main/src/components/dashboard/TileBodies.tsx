// What a tile draws inside its frame: a compact version of each kind of answer. The numbers come from tileData.ts (the same
// formatters as the answer card), the colours from the answer card's theme file, so both themes and the user's number
// format are followed. The full card, with its table, opens when the tile is clicked.
//
// A small or wide tile is one grid row high (about 70 px of room under its title), so its bodies drop the extra lines (the
// caption of a change, a metric's name, "+N more") and keep the figure, the change and the first row or two.
import { useMemo } from 'react';
import { Cell, Line, LineChart, Pie, PieChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnswerFacts, BreakdownFacts, ComparisonFacts, OverlayTrendFacts, RankingFacts, TrendFacts } from '../chat/formats';
import { formatFactValue } from '../chat/formats';
import { ACCENT, ACCENT_HEX, LOW_MARKER, MARKER_RING, OTHER_COLOR, SERIES_COLORS } from '../chat/formats/theme';
import type { TileSize } from '../../types/dashboard';
import DeltaPill from './DeltaPill';
import { DENSITY, comparisonRows, kpiFigures, miniTable, rankRows, shareRows, trendSummary, type TrendSummary } from './tileData';
import type { TileTable, TileView } from './tileModel';

interface FactsBodyProps<F> {
    facts: F;
    size: TileSize;
}

// One grid row high.
const isCompact = (size: TileSize) => size === 's' || size === 'w';

const More = ({ count, what = 'more' }: { count: number; what?: string }) =>
    count > 0 ? <p className="mt-2 text-xs text-secondary">{`+${count} ${what}`}</p> : null;

const Label = ({ children }: { children: string }) => (
    <div className="truncate text-[11px] font-medium uppercase leading-4 tracking-wide text-secondary" title={children}>{children}</div>
);

export function EmptyBody({ text = 'No data yet' }: { text?: string }) {
    return <div className="flex h-full items-center justify-center text-xs text-secondary">{text}</div>;
}

// ── one-number answers ─────────────────────────────────────────────────────────────────────────────────────────

export function KpiBody({ facts, size }: FactsBodyProps<AnswerFacts>) {
    const { figures, more } = useMemo(() => kpiFigures(facts, DENSITY[size].kpis), [facts, size]);
    const lone = size === 's';
    return (
        <div className={`flex h-full min-h-0 flex-col ${isCompact(size) ? 'justify-center' : 'justify-start'}`}>
            <div className="grid gap-x-4 gap-y-3" style={{ gridTemplateColumns: lone ? '1fr' : 'repeat(auto-fit, minmax(8.5rem, 1fr))' }}>
                {figures.map((f) => (
                    // Each figure is sized to its own cell (container query units), so a long one such as
                    // "₹3026.82 Cr" shrinks to fit instead of running into the next.
                    <div key={f.key} className="min-w-0 @container" title={f.full}>
                        <Label>{f.label}</Label>
                        <div className={`mt-1 truncate font-semibold leading-none tabular-nums text-primary ${lone ? 'text-[clamp(1.25rem,14cqw,1.875rem)]' : 'text-[clamp(0.95rem,15cqw,1.5rem)]'}`}>
                            {f.figure}
                            {f.unit && <span className="ml-1 text-[0.6em] font-medium text-secondary">{f.unit}</span>}
                        </div>
                    </div>
                ))}
            </div>
            {!isCompact(size) && <More count={more} what="more in the full view" />}
        </div>
    );
}

// ── a metric over time ──────────────────────────────────────────────────────────────────────────────────────────

// A tile with room for it (medium and large) marks the highest and the lowest point of its line and writes their values
// ("Peak 74.4 K"), as the answer card does. The rest of the values are on hover, and there is no value axis: the line is a
// shape, not a chart to read off. A one-row tile has no room for the marks, so it stays a plain line.
function Sparkline({ model, tooltip, detailed = false }: { model: TrendSummary; tooltip: boolean; detailed?: boolean }) {
    const { peak, low, points, metric } = model;
    // The value written on the peak (above its point) and on the low (below it); the first and last points lean inward so
    // their text is not cut off at the edge of the chart.
    const markLabel = (props: unknown) => {
        const { x, y, index, value } = props as { x?: number; y?: number; index?: number; value?: number | null };
        if (typeof x !== 'number' || typeof y !== 'number' || typeof index !== 'number' || typeof value !== 'number') return null;
        const isPeak = index === peak?.index;
        if (!isPeak && index !== low?.index) return null;
        const anchor = index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle';
        const dx = anchor === 'start' ? -2 : anchor === 'end' ? 2 : 0;
        return (
            <text
                key={`mark-${index}`} x={x + dx} y={isPeak ? y - 10 : y + 18} textAnchor={anchor} fontSize={10} fontWeight={700}
                fill={isPeak ? 'var(--text-primary)' : 'var(--text-secondary)'}
            >
                {`${isPeak ? 'Peak' : 'Low'} ${formatFactValue(value, metric)}`}
            </text>
        );
    };
    return (
        <div className="h-full w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: detailed ? 22 : 6, right: 6, left: 6, bottom: 2 }}>
                    <XAxis dataKey="label" hide />
                    {/* the room under the line is for the text under its low */}
                    <YAxis hide domain={['auto', 'auto']} padding={detailed ? { top: 4, bottom: 18 } : undefined} />
                    {tooltip && (
                        <Tooltip
                            cursor={{ stroke: 'var(--border-color)' }}
                            content={({ active, payload, label }) => {
                                const value = payload?.find((p) => typeof p.value === 'number')?.value;
                                if (!active || typeof value !== 'number') return null;
                                return (
                                    <div className="rounded-md border border-default bg-card px-2 py-1 text-xs shadow-sm">
                                        <div className="text-secondary">{String(label)}</div>
                                        <div className="font-semibold tabular-nums text-primary">{formatFactValue(value, model.metric)}</div>
                                    </div>
                                );
                            }}
                        />
                    )}
                    <Line
                        type="monotone" dataKey="value" stroke={ACCENT_HEX} strokeWidth={2} dot={false} activeDot={{ r: 3 }} isAnimationActive={false}
                        label={detailed ? markLabel : undefined}
                    />
                    {/* the period still running: dashed, so a part-month is never read as a drop */}
                    <Line type="monotone" dataKey="running" stroke={ACCENT_HEX} strokeWidth={2} strokeDasharray="4 4" dot={false} activeDot={{ r: 3 }} isAnimationActive={false} />
                    {detailed && peak && <ReferenceDot x={points[peak.index].label} y={peak.value} r={5} fill={ACCENT_HEX} stroke={MARKER_RING} strokeWidth={2} ifOverflow="visible" />}
                    {detailed && low && <ReferenceDot x={points[low.index].label} y={low.value} r={4} fill={LOW_MARKER} stroke={MARKER_RING} strokeWidth={2} ifOverflow="visible" />}
                </LineChart>
            </ResponsiveContainer>
        </div>
    );
}

export function SparkBody({ facts, size }: FactsBodyProps<TrendFacts | OverlayTrendFacts>) {
    const model = useMemo(() => trendSummary(facts), [facts]);
    if (!model) return <EmptyBody />;

    // The figure says what it is: the total of the range, or (for an average or a rate) the latest period. Its hover has the range.
    const figure = (
        <div className="truncate text-2xl font-semibold leading-none tabular-nums text-primary" title={model.basisNote}>
            {model.figure}
            {model.unit && <span className="ml-1 text-[0.6em] font-medium text-secondary">{model.unit}</span>}
            <span className="ml-1.5 text-xs font-medium text-secondary">{model.basis}</span>
        </div>
    );
    const summary = <p className="sr-only">{`${model.label}, ${model.basisNote}: ${model.headline}${model.pill ? `, ${model.pill.text}` : ''}. ${model.caption}.`}</p>;

    // One row high: the name, the figure and its change (what the change spans is the pill's hover).
    if (size === 's') {
        return (
            <div className="flex h-full min-w-0 flex-col justify-center gap-1.5">
                {summary}
                <Label>{model.label}</Label>
                {figure}
                {model.pill && <div title={model.caption}><DeltaPill pill={model.pill} /></div>}
            </div>
        );
    }
    if (size === 'w') {
        return (
            <div className="flex h-full min-h-0 items-center gap-4">
                {summary}
                <div className="min-w-0 shrink-0 space-y-1.5">
                    <Label>{model.label}</Label>
                    <div className="flex items-center gap-2">
                        {figure}
                        {model.pill && <span title={model.caption}><DeltaPill pill={model.pill} /></span>}
                    </div>
                </div>
                <div className="h-full min-w-0 flex-1"><Sparkline model={model} tooltip={false} /></div>
            </div>
        );
    }
    const first = model.points[0]?.label;
    const last = model.points[model.points.length - 1]?.label;
    return (
        <div className="flex h-full min-h-0 flex-col gap-2">
            {summary}
            <div className="min-w-0">
                <Label>{model.label}</Label>
                <div className="mt-1">{figure}</div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {model.pill && <DeltaPill pill={model.pill} />}
                    <span className="truncate text-xs text-secondary">{model.caption}</span>
                </div>
            </div>
            <div className="min-h-0 flex-1"><Sparkline model={model} tooltip detailed /></div>
            <div className="flex justify-between text-[11px] text-secondary"><span>{first}</span><span>{last}</span></div>
            {model.more > 0 && <p className="text-xs text-secondary">{`+${model.more} more measures in the full view`}</p>}
        </div>
    );
}

// ── a ranking ───────────────────────────────────────────────────────────────────────────────────────────────────────

export function RankBody({ facts, size }: FactsBodyProps<RankingFacts>) {
    const { rows, label, more } = useMemo(() => rankRows(facts, DENSITY[size].rows), [facts, size]);
    const compact = isCompact(size);
    return (
        <div className="flex h-full min-h-0 flex-col">
            {!compact && <div className="mb-2"><Label>{label}</Label></div>}
            <ol className={`min-h-0 flex-1 overflow-hidden ${compact ? 'space-y-1.5' : 'space-y-2'}`}>
                {rows.map((row, i) => (
                    <li key={`${row.rank}-${row.label}`}>
                        <div className="flex items-baseline gap-2">
                            <span className="w-4 shrink-0 text-xs tabular-nums text-secondary">{row.rank}</span>
                            <span className="min-w-0 flex-1 truncate text-sm text-primary" title={row.label}>{row.label}</span>
                            <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{row.value}</span>
                        </div>
                        <div className="ml-6 mt-0.5 h-1 overflow-hidden rounded-full bg-hover" aria-hidden="true">
                            <div className={`h-1 rounded-full ${i === 0 ? ACCENT.bar : ACCENT.barMuted}`} style={{ width: `${row.pct}%` }} />
                        </div>
                    </li>
                ))}
            </ol>
            {!compact && <More count={more} what="more in the full view" />}
        </div>
    );
}

// ── a breakdown ───────────────────────────────────────────────────────────────────────────────────────────────────────

export function DonutBody({ facts, size }: FactsBodyProps<BreakdownFacts>) {
    const { rows, label, more, topShare } = useMemo(() => shareRows(facts, DENSITY[size].rows), [facts, size]);
    const compact = isCompact(size);
    const colorOf = (i: number, muted: boolean) => (muted ? OTHER_COLOR : SERIES_COLORS[i % SERIES_COLORS.length]);
    // The parts not shown still take their share of the ring, so the proportions stay true.
    const shown = rows.reduce((sum, row) => sum + row.pct, 0);
    const slices = [...rows.map((row, i) => ({ name: row.label, pct: row.pct, color: colorOf(i, row.muted) })), ...(shown < 99.5 ? [{ name: 'Rest', pct: 100 - shown, color: OTHER_COLOR }] : [])];
    return (
        <div className="flex h-full min-h-0 items-center gap-4">
            <div className="relative aspect-square h-full max-h-40 shrink-0" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie data={slices} dataKey="pct" nameKey="name" innerRadius="64%" outerRadius="100%" stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
                            {slices.map((slice) => <Cell key={slice.name} fill={slice.color} />)}
                        </Pie>
                    </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 grid place-items-center text-center">
                    <div>
                        <div className={`font-semibold leading-tight tabular-nums text-primary ${compact ? 'text-xs' : 'text-base'}`}>{topShare}</div>
                        {!compact && <div className="text-[10px] uppercase tracking-wide text-secondary">top share</div>}
                    </div>
                </div>
            </div>
            <div className="min-w-0 flex-1">
                {!compact && <div className="mb-1.5"><Label>{label}</Label></div>}
                <ul className={compact ? 'space-y-1' : 'space-y-1.5'}>
                    {rows.map((row, i) => (
                        <li key={`${row.label}-${i}`} className="flex items-center gap-2 text-sm">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(i, row.muted) }} aria-hidden="true" />
                            <span className={`min-w-0 flex-1 truncate ${row.muted ? 'text-secondary' : 'text-primary'}`} title={row.label}>{row.label}</span>
                            <span className="shrink-0 font-semibold tabular-nums text-primary">{row.share}</span>
                        </li>
                    ))}
                </ul>
                {!compact && <More count={more} />}
            </div>
        </div>
    );
}

// ── a comparison ────────────────────────────────────────────────────────────────────────────────────────────────────────

export function DeltaBody({ facts, size }: FactsBodyProps<ComparisonFacts>) {
    const { rows, more } = useMemo(() => comparisonRows(facts, DENSITY[size].rows), [facts, size]);
    const compact = isCompact(size);
    return (
        <div className="flex h-full min-h-0 flex-col">
            <ul className="min-h-0 flex-1 divide-y divide-edge-3 overflow-hidden">
                {rows.map((row, i) => (
                    <li key={`${row.label}-${i}`} className={`flex items-center gap-3 first:pt-0 ${compact ? 'py-1.5' : 'py-2'}`}>
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm text-primary" title={row.label}>{row.label}</div>
                            {!compact && row.caption && <div className="truncate text-xs text-secondary">{row.caption}</div>}
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{row.value}</span>
                        {row.pill && <DeltaPill pill={row.pill} />}
                    </li>
                ))}
            </ul>
            {!compact && <More count={more} what="more in the full view" />}
        </div>
    );
}

// ── a table ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function MiniTableBody({ table, size }: { table: TileTable; size: TileSize }) {
    const model = useMemo(() => miniTable(table, DENSITY[size].columns, DENSITY[size].rows), [table, size]);
    if (model.rows.length === 0) return <EmptyBody text="No rows" />;
    const compact = isCompact(size);
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">
                <table className="w-full table-fixed text-xs">
                    <thead>
                        <tr className="text-secondary">
                            {model.headers.map((header, c) => (
                                <th key={header} scope="col" className={`truncate font-medium uppercase tracking-wide ${compact ? 'pb-1' : 'pb-1.5'} pr-2 ${model.numeric[c] ? 'text-right' : 'text-left'}`} title={header}>{header}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {model.rows.map((row, r) => (
                            <tr key={r} className="border-t border-default">
                                {row.map((value, c) => (
                                    <td key={c} className={`truncate pr-2 text-primary ${compact ? 'py-1' : 'py-1.5'} ${model.numeric[c] ? 'text-right tabular-nums' : 'text-left'}`} title={value}>{value}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {!compact && <More count={model.more} what="more rows in the full view" />}
        </div>
    );
}

// ── choosing ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export default function TileBody({ view, size }: { view: TileView; size: TileSize }) {
    const { facts, table } = view;
    if (facts?.format === 'answer') return <KpiBody facts={facts} size={size} />;
    if (facts?.format === 'trend') return <SparkBody facts={facts} size={size} />;
    if (facts?.format === 'ranking') return <RankBody facts={facts} size={size} />;
    if (facts?.format === 'breakdown') return <DonutBody facts={facts} size={size} />;
    if (facts?.format === 'comparison') return <DeltaBody facts={facts} size={size} />;
    return table ? <MiniTableBody table={table} size={size} /> : <EmptyBody />;
}
