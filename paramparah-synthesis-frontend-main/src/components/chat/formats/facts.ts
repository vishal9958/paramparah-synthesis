import { formatKeyLabel, formatNumber } from './formatAdapter';
import type { FactKind } from './genericFormat';

// The exact numbers behind each response format's visual (stat tile, leaderboard, trend,
// delta cards, share bars). Computed by the backend in code (app/services/response_facts.py)
// and shipped inside `chart_data.facts`, so they are persisted with the chart and come back on
// reload, share and poll. Raw numbers only; everything here formats them for display.
//
// A missing, malformed or newer-version payload reads as `undefined`, and the message then
// renders the generic chart/table widget exactly as it always did.
//
// Two payload versions are read. Version 2 (the visual-spec pipeline) states what each measure MEANS
// (`polarity`: is more good, bad or neither; `aggregation`) and carries clean labels, so nothing is guessed
// from a column's name. Version 1 (answers stored earlier) does not, so it keeps the name-based fallback
// in `toneOf` and the label tidying below.

export type { FactKind };

// What a change in a measure means: more is good (sales), bad (cost, refunds) or neither.
export type Polarity = 'higher_better' | 'lower_better' | 'neutral';

export interface FactMetric {
    key: string;
    label: string;
    kind: FactKind;
    polarity?: Polarity;
    aggregation?: 'sum' | 'average' | 'rate';
}

// Metric columns the result has but this visual does not draw (named, so nothing is left out silently).
export interface WithOmitted {
    omitted_metrics?: string[];
}

export interface FactTile extends FactMetric {
    value: number;
}

export interface AnswerFacts extends WithOmitted {
    format: 'answer';
    tiles: FactTile[];
}

export interface RankingItem {
    rank: number;
    label: string;
    value: number;
    pct_of_max: number | null;
    extras?: Array<FactMetric & { value: number | null }>;
}

export interface RankingFacts extends WithOmitted {
    format: 'ranking';
    metric: FactMetric;
    order: 'asc' | 'desc';
    items: RankingItem[];
    shown: number;
    total: number;
    gap_to_next_pct: number | null;
}

export interface TrendPoint {
    label: string;
    value: number;
    in_progress: boolean;
}

// One metric over the periods. Peak, low and change are over the COMPLETE periods only.
export interface TrendSeries {
    metric: FactMetric;
    points: TrendPoint[];
    peak: { label: string; value: number } | null;
    low: { label: string; value: number } | null;
    change: { from: string; to: string; pct: number | null } | null;
}

// One series per metric ("sales AND profit"), all on the same periods; each is drawn on its own scale
// because different metrics have different units. Facts stored before this carried a single metric
// flat on the object — `readFacts` wraps those into one series.
export interface TrendFacts extends WithOmitted {
    format: 'trend';
    layout?: 'single';
    series: TrendSeries[];
    in_progress: string | null;
}

// The same measures over the same months for two or more periods ("monthly ops and finance, FY26 vs
// FY27"): both a trend and a comparison. One chart per measure, a line per period; `change` is what the
// newest period did against the oldest (a total over the compared months for additive measures such as
// units sold or revenue, the latest compared month for rates such as price per unit or occupancy).
export interface OverlaySeries {
    period: string;
    values: Array<number | null>;
}

export interface OverlayChange {
    basis: 'total' | 'latest';
    label: string;
    from: string;
    to: string;
    delta: number;
    pct: number | null;
}

export interface OverlayMeasure {
    metric: FactMetric;
    series: OverlaySeries[];
    change: OverlayChange | null;
    ahead: { months: number; newer: number } | null;
}

export interface OverlayTrendFacts extends WithOmitted {
    format: 'trend';
    layout: 'overlay';
    labels: string[];
    periods: string[];
    // The size of one point on the axis (day, week, month, quarter, year) when the answer says so.
    grain?: string | null;
    in_progress: string | null;
    range: { from: string; to: string; months: number } | null;
    measures: OverlayMeasure[];
}

export type Direction = 'up' | 'down' | 'flat';

// One row per entity (periods, stores, ...), measures as columns: a card per measure with a value
// for every entity and the change from the first to the last.
export interface ComparisonMeasure extends FactMetric {
    values: number[];
    delta: number;
    delta_pct: number | null;
    direction: Direction;
    steps_pct: Array<number | null>;
}

