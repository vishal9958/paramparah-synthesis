import React, { useMemo } from 'react';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
    formatChange, formatFactValue, toneOf,
    type HighlightTone, type OverlayMeasure, type OverlayTrendFacts,
} from './facts';
import { TONE_CLASSES } from './theme';
import { higherText, periodColors, periodUnit } from './overlayHelpers';
import { labelledIndexes, tickLabel } from './trendLabels';
import { useNarrowScreen } from './useNarrowScreen';

interface OverlayTrendViewProps {
    facts: OverlayTrendFacts;
}

const AXIS_TEXT = { fontSize: 11, fill: 'var(--text-secondary)' };

const ChangePill: React.FC<{ measure: OverlayMeasure }> = ({ measure }) => {
    const c = measure.change;
    if (!c) return null;
    const direction = c.delta > 0 ? 'up' : c.delta < 0 ? 'down' : 'flat';
    const tone: HighlightTone = toneOf(direction, measure.metric);
    const Icon = direction === 'up' ? ArrowUp : direction === 'down' ? ArrowDown : Minus;
    return (
        <span className="inline-flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}>
                <Icon className="h-3.5 w-3.5" />
                {direction === 'flat' ? 'No change' : formatChange(c.delta, c.pct, measure.metric)}
            </span>
            <span className="text-xs text-secondary">{c.basis === 'total' ? `total, ${c.label}` : `in ${c.label}`}</span>
        </span>
    );
};

interface MeasureChartProps {
    measure: OverlayMeasure;
    facts: OverlayTrendFacts;
    colors: string[];
    unit: string;
}

