// What each compact tile body shows, worked out from the facts: a few figures, a headline and its change, the top rows of
// a ranking, the biggest shares, a few rows of a table. Pure, so what a tile says is tested without drawing it. The
// numbers are formatted by the same functions as the answer card, so they follow the user's number format.
import {
    formatChange, formatFactValue, formatPct, formatSigned, metricLabel, toneOf,
    type AnswerFacts, type BreakdownFacts, type ComparisonFacts, type FactMetric, type OverlayTrendFacts, type RankingFacts, type TrendFacts,
} from '../chat/formats';
import type { Direction, HighlightTone } from '../chat/formats/facts';
import { formatNumber } from '../chat/formats/formatAdapter';
import { splitUnit } from '../chat/formats/tileText';
import type { TileSize } from '../../types/dashboard';
import type { TileTable } from './tileModel';

// How much of an answer a tile of each size has room for.
export interface Density {
    kpis: number;       // figures of a one-number answer
    rows: number;       // rows of a ranking, a breakdown, a comparison or a table
    columns: number;    // columns of a table
}

export const DENSITY: Record<TileSize, Density> = {
    s: { kpis: 1, rows: 1, columns: 2 },
    w: { kpis: 3, rows: 2, columns: 3 },
    m: { kpis: 6, rows: 5, columns: 3 },
    l: { kpis: 8, rows: 6, columns: 6 },
};

/** A change with its colour: green for good news, red for bad, grey where "up" is neither (a cost, a count). */
export interface Pill {
    text: string;
    tone: HighlightTone;
    direction: Direction;
}

const directionOf = (amount: number): Direction => (amount > 0 ? 'up' : amount < 0 ? 'down' : 'flat');

// ── one-number answers ─────────────────────────────────────────────────────────────────────────────────────────

export interface KpiFigure {
    key: string;
    label: string;
    figure: string;
    unit: string;
    // The exact value, for a hover.
    full: string;
}

export function kpiFigures(facts: AnswerFacts, limit: number): { figures: KpiFigure[]; more: number } {
    const figures = facts.tiles.slice(0, limit).map((tile) => {
        const { figure, unit } = splitUnit(formatFactValue(tile.value, tile));
        return { key: tile.key, label: metricLabel(tile), figure, unit, full: formatFactValue(tile.value, tile, true) };
    });
    return { figures, more: Math.max(0, facts.tiles.length - figures.length) };
}

// ── a metric over time ──────────────────────────────────────────────────────────────────────────────────────────

export interface TrendPointModel {
    label: string;
    // The solid line stops at the last complete period; `running` draws the dashed bridge to a period still in progress.
    value: number | null;
    running: number | null;
}

// The highest or lowest complete point of a line: where it is on the line, and what it is.
export interface TrendMark {
    index: number;
    value: number;
}

export interface TrendSummary {
    label: string;
    metric: FactMetric;
    // What the headline is. An additive measure (a sum: sales, orders) is the TOTAL of the complete periods, so a tile that
    // says "Total Sales" says the sales of the whole range; anything else (an average, a rate) cannot be added up, so it is
    // the LATEST complete value.
    basis: 'total' | 'latest';
    // The headline's basis in words ("total, April → September", "latest, September"), for a hover and a screen reader.
    basisNote: string;
    headline: string;
    figure: string;
    unit: string;
    points: TrendPointModel[];
    // The peak and the low of the complete points; null when there are fewer than two, or they are the same point.
    peak: TrendMark | null;
    low: TrendMark | null;
    pill: Pill | null;
    caption: string;
    // Other metrics the answer has that this tile does not draw.
    more: number;
}

function trendPoints(labels: string[], values: Array<number | null>, inProgress: string | null): TrendPointModel[] {
    let lastComplete = -1;
    values.forEach((value, i) => { if (value !== null && labels[i] !== inProgress) lastComplete = i; });
    return values.map((value, i) => {
        const running = labels[i] === inProgress;
        return { label: labels[i], value: running ? null : value, running: running || (inProgress && i === lastComplete) ? value : null };
    });
}