export interface MeasuresComparisonFacts extends WithOmitted {
    format: 'comparison';
    layout: 'measures';
    entities: string[];
    measures: ComparisonMeasure[];
    is_time: boolean;
    // Over time, the last entity when its period is still running: its figures are not like for like with the others.
    // Absent from answers stored before it existed.
    in_progress?: string | null;
}

// Categories x series ("revenue by region, FY-26 vs FY-27"), from a long or a wide result.
export interface GroupedCategory {
    label: string;
    values: Array<number | null>;
    delta: number | null;
    delta_pct: number | null;
}

export interface GroupedComparisonFacts extends WithOmitted {
    format: 'comparison';
    layout: 'grouped';
    metric: FactMetric;
    series: string[];
    categories: GroupedCategory[];
    is_time: boolean;
    more: number;
}

export type ComparisonFacts = MeasuresComparisonFacts | GroupedComparisonFacts;

export interface ShareItem {
    label: string;
    value: number;
    share_pct: number | null;
    is_other?: boolean;
}

export interface BreakdownFacts extends WithOmitted {
    format: 'breakdown';
    metric: FactMetric;
    items: ShareItem[];
    total: number;
    top_share_pct: number | null;
    top3_share_pct: number | null;
}

export interface ListingFacts {
    format: 'listing';
    count: number;
}

export type Facts = AnswerFacts | RankingFacts | TrendFacts | OverlayTrendFacts | ComparisonFacts | BreakdownFacts | ListingFacts;

export const FACTS_VERSION = 1;
// Every payload version `readFacts` understands (see the header).
export const FACTS_VERSIONS: readonly number[] = [1, 2];

// ---------------------------------------------------------------------------
// reading (validation)
// ---------------------------------------------------------------------------

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const numOrNull = (v: unknown): v is number | null => v === null || isNum(v);
const KINDS: readonly string[] = ['number', 'currency', 'percentage', 'ratio'];

// A plain boolean (not a type guard): callers go on to read other fields of the same record.
const isMetric = (v: unknown): boolean => isRec(v) && isStr(v.key) && isStr(v.label) && KINDS.includes(v.kind as string);
const isLabelled = (v: unknown): v is { label: string; value: number } => isRec(v) && isStr(v.label) && isNum(v.value);

function validOverlay(f: Record<string, unknown>): boolean {
    const { labels, periods } = f;
    if (!Array.isArray(labels) || labels.length < 2 || !labels.every(isStr)) return false;
    if (!Array.isArray(periods) || periods.length < 2 || !periods.every(isStr)) return false;
    if (!(f.in_progress === null || isStr(f.in_progress))) return false;
    if (!(f.range === null || (isRec(f.range) && isStr(f.range.from) && isStr(f.range.to) && isNum(f.range.months)))) return false;
    return Array.isArray(f.measures) && f.measures.length > 0 && f.measures.every((m) => isRec(m) && isMetric(m.metric)
        && Array.isArray(m.series) && m.series.length === periods.length
        && m.series.every((s) => isRec(s) && isStr(s.period) && Array.isArray(s.values) && s.values.length === labels.length && s.values.every(numOrNull))
        && (m.change === null || (isRec(m.change) && (m.change.basis === 'total' || m.change.basis === 'latest')
            && isStr(m.change.label) && isStr(m.change.from) && isStr(m.change.to) && isNum(m.change.delta) && numOrNull(m.change.pct)))
        && (m.ahead === null || (isRec(m.ahead) && isNum(m.ahead.months) && isNum(m.ahead.newer))));
}

