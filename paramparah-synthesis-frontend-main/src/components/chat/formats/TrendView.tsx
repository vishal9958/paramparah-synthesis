import React, { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatFactValue, metricLabel, type TrendFacts, type TrendSeries } from './facts';
import { ACCENT_HEX, LOW_MARKER, MARKER_RING } from './theme';
import { labelledIndexes, tickLabel } from './trendLabels';
import { useNarrowScreen } from './useNarrowScreen';

interface TrendViewProps {
    facts: TrendFacts;
}

const AXIS_TEXT = { fontSize: 11, fill: 'var(--text-secondary)' };

interface TrendChartProps {
    series: TrendSeries;
    inProgress: string | null;
}

/**
 * One metric over the periods, with its peak and low marked and its value written on the points. A
 * period that is still running is drawn dashed and hollow, so a partial month is never read as a drop.
 */
const TrendChart: React.FC<TrendChartProps> = ({ series, inProgress }) => {
    const { points, metric, peak, low } = series;
    const narrow = useNarrowScreen();

    const data = useMemo(() => {
        let lastComplete = -1;
        points.forEach((p, i) => { if (!p.in_progress) lastComplete = i; });
        return points.map((p, i) => ({
            label: p.label,
            value: p.in_progress ? null : p.value,
            // the dashed bridge from the last complete point to the running one
            running: p.in_progress || (inProgress && i === lastComplete) ? p.value : null,
            partial: p.in_progress,
        }));
    }, [points, inProgress]);

    // 12 months fit with three-letter ticks; longer labels (dates, FY names) are left whole.
    const manyPoints = points.length > 8;
    const tick = (label: string) => tickLabel(label, manyPoints);

    // Wide enough for the longest y tick ("$600.00M"), so a currency axis does not wrap onto two lines.
    const yAxisWidth = useMemo(() => {
        const longest = Math.max(...points.map((p) => formatFactValue(p.value, metric).length));
        return Math.max(58, (longest + 1) * 7 + 8);
    }, [points, metric]);

    const showLow = !!(low && peak && low.label !== peak.label);
    const peakIndex = peak ? points.findIndex((p) => p.label === peak.label) : -1;
    const lowIndex = showLow && low ? points.findIndex((p) => p.label === low.label) : -1;
    const shown = useMemo(() => labelledIndexes(points.length, peakIndex, lowIndex, narrow), [points.length, peakIndex, lowIndex, narrow]);

    // The value written on a point: "1.70 Cr", with the word Peak / Low on those two. The running period's
    // label comes from the dashed series (the solid one has no value there) and is drawn in italics.
    const pointLabel = (which: 'done' | 'running') => (props: unknown) => {
        const { x, y, index, value } = props as { x?: number; y?: number; index?: number; value?: number | null };
        if (typeof x !== 'number' || typeof y !== 'number' || typeof index !== 'number' || typeof value !== 'number') return null;
        const d = data[index];
        if (!d || !shown.has(index)) return null;
        if (which === 'running' && !d.partial) return null;      // the bridge's first point belongs to the solid line
        const isPeak = index === peakIndex;
        const isLow = index === lowIndex;
        const text = `${isPeak ? 'Peak ' : isLow ? 'Low ' : ''}${formatFactValue(value, metric)}`;
        // The first and last labels lean inward so they are neither clipped at the chart's edge nor crowd the y-axis.
        const anchor = index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle';
        const dx = anchor === 'start' ? -4 : anchor === 'end' ? 4 : 0;
        // Below the point for the low, and for a running period the line falls into: above it the label
        // would sit on the dashed segment.
        const previous = index > 0 ? points[index - 1].value : value;
        const below = isLow || (d.partial && value < previous);
        return (
            <text
                key={`${which}-${index}`} x={x + dx} y={below ? y + 20 : y - 12} textAnchor={anchor}
                fontSize={isPeak || isLow ? 11 : 10} fontWeight={isPeak || isLow ? 700 : 500}
                fontStyle={d.partial ? 'italic' : 'normal'}
                fill={isPeak ? 'var(--text-primary)' : 'var(--text-secondary)'}
            >
                {text}
            </text>
        );
    };

    const summary = [
        peak ? `Peak ${peak.label}, ${formatFactValue(peak.value, metric)}` : null,
        low ? `Low ${low.label}, ${formatFactValue(low.value, metric)}` : null,
        inProgress ? `${inProgress} is still in progress` : null,
    ].filter(Boolean).join('. ');

    return (
        <div>
            <p className="sr-only">{`${metricLabel(metric)} over ${points.length} periods. ${summary}`}</p>
            <div className="h-56 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 28, right: 16, left: 0, bottom: 14 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-color)" />
                        {/* padding keeps the first/last point (and a Low label) clear of the y-axis ticks */}
                        <XAxis dataKey="label" tickFormatter={tick} tick={AXIS_TEXT} axisLine={false} tickLine={false} interval="preserveStartEnd" padding={{ left: 24, right: 12 }} />
                        <YAxis
                            width={yAxisWidth}
                            tick={AXIS_TEXT}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(v: number) => formatFactValue(v, metric)}
                        />
                        <Tooltip
                            contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 8, fontSize: 12 }}
                            labelStyle={{ color: 'var(--text-primary)', fontWeight: 600 }}
                            labelFormatter={(l) => (l === inProgress ? `${l} (in progress)` : String(l))}
                            formatter={(v) => [formatFactValue(Number(v), metric, true), metricLabel(metric)]}
                        />
                        {/* drawn first so the solid line's dot sits on top at the shared point */}
                        {inProgress && (
                            <Line
                                type="monotone" dataKey="running" stroke={ACCENT_HEX} strokeWidth={2} strokeDasharray="5 5"
                                dot={{ r: 4, fill: 'var(--bg-card)', stroke: ACCENT_HEX, strokeWidth: 2 }}
                                activeDot={{ r: 5 }} isAnimationActive={false} connectNulls={false} legendType="none"
                                label={pointLabel('running')}
                            />
                        )}
                        <Line
                            type="monotone" dataKey="value" stroke={ACCENT_HEX} strokeWidth={2.5}
                            dot={{ r: 3, fill: ACCENT_HEX, strokeWidth: 0 }} activeDot={{ r: 5 }}
                            isAnimationActive={false} connectNulls={false} legendType="none"
                            label={pointLabel('done')}
                        />
                        {peak && (
                            <ReferenceDot
                                x={peak.label} y={peak.value} r={6} fill={ACCENT_HEX} stroke={MARKER_RING} strokeWidth={2} ifOverflow="visible"
                            />
                        )}
                        {showLow && low && (
                            <ReferenceDot
                                x={low.label} y={low.value} r={5} fill={LOW_MARKER} stroke={MARKER_RING} strokeWidth={2} ifOverflow="visible"
                            />
                        )}
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

/** A line per metric, stacked, each on its own scale; the period still running is explained once underneath. */
const TrendView: React.FC<TrendViewProps> = ({ facts }) => {
    const many = facts.series.length > 1;
    return (
        <div className={many ? 'space-y-5' : undefined}>
            {facts.series.map((s) => (
                <div key={s.metric.key}>
                    {many && <div className="mb-1 text-xs font-medium uppercase tracking-wide text-secondary">{metricLabel(s.metric)}</div>}
                    <TrendChart series={s} inProgress={facts.in_progress} />
                </div>
            ))}
            {facts.in_progress && (
                <p className="mt-1 text-xs text-secondary">
                    <span aria-hidden="true">{'○'} </span>{facts.in_progress} is still in progress, so it is not compared with the completed periods.
                </p>
            )}
        </div>
    );
};

export default TrendView;