// The first highest and lowest of the complete points (the first of equals, as the backend's peak and low are), and only
// when there is a line to compare them on.
function marksOf(points: TrendPointModel[]): { peak: TrendMark | null; low: TrendMark | null } {
    let peak = -1;
    let low = -1;
    let complete = 0;
    points.forEach((p, i) => {
        if (p.value === null) return;
        complete += 1;
        if (peak < 0 || p.value > (points[peak].value as number)) peak = i;
        if (low < 0 || p.value < (points[low].value as number)) low = i;
    });
    if (complete < 2 || peak === low) return { peak: null, low: null };
    return { peak: { index: peak, value: points[peak].value as number }, low: { index: low, value: points[low].value as number } };
}

function summaryOf(metric: FactMetric, points: TrendPointModel[], pill: Pill | null, caption: string, more: number): TrendSummary | null {
    const complete = points.filter((p) => p.value !== null);
    const last = complete.length > 0 ? complete[complete.length - 1] : points[points.length - 1];
    const latest = last ? (last.value ?? last.running) : null;
    if (latest === null || latest === undefined) return null;
    // Only an answer that says its measure is additive is added up (an older answer says nothing: it keeps the latest value).
    const additive = metric.aggregation === 'sum' && complete.length > 0;
    const value = additive ? complete.reduce((sum, p) => sum + (p.value as number), 0) : latest;
    const basisNote = additive ? `total, ${complete[0].label} → ${last.label}` : `latest, ${last.label}`;
    const headline = formatFactValue(value, metric);
    return {
        label: metricLabel(metric), metric, basis: additive ? 'total' : 'latest', basisNote, headline, ...splitUnit(headline),
        points, ...marksOf(points), pill, caption, more,
    };
}

export function trendSummary(facts: TrendFacts | OverlayTrendFacts): TrendSummary | null {
    if (facts.layout === 'overlay') {
        // The same measures over the same months for several periods: the newest period's line, against the oldest.
        const measure = facts.measures[0];
        if (!measure || measure.series.length === 0) return null;
        const newest = measure.series[measure.series.length - 1];
        const points = trendPoints(facts.labels, newest.values, facts.in_progress);
        const change = measure.change;
        const pill: Pill | null = change ? { text: formatChange(change.delta, change.pct, measure.metric), tone: toneOf(directionOf(change.delta), measure.metric), direction: directionOf(change.delta) } : null;
        return summaryOf(measure.metric, points, pill, change ? `${change.to} vs ${change.from}` : `${newest.period}`, facts.measures.length - 1);
    }

    const series = facts.series[0];
    if (!series || series.points.length === 0) return null;
    const points = trendPoints(series.points.map((p) => p.label), series.points.map((p) => p.value), facts.in_progress);
    // A point flagged in progress by the series itself is a running period too.
    series.points.forEach((p, i) => { if (p.in_progress) points[i] = { label: p.label, value: null, running: p.value }; });
    const change = series.change;
    let pill: Pill | null = null;
    if (change && change.pct !== null) {
        const direction = directionOf(change.pct);
        const a = series.points.find((p) => p.label === change.from);
        const b = series.points.find((p) => p.label === change.to);
        // A percentage measure changes in points, anything else in percent.
        const text = series.metric.kind === 'percentage' && a && b ? formatSigned(b.value - a.value, series.metric) : formatPct(change.pct);
        pill = { text, tone: toneOf(direction, series.metric), direction };
    }
    return summaryOf(series.metric, points, pill, change ? `${change.from} → ${change.to}` : `${series.points.length} periods`, facts.series.length - 1);
}

// ── a ranking, a breakdown, a comparison ──────────────────────────────────────────────────────────────────────────

export interface RankRow {
    rank: number;
    label: string;
    value: string;
    // Length of its bar, as a percentage of the leader's.
    pct: number;
}

export function rankRows(facts: RankingFacts, limit: number): { label: string; rows: RankRow[]; more: number } {
    const rows = facts.items.slice(0, limit).map((item, i) => ({
        rank: item.rank ?? i + 1,
        label: item.label,
        value: formatFactValue(item.value, facts.metric),
        pct: Math.max(2, Math.min(100, item.pct_of_max ?? 0)),
    }));
    return { label: metricLabel(facts.metric), rows, more: Math.max(0, facts.total - rows.length) };
}