function valid(f: Record<string, unknown>): boolean {
    if (f.omitted_metrics !== undefined && !(Array.isArray(f.omitted_metrics) && f.omitted_metrics.every(isStr))) return false;
    switch (f.format) {
        case 'answer':
            return Array.isArray(f.tiles) && f.tiles.length > 0 && f.tiles.every((t) => isMetric(t) && isNum((t as Record<string, unknown>).value));
        case 'ranking':
            return isMetric(f.metric) && (f.order === 'asc' || f.order === 'desc') && isNum(f.shown) && isNum(f.total) && numOrNull(f.gap_to_next_pct)
                && Array.isArray(f.items) && f.items.length >= 2
                && f.items.every((i) => isRec(i) && isNum(i.rank) && isStr(i.label) && isNum(i.value) && numOrNull(i.pct_of_max));
        case 'trend': {
            if (f.layout === 'overlay') return validOverlay(f);
            if (!(f.in_progress === null || isStr(f.in_progress)) || !Array.isArray(f.series) || f.series.length === 0) return false;
            const n = isRec(f.series[0]) && Array.isArray(f.series[0].points) ? f.series[0].points.length : 0;
            return n >= 3 && f.series.every((s) => isRec(s) && isMetric(s.metric)
                && Array.isArray(s.points) && s.points.length === n
                && s.points.every((p) => isRec(p) && isStr(p.label) && isNum(p.value) && typeof p.in_progress === 'boolean')
                && (s.peak === null || isLabelled(s.peak)) && (s.low === null || isLabelled(s.low))
                && (s.change === null || (isRec(s.change) && isStr(s.change.from) && isStr(s.change.to) && numOrNull(s.change.pct))));
        }
        case 'comparison':
            if (typeof f.is_time !== 'boolean') return false;
            if (f.layout === 'measures') {
                const n = Array.isArray(f.entities) ? f.entities.length : 0;
                if (!(f.in_progress === undefined || f.in_progress === null || isStr(f.in_progress))) return false;
                return n >= 2 && (f.entities as unknown[]).every(isStr)
                    && Array.isArray(f.measures) && f.measures.length > 0
                    && f.measures.every((m) => isMetric(m) && Array.isArray(m.values) && m.values.length === n && m.values.every(isNum)
                        && isNum(m.delta) && numOrNull(m.delta_pct) && Array.isArray(m.steps_pct) && m.steps_pct.length === n && m.steps_pct.every(numOrNull)
                        && (m.direction === 'up' || m.direction === 'down' || m.direction === 'flat'));
            }
            if (f.layout === 'grouped') {
                const n = Array.isArray(f.series) ? f.series.length : 0;
                return isMetric(f.metric) && n >= 2 && (f.series as unknown[]).every(isStr) && isNum(f.more)
                    && Array.isArray(f.categories) && f.categories.length >= 2
                    && f.categories.every((c) => isRec(c) && isStr(c.label) && Array.isArray(c.values) && c.values.length === n
                        && c.values.every(numOrNull) && numOrNull(c.delta) && numOrNull(c.delta_pct));
            }
            return false;
        case 'breakdown':
            return isMetric(f.metric) && isNum(f.total) && numOrNull(f.top_share_pct) && numOrNull(f.top3_share_pct)
                && Array.isArray(f.items) && f.items.length >= 2
                && f.items.every((i) => isRec(i) && isStr(i.label) && isNum(i.value) && numOrNull(i.share_pct));
        case 'listing':
            return isNum(f.count) && f.count > 0;
        default:
            return false;
    }
}

/**
 * Each word once, case-insensitively: "2026 April April" -> "2026 April". A result that carried both a
 * month name and a month number was labelled with both; messages stored before the backend fixed that
 * keep the doubled label in their facts. Only for period labels — a place name may repeat a word.
 */
export function tidyLabel(label: string): string {
    const out: string[] = [];
    for (const word of label.split(/\s+/).filter(Boolean)) {
        if (!out.some((w) => w.toLowerCase() === word.toLowerCase())) out.push(word);
    }
    return out.join(' ');
}

// A leading year / FY that every period label repeats ("2026 April", "2026 May" ...) is noise on a
// one-year axis and in the chips; the chart's title already says which year it is.
const YEAR_WORD = /^(\d{4}|FY-?\d{2,4})$/i;

// Tidies a label like the others on the same axis: each word once, and a year / FY that every label repeats dropped.
function labelFixer(rawLabels: string[]): (label: string) => string {
    const labels = rawLabels.map(tidyLabel);
    const lead = labels[0].split(' ')[0];
    const sharedLead = YEAR_WORD.test(lead) && labels.every((l) => l.includes(' ') && l.split(' ')[0] === lead);
    return (label: string): string => {
        const tidy = tidyLabel(label);
        return sharedLead && tidy.includes(' ') && tidy.split(' ')[0] === lead ? tidy.slice(lead.length + 1) : tidy;
    };
}