/** One measure over the months, a line per period, with the values written on the points. */
const MeasureChart: React.FC<MeasureChartProps> = ({ measure, facts, colors, unit }) => {
    const { labels, periods, in_progress: inProgress } = facts;
    const { metric, series } = measure;
    const narrow = useNarrowScreen();
    const newestIdx = series.length - 1;
    const runningIdx = inProgress ? labels.indexOf(inProgress) : -1;

    const data = useMemo(() => labels.map((label, i) => {
        const row: Record<string, number | string | null> = { label };
        series.forEach((s, k) => { row[`s${k}`] = k === newestIdx && i === runningIdx ? null : s.values[i]; });
        if (runningIdx > 0) {
            // the dashed bridge from the newest period's last complete month to the one still running
            const newest = series[newestIdx].values;
            row.run = i === runningIdx ? newest[i] : i === runningIdx - 1 ? newest[i] : null;
        }
        return row;
    }), [labels, series, newestIdx, runningIdx]);

    const manyPoints = labels.length > 8;
    const shown = useMemo(() => labelledIndexes(labels.length, -1, -1, narrow), [labels.length, narrow]);

    const yAxisWidth = useMemo(() => {
        const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
        const longest = Math.max(...all.map((v) => formatFactValue(v, metric).length));
        return Math.max(58, (longest + 1) * 7 + 8);
    }, [series, metric]);

    // The higher series at a month is written above its point, the lower below: two lines that cross
    // never write over each other. With three or more periods the middle ones go unlabelled (the tooltip has them).
    const pointLabel = (k: number, dashed: boolean) => (props: unknown) => {
        const { x, y, index, value } = props as { x?: number; y?: number; index?: number; value?: number | null };
        if (typeof x !== 'number' || typeof y !== 'number' || typeof index !== 'number' || typeof value !== 'number') return null;
        if (!shown.has(index)) return null;
        if (dashed && index !== runningIdx) return null;               // the bridge's first point belongs to the solid line
        const present = series.map((s) => s.values[index]).filter((v): v is number => v !== null);
        const above = value === Math.max(...present);
        const below = !above && value === Math.min(...present);
        if (!above && !below) return null;
        const anchor = index === 0 ? 'start' : index === labels.length - 1 ? 'end' : 'middle';
        const dx = anchor === 'start' ? -4 : anchor === 'end' ? 4 : 0;
        const newest = k === newestIdx;
        return (
            <text
                key={`${k}-${dashed ? 'run' : 'done'}-${index}`} x={x + dx} y={above ? y - 10 : y + 17} textAnchor={anchor}
                fontSize={10} fontWeight={newest ? 700 : 500} fontStyle={dashed ? 'italic' : 'normal'}
                fill={newest ? 'var(--text-primary)' : 'var(--text-secondary)'}
            >
                {formatFactValue(value, metric)}
            </text>
        );
    };

    const summary = [
        `${metric.label} by ${unit === 'months' ? 'month' : 'period'}, ${periods.join(' against ')}`,
        measure.change ? `${measure.change.basis === 'total' ? 'Total' : 'Latest'} ${measure.change.label}: ${formatChange(measure.change.delta, measure.change.pct, metric)}` : null,
        higherText(measure, periods[newestIdx], unit),
    ].filter(Boolean).join('. ');

    return (
        <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="text-xs font-medium uppercase tracking-wide text-secondary">{metric.label}</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ChangePill measure={measure} />
                    {higherText(measure, periods[newestIdx], unit) && <span className="text-xs text-secondary">{higherText(measure, periods[newestIdx], unit)}</span>}
                </div>
            </div>
            <p className="sr-only">{summary}</p>
            <div className="h-56 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 24, right: 16, left: 0, bottom: 14 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-color)" />
                        <XAxis dataKey="label" tickFormatter={(l: string) => tickLabel(l, manyPoints)} tick={AXIS_TEXT} axisLine={false} tickLine={false} interval="preserveStartEnd" padding={{ left: 24, right: 12 }} />
                        {/* padding: the value written under the lowest point (or over the highest) needs room before the axis ticks */}
                        <YAxis width={yAxisWidth} padding={{ top: 8, bottom: 22 }} tick={AXIS_TEXT} axisLine={false} tickLine={false} tickFormatter={(v: number) => formatFactValue(v, metric)} />
                        <Tooltip
                            contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 8, fontSize: 12 }}
                            labelStyle={{ color: 'var(--text-primary)', fontWeight: 600 }}
                            labelFormatter={(l) => (l === inProgress ? `${l} (in progress)` : String(l))}
                            formatter={(v, name) => [formatFactValue(Number(v), metric, true), String(name)]}
                        />
                        {runningIdx > 0 && (
                            <Line
                                type="monotone" dataKey="run" name={periods[newestIdx]} tooltipType="none" stroke={colors[newestIdx]} strokeWidth={2.5} strokeDasharray="5 5"
                                dot={{ r: 4, fill: 'var(--bg-card)', stroke: colors[newestIdx], strokeWidth: 2 }}
                                activeDot={false} isAnimationActive={false} connectNulls={false} legendType="none"
                                label={pointLabel(newestIdx, true)}
                            />
                        )}
                        {series.map((s, k) => (
                            <Line
                                key={s.period} type="monotone" dataKey={`s${k}`} name={s.period} stroke={colors[k]} strokeWidth={k === newestIdx ? 2.75 : 2}
                                dot={{ r: k === newestIdx ? 3.5 : 3, fill: colors[k], strokeWidth: 0 }} activeDot={{ r: 5 }}
                                isAnimationActive={false} connectNulls={false} legendType="none"
                                label={pointLabel(k, false)}
                            />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

/**
 * A trend AND a comparison: each measure over the months, one line per period (FY-26 against FY-27),
 * with what the newest period did against the oldest — a total for sales or revenue, the latest month
 * for a price or an occupancy rate — and in how many months it was higher. Each measure keeps its own scale.
 */
const OverlayTrendView: React.FC<OverlayTrendViewProps> = ({ facts }) => {
    const colors = periodColors(facts.periods.length);
    const unit = periodUnit(facts.labels, facts.grain);
    return (
        <div>
            <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary" aria-label="Periods">
                {facts.periods.map((p, i) => (
                    <li key={p} className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[i] }} aria-hidden="true" />
                        {p}
                    </li>
                ))}
            </ul>
            <div className="space-y-6">
                {facts.measures.map((m) => (
                    <MeasureChart key={m.metric.key} measure={m} facts={facts} colors={colors} unit={unit} />
                ))}
            </div>
            {facts.in_progress && (
                <p className="mt-4 text-xs text-secondary">
                    <span aria-hidden="true">{'○'} </span>{facts.in_progress} is still in progress, so it is left out of the totals and the comparison.
                </p>
            )}
        </div>
    );
};

export default OverlayTrendView;