export interface ShareRow {
    label: string;
    value: string;
    // A part too small to show at one decimal reads "<0.1%".
    share: string;
    pct: number;
    // "Others" and a part with no name are grey, not a series colour.
    muted: boolean;
}

export function formatShare(pct: number | null): string {
    if (pct === null) return '';
    return pct > 0 && pct < 0.1 ? '<0.1%' : `${pct.toFixed(1)}%`;
}

export function shareRows(facts: BreakdownFacts, limit: number): { label: string; rows: ShareRow[]; more: number; topShare: string } {
    const rows = facts.items.slice(0, limit).map((item) => ({
        label: item.label,
        value: formatFactValue(item.value, facts.metric),
        share: formatShare(item.share_pct),
        pct: item.share_pct ?? 0,
        muted: !!item.is_other || item.label === 'Unassigned',
    }));
    return { label: metricLabel(facts.metric), rows, more: Math.max(0, facts.items.length - rows.length), topShare: formatShare(facts.top_share_pct) };
}

export interface DeltaRow {
    label: string;
    value: string;
    pill: Pill | null;
    // Who or what the value belongs to (the newest period, the last store).
    caption: string;
}

export function comparisonRows(facts: ComparisonFacts, limit: number): { rows: DeltaRow[]; more: number } {
    if (facts.layout === 'grouped') {
        const last = facts.series.length - 1;
        const all = facts.categories.map((category): DeltaRow => {
            const value = category.values[last];
            const pill = facts.is_time && category.delta_pct !== null && category.delta !== null
                ? { text: formatChange(category.delta, category.delta_pct, facts.metric), tone: toneOf(directionOf(category.delta), facts.metric), direction: directionOf(category.delta) }
                : null;
            return { label: category.label, value: value === null || value === undefined ? '–' : formatFactValue(value, facts.metric), pill, caption: facts.series[last] ?? '' };
        });
        return { rows: all.slice(0, limit), more: Math.max(0, all.length - limit) + facts.more };
    }
    const lastEntity = facts.entities[facts.entities.length - 1] ?? '';
    const all = facts.measures.map((measure): DeltaRow => ({
        label: metricLabel(measure),
        value: formatFactValue(measure.values[measure.values.length - 1], measure),
        pill: facts.is_time && measure.direction !== 'flat'
            ? { text: formatChange(measure.delta, measure.delta_pct, measure), tone: toneOf(measure.direction, measure, true), direction: measure.direction }
            : null,
        caption: lastEntity,
    }));
    return { rows: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

// ── a table ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface MiniTable {
    headers: string[];
    rows: string[][];
    // Per column: numbers sit on the right.
    numeric: boolean[];
    // Rows of the result the tile does not show.
    more: number;
}

const NUMERIC_KINDS = ['number', 'currency', 'percentage', 'ratio'] as const;
type NumericKind = (typeof NUMERIC_KINDS)[number];
const isNumericKind = (type: string): type is NumericKind => (NUMERIC_KINDS as readonly string[]).includes(type);

function cell(value: unknown, accessor: string, type: string): string {
    if (value === null || value === undefined || value === '') return '–';
    if (isNumericKind(type)) {
        const n = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(n) ? formatNumber(n, accessor, type, true) : String(value);
    }
    return String(value);
}

export function miniTable(table: TileTable, columns: number, rows: number): MiniTable {
    // With no schema (an older answer without one) the columns are the first row's keys.
    const schema = table.schema.length > 0
        ? table.schema
        : Object.keys(table.rows[0] ?? {}).map((key) => ({ header: key, accessor: key, type: 'string' }));
    const shown = schema.slice(0, columns);
    const body = table.rows.slice(0, rows);
    const total = table.total ?? table.rows.length;
    return {
        headers: shown.map((c) => c.header),
        rows: body.map((row) => shown.map((c) => cell(row[c.accessor], c.accessor, c.type))),
        numeric: shown.map((c) => isNumericKind(c.type)),
        more: Math.max(0, total - body.length),
    };
}