function tidyOverlay(t: OverlayTrendFacts): OverlayTrendFacts {
    const fix = labelFixer(t.labels);
    // "April–August" is two labels joined by an en dash.
    const fixSpan = (s: string): string => s.split('–').map((part) => fix(part.trim())).join('–');
    return {
        ...t,
        labels: t.labels.map(fix),
        in_progress: t.in_progress === null ? null : fix(t.in_progress),
        range: t.range && { ...t.range, from: fix(t.range.from), to: fix(t.range.to) },
        measures: t.measures.map((m) => ({ ...m, change: m.change && { ...m.change, label: fixSpan(m.change.label) } })),
    };
}

function tidyTrend(t: TrendFacts): TrendFacts {
    const fix = labelFixer(t.series[0].points.map((p) => p.label));
    return {
        ...t,
        in_progress: t.in_progress === null ? null : fix(t.in_progress),
        series: t.series.map((s) => ({
            ...s,
            points: s.points.map((p) => ({ ...p, label: fix(p.label) })),
            peak: s.peak && { ...s.peak, label: fix(s.peak.label) },
            low: s.low && { ...s.low, label: fix(s.low.label) },
            change: s.change && { ...s.change, from: fix(s.change.from), to: fix(s.change.to) },
        })),
    };
}

// A trend stored before it carried several metrics has its one metric flat on the object.
function wrapLegacyTrend(f: Record<string, unknown>): Record<string, unknown> {
    if (f.format !== 'trend' || f.series !== undefined || f.metric === undefined) return f;
    const { metric, points, peak, low, change, ...rest } = f;
    return { ...rest, series: [{ metric, points, peak, low, change }] };
}

/** The validated facts carried by a message's chart_data, or undefined. */
export function readFacts(chartData: unknown): Facts | undefined {
    if (!isRec(chartData)) return undefined;
    const f = chartData.facts;
    if (!isRec(f) || !FACTS_VERSIONS.includes(f.version as number)) return undefined;
    const facts = wrapLegacyTrend(f);
    if (!valid(facts)) return undefined;
    // Version 2 labels arrive clean; only answers stored under version 1 need their labels tidied.
    if (facts.format === 'trend' && f.version === 1) {
        return facts.layout === 'overlay' ? tidyOverlay(facts as unknown as OverlayTrendFacts) : tidyTrend(facts as unknown as TrendFacts);
    }
    return facts as unknown as Facts;
}

/** Formats with their own visual in place of the generic widget. `listing` keeps the table. */
export function hasOwnVisual(facts: Facts): boolean {
    return facts.format !== 'listing';
}

// ---------------------------------------------------------------------------
// formatting
// ---------------------------------------------------------------------------

/** A value formatted by the host's formatter (see formatAdapter.ts), or at full precision. */
export function formatFactValue(value: number, metric: Pick<FactMetric, 'key' | 'kind'>, full = false): string {
    return formatNumber(value, metric.key, metric.kind, !full);
}

export function metricLabel(metric: Pick<FactMetric, 'key'> & { label?: string; polarity?: Polarity }): string {
    // A version 2 metric carries the label the answer chose; a version 1 one is named from its column.
    return metric.polarity !== undefined && metric.label ? metric.label : formatKeyLabel(metric.key);
}

/** +6.93% / −3.40% / 0.00% */
export function formatPct(pct: number): string {
    const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
    return `${sign}${Math.abs(pct).toFixed(2)}%`;
}

export function formatSigned(delta: number, metric: Pick<FactMetric, 'key' | 'kind'>): string {
    const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
    // A percentage measure (a rate, a share) changes in percentage POINTS: "+0.5 pts", not "+0.5%" beside a relative "+2.01%".
    if (metric.kind === 'percentage') return `${sign}${Number(Math.abs(delta).toFixed(2))} pts`;
    return `${sign}${formatFactValue(Math.abs(delta), metric)}`;
}

/**
 * The headline change of a measure: points for a percentage measure, otherwise percent
 * (or the amount itself when there is no base to take a percent of).
 */
export function formatChange(delta: number, pct: number | null, metric: Pick<FactMetric, 'key' | 'kind'>): string {
    return metric.kind === 'percentage' || pct === null ? formatSigned(delta, metric) : formatPct(pct);
}

// Up is not always good: for a cost, an up arrow in green would mislead.
// Version 2 facts say so themselves (`polarity`). Answers stored under version 1 do not, so for those
// only, a measure whose NAME looks like a cost gets a neutral tone instead of a good/bad one.
const COST_LIKE = /cost|expense|opex|rent|loss|cancel|refund|discount|wastage|complaint|churn/i;

export const polarityOf = (metric: Pick<FactMetric, 'key' | 'polarity'>): Polarity =>
    metric.polarity ?? (COST_LIKE.test(metric.key) ? 'neutral' : 'higher_better');

/** The tone of a change in a measure: 'up' is good news, 'down' is bad news (whatever the arrow says). */
export function toneOf(direction: Direction, metric: Pick<FactMetric, 'key' | 'polarity'>, applicable = true): HighlightTone {
    if (!applicable || direction === 'flat') return 'neutral';
    const polarity = polarityOf(metric);
    if (polarity === 'neutral') return 'neutral';
    return (direction === 'up') === (polarity === 'higher_better') ? 'up' : 'down';
}

/** Kept for callers of the earlier API: a measure whose change carries no good/bad tone. */
export const isCostLike = (metric: Pick<FactMetric, 'key' | 'polarity'>): boolean => polarityOf(metric) === 'neutral';

// ---------------------------------------------------------------------------
// highlights (the chip row)
// ---------------------------------------------------------------------------

export type HighlightTone = 'up' | 'down' | 'neutral' | 'info';
export type HighlightIcon = 'up' | 'down' | 'peak' | 'low' | 'clock' | 'leader' | 'share' | 'count';

export interface Highlight {
    id: string;
    tone: HighlightTone;
    icon: HighlightIcon;
    text: string;
}

// Above this many metrics a trend's chips summarise instead of listing each metric (a comparison does the same).
const MANY_SERIES = 3;

export function highlightsFromFacts(facts: Facts): Highlight[] {
    const out: Highlight[] = [];

    switch (facts.format) {
        case 'ranking': {
            const first = facts.items[0];
            out.push({ id: 'leader', tone: 'info', icon: 'leader', text: `${facts.order === 'desc' ? 'Leader' : 'Lowest'}: ${first.label}` });
            if (facts.gap_to_next_pct !== null && facts.gap_to_next_pct > 0) {
                out.push({ id: 'gap', tone: 'neutral', icon: 'up', text: `${facts.gap_to_next_pct.toFixed(2)}% ahead of #2` });
            }
            if (facts.total > facts.shown) {
                out.push({ id: 'shown', tone: 'neutral', icon: 'count', text: `Top ${facts.shown} of ${facts.total}` });
            }
            break;
        }
        case 'trend': {
            if (facts.layout === 'overlay') {
                const oldest = facts.periods[0];
                const newest = facts.periods[facts.periods.length - 1];
                const span = facts.range ? ` · ${facts.range.from}${facts.range.from !== facts.range.to ? ` → ${facts.range.to}` : ''}` : '';
                out.push({ id: 'periods', tone: 'neutral', icon: 'count', text: `${oldest} vs ${newest}${span}` });
                const changed = facts.measures.filter((m): m is OverlayMeasure & { change: OverlayChange } => m.change !== null);
                if (changed.length === 1) {
                    const m = changed[0];
                    out.push({
                        id: 'overlay-change', tone: toneOf(m.change.delta > 0 ? 'up' : m.change.delta < 0 ? 'down' : 'flat', m.metric),
                        icon: m.change.delta < 0 ? 'down' : 'up',
                        text: `${m.metric.label} ${formatChange(m.change.delta, m.change.pct, m.metric)} ${newest} vs ${oldest}`,
                    });
                } else if (changed.length > 1) {
                    const ranked = changed.filter((m) => m.change.pct !== null);
                    if (ranked.length > 1) {
                        const best = ranked.reduce((a, b) => ((b.change.pct as number) > (a.change.pct as number) ? b : a));
                        const worst = ranked.reduce((a, b) => ((b.change.pct as number) < (a.change.pct as number) ? b : a));
                        if ((best.change.pct as number) > 0) out.push({ id: 'gain', tone: toneOf('up', best.metric), icon: 'up', text: `Biggest gain: ${best.metric.label} ${formatChange(best.change.delta, best.change.pct, best.metric)}` });
                        if ((worst.change.pct as number) < 0) out.push({ id: 'drop', tone: toneOf('down', worst.metric), icon: 'down', text: `Biggest drop: ${worst.metric.label} ${formatChange(worst.change.delta, worst.change.pct, worst.metric)}` });
                    }
                    const up = changed.filter((m) => m.change.delta > 0).length;
                    out.push({ id: 'up-count', tone: 'neutral', icon: 'up', text: up === changed.length ? `${newest} up on all ${up} measures` : `${newest} up on ${up} of ${changed.length} measures` });
                }
                if (facts.in_progress) out.push({ id: 'in-progress', tone: 'neutral', icon: 'clock', text: `${facts.in_progress} in progress` });
                break;
            }
            const many = facts.series.length > 1;
            // A percentage metric changes in points: take them from the two periods' values.
            const changeAmount = (s: TrendSeries, from: string, to: string, pct: number): string => {
                const a = s.points.find((p) => p.label === from);
                const b = s.points.find((p) => p.label === to);
                return s.metric.kind === 'percentage' && a && b ? formatSigned(b.value - a.value, s.metric) : formatPct(pct);
            };
            // More than three metrics: two chips each would bury the answer, and every chart already marks its own peak and
            // low. Say what stands out instead (the biggest gain and drop, and how many rose), as a comparison does.
            if (facts.series.length > MANY_SERIES) {
                type Moving = TrendSeries & { change: { from: string; to: string; pct: number } };
                const moving = facts.series.filter((s): s is Moving => s.change !== null && s.change.pct !== null);
                if (moving.length > 0) {
                    const best = moving.reduce((a, b) => (b.change.pct > a.change.pct ? b : a));
                    const worst = moving.reduce((a, b) => (b.change.pct < a.change.pct ? b : a));
                    const chip = (id: string, title: string, s: Moving, direction: Direction): Highlight => ({
                        id, tone: toneOf(direction, s.metric), icon: direction === 'down' ? 'down' : 'up',
                        text: `${title}: ${metricLabel(s.metric)} ${changeAmount(s, s.change.from, s.change.to, s.change.pct)} ${s.change.from} → ${s.change.to}`,
                    });
                    if (best.change.pct > 0) out.push(chip('gain', 'Biggest gain', best, 'up'));
                    if (worst.change.pct < 0) out.push(chip('drop', 'Biggest drop', worst, 'down'));
                    const up = moving.filter((s) => s.change.pct > 0).length;
                    out.push({ id: 'up-count', tone: 'neutral', icon: 'up', text: up === moving.length ? `All ${up} up` : `${up} of ${moving.length} up` });
                }
                if (facts.in_progress) out.push({ id: 'in-progress', tone: 'neutral', icon: 'clock', text: `${facts.in_progress} in progress` });
                break;
            }
            for (const s of facts.series) {
                const prefix = many ? `${metricLabel(s.metric)} \u00b7 ` : '';
                if (s.peak) out.push({ id: `peak-${s.metric.key}`, tone: 'info', icon: 'peak', text: `${prefix}Peak: ${s.peak.label} (${formatFactValue(s.peak.value, s.metric)})` });
                // With several metrics the low is already marked on each line; keep the chips to peak and change.
                if (!many && s.low) out.push({ id: `low-${s.metric.key}`, tone: 'neutral', icon: 'low', text: `Low: ${s.low.label} (${formatFactValue(s.low.value, s.metric)})` });
                if (s.change && s.change.pct !== null) {
                    const { from, to, pct } = s.change;
                    const direction: Direction = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
                    out.push({
                        id: `change-${s.metric.key}`, tone: toneOf(direction, s.metric),
                        icon: direction === 'down' ? 'down' : 'up',
                        text: `${prefix}${changeAmount(s, from, to, pct)} ${from} \u2192 ${to}`,
                    });
                }
            }
            if (facts.in_progress) out.push({ id: 'in-progress', tone: 'neutral', icon: 'clock', text: `${facts.in_progress} in progress` });
            break;
        }
        case 'comparison': {
            if (facts.layout === 'grouped') {
                const withDelta = facts.categories.filter((c): c is GroupedCategory & { delta_pct: number } => c.delta_pct !== null);
                const first = facts.series[0];
                const last = facts.series[facts.series.length - 1];
                const metric = facts.metric;
                if (facts.is_time && withDelta.length > 0) {
                    const best = withDelta.reduce((a, b) => (b.delta_pct > a.delta_pct ? b : a));
                    const worst = withDelta.reduce((a, b) => (b.delta_pct < a.delta_pct ? b : a));
                    if (best.delta_pct > 0) out.push({ id: 'gain', tone: toneOf('up', metric), icon: 'up', text: `Biggest gain: ${best.label} ${formatChange(best.delta ?? 0, best.delta_pct, metric)}` });
                    if (worst.delta_pct < 0) out.push({ id: 'drop', tone: toneOf('down', metric), icon: 'down', text: `Biggest drop: ${worst.label} ${formatChange(worst.delta ?? 0, worst.delta_pct, metric)}` });
                    out.push({ id: 'range', tone: 'neutral', icon: 'count', text: `${first} → ${last}` });
                } else {
                    out.push({ id: 'top', tone: 'info', icon: 'leader', text: `Highest: ${facts.categories[0].label}` });
                    out.push({ id: 'range', tone: 'neutral', icon: 'count', text: `${facts.series.length} series · ${facts.categories.length + facts.more} categories` });
                }
                break;
            }
            // The last period is still running: any change to it would compare a part with a whole, so say that and nothing more.
            if (facts.in_progress) {
                out.push({ id: 'in-progress', tone: 'neutral', icon: 'clock', text: `${facts.in_progress} in progress` });
                break;
            }
            const n = facts.entities.length;
            const range = n > 2 ? ` ${facts.entities[0]} → ${facts.entities[n - 1]}` : '';
            // Many measures over time: a chip each would only cover the first few, so say what stands out.
            if (facts.is_time && facts.measures.length > 3) {
                const total = facts.measures.length;
                const moving = facts.measures.filter((m): m is ComparisonMeasure & { delta_pct: number } => m.delta_pct !== null);
                if (moving.length > 0) {
                    const best = moving.reduce((a, b) => (b.delta_pct > a.delta_pct ? b : a));
                    const worst = moving.reduce((a, b) => (b.delta_pct < a.delta_pct ? b : a));
                    if (best.delta_pct > 0) out.push({ id: 'gain', tone: toneOf('up', best), icon: 'up', text: `Biggest gain: ${metricLabel(best)} ${formatChange(best.delta, best.delta_pct, best)}${range}` });
                    if (worst.delta_pct < 0) out.push({ id: 'drop', tone: toneOf('down', worst), icon: 'down', text: `Biggest drop: ${metricLabel(worst)} ${formatChange(worst.delta, worst.delta_pct, worst)}${range}` });
                }
                const up = facts.measures.filter((m) => m.direction === 'up').length;
                out.push({ id: 'up-count', tone: 'neutral', icon: 'up', text: up === total ? `All ${total} up` : `${up} of ${total} up` });
                break;
            }
            for (const m of facts.measures.slice(0, 3)) {
                const label = metricLabel(m);
                if (!facts.is_time && n > 2) {
                    // Entities that are not periods have no "change": point at who is highest.
                    const top = m.values.indexOf(Math.max(...m.values));
                    out.push({ id: `m-${m.key}`, tone: 'info', icon: 'leader', text: `Highest ${label}: ${facts.entities[top]}` });
                    continue;
                }
                const tone = toneOf(m.direction, m, facts.is_time);
                if (m.direction === 'flat') {
                    out.push({ id: `m-${m.key}`, tone, icon: 'count', text: `${label} unchanged` });
                } else {
                    const change = formatChange(m.delta, m.delta_pct, m);
                    out.push({ id: `m-${m.key}`, tone, icon: m.direction === 'down' ? 'down' : 'up', text: `${label} ${change}${range}` });
                }
            }
            break;
        }
        case 'breakdown': {
            const top = facts.items[0];
            if (top.share_pct !== null) out.push({ id: 'top', tone: 'info', icon: 'share', text: `${top.label} · ${top.share_pct.toFixed(1)}% of total` });
            if (facts.top3_share_pct !== null) out.push({ id: 'top3', tone: 'neutral', icon: 'share', text: `Top 3 = ${facts.top3_share_pct.toFixed(1)}%` });
            break;
        }
        case 'listing':
            out.push({ id: 'count', tone: 'neutral', icon: 'count', text: `${facts.count} ${facts.count === 1 ? 'result' : 'results'}` });
            break;
        case 'answer':
            break;
    }
    return out;
}
