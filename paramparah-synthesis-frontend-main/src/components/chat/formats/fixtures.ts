import type { Facts } from './facts';

// Facts exactly as app/services/response_facts.py builds them (figures from a real FY-27 run),
// for tests and for previewing the visuals without a backend.

const leads = { key: 'TotalLeads', label: 'Total Leads', kind: 'number' as const };
const totalSpend = { key: 'TotalSpend', label: 'Total Spend', kind: 'currency' as const };

export const ANSWER_FACTS: Facts = {
    format: 'answer',
    tiles: [{ ...leads, value: 273015 }, { ...totalSpend, value: 98633010.99 }],
};

// A one-row KPI summary: ten figures (revenue, leads, F&B, Gross Spend, Net Spend, CPL, conversion, CPA, Profit, margin), as the
// backend builds them from the real row. Long figures (₹3026.82 Cr), short ones (₹293) and percentages side by side.
export const ANSWER_KPIS_FACTS: Facts = {"format": "answer", "tiles": [{"key": "Revenue", "label": "Revenue", "kind": "currency", "value": 30268175156.26}, {"key": "Leads", "label": "Leads", "kind": "number", "value": 66769650.0}, {"key": "Referral Revenue", "label": "Referral Revenue", "kind": "currency", "value": 10514289528.02}, {"key": "Gross Spend", "label": "Gross Spend", "kind": "currency", "value": 19549320215.01}, {"key": "Net Spend", "label": "Net Spend", "kind": "currency", "value": 16418221860.72}, {"key": "CPL", "label": "CPL", "kind": "currency", "value": 292.79}, {"key": "Conversion", "label": "Conversion", "kind": "percentage", "value": 26.91}, {"key": "CPA", "label": "CPA", "kind": "currency", "value": 157.47}, {"key": "Profit", "label": "Profit", "kind": "currency", "value": 5569071045.22}, {"key": "Profit Margin%", "label": "Profit Margin%", "kind": "percentage", "value": 18.4}]} as unknown as Facts;

const ranked: Array<[string, number, number]> = [
    ['Diwali Mega Sale', 1491104, 315707628.6],
    ['Holi Burst', 1420424, 240578272.53],
    ['Monsoon Push', 1043270, 228225940.12],
    ['Eid Special', 928085, 246273182.8],
    ['Onam Fest', 926201, 160190170.89],
];

export const RANKING_FACTS: Facts = {
    format: 'ranking',
    metric: leads,
    order: 'desc',
    items: ranked.map(([label, value, revenue], i) => ({
        rank: i + 1, label, value,
        pct_of_max: Math.round((value / ranked[0][1]) * 10000) / 100,
        extras: [{ ...totalSpend, value: revenue }],
    })),
    shown: 5,
    total: 5,
    gap_to_next_pct: 4.98,
};

const months: Array<[string, number]> = [['April', 34107], ['May', 46807], ['June', 48551], ['July', 36618], ['August', 38930], ['September', 41960], ['October', 26042]];

const leadsSeries = {
    metric: leads,
    points: months.map(([label, value], i) => ({ label, value, in_progress: i === months.length - 1 })),
    peak: { label: 'June', value: 48551 },
    low: { label: 'April', value: 34107 },
    change: { from: 'April', to: 'September', pct: 23.02 },
};

export const TREND_FACTS: Facts = { format: 'trend', in_progress: 'October', series: [leadsSeries] };

// Leads AND Gross Spend (gross box office collection) over the same months: one line each, each on its own scale.
const grossSpend = { key: 'Gross Spend', label: 'Gross Spend', kind: 'currency' as const };
const grossSpendValues = [31000000, 39000000, 40000000, 42000000, 56000000, 51000000, 24000000];

export const TREND_MULTI_FACTS: Facts = {
    format: 'trend',
    in_progress: 'October',
    series: [
        leadsSeries,
        {
            metric: grossSpend,
            points: months.map(([label], i) => ({ label, value: grossSpendValues[i], in_progress: i === months.length - 1 })),
            peak: { label: 'August', value: 56000000 },
            low: { label: 'April', value: 31000000 },
            change: { from: 'April', to: 'September', pct: 64.52 },
        },
    ],
};

// What a trend looked like when it was stored with ONE metric flat on the object (before series).
export const LEGACY_TREND_FACTS: Record<string, unknown> = {
    format: 'trend', in_progress: 'October', ...leadsSeries,
};

export const COMPARISON_FACTS: Facts = {
    format: 'comparison',
    layout: 'measures',
    entities: ['FY-26', 'FY-27'],
    is_time: true,
    measures: [
        { ...leads, values: [281102, 272752], delta: -8350, delta_pct: -2.97, direction: 'down', steps_pct: [null, -2.97] },
        { ...totalSpend, values: [92073064.34, 98453541.99], delta: 6380477.65, delta_pct: 6.93, direction: 'up', steps_pct: [null, 6.93] },
    ],
};

// Three periods x two measures (FY-25, FY-26, FY-27): the same layout with more entities.
export const COMPARISON_MULTI_FACTS: Facts = {
    format: 'comparison',
    layout: 'measures',
    entities: ['FY-25', 'FY-26', 'FY-27'],
    is_time: true,
    measures: [
        { ...leads, values: [468175, 483749, 272752], delta: -195423, delta_pct: -41.74, direction: 'down', steps_pct: [null, 3.33, -43.62] },
        { ...totalSpend, values: [231410876.85, 279246707.32, 98453541.99], delta: -132957334.86, delta_pct: -57.46, direction: 'down', steps_pct: [null, 20.67, -64.74] },
    ],
};

// "FY-26 vs FY-27 on leads, CPL, CPA, conversion, Profit, revenue and PAT": seven measures in one
// comparison, one of them a percentage. (Leads ... revenue are from a real run; PAT is illustrative.)
const change = (a: number, b: number) => ({
    delta: Math.round((b - a) * 100) / 100,
    delta_pct: Math.round(((b - a) / Math.abs(a)) * 10000) / 100,
    direction: (b > a ? 'up' : b < a ? 'down' : 'flat') as 'up' | 'down' | 'flat',
    steps_pct: [null, Math.round(((b - a) / Math.abs(a)) * 10000) / 100],
});
const measure = (key: string, label: string, kind: 'number' | 'currency' | 'percentage', a: number, b: number) =>
    ({ key, label, kind, values: [a, b], ...change(a, b) });

export const COMPARISON_MANY_FACTS: Facts = {
    format: 'comparison',
    layout: 'measures',
    entities: ['FY-26', 'FY-27'],
    is_time: true,
    measures: [
        measure('TotalLeads', 'Total Leads', 'number', 65030000, 66804000),
        measure('CPL', 'CPL', 'currency', 259.2, 292.9),
        measure('CPA', 'CPA', 'currency', 141.2, 158.02),
        measure('Conversion', 'Conversion', 'percentage', 26.37, 26.9),
        measure('Profit', 'Profit', 'currency', 3794900000, 5569100000),
        measure('Revenue', 'Revenue', 'currency', 26362000000, 30268200000),
        measure('PAT', 'PAT', 'currency', 1200000000, 1905000000),
    ],
};

// Revenue by region, FY-26 vs FY-27 (long or wide in the result; the same facts either way).
const regionRevenue: Array<[string, number, number]> = [
    ['South', 384380710, 401530000], ['North', 178073830, 171200000], ['West', 175086100, 186900000],
    ['Central', 68657860, 68657860], ['East', 59091060, 52800000], ['TLC', 39889730, 44200000],
];

export const COMPARISON_GROUPED_FACTS: Facts = {
    format: 'comparison',
    layout: 'grouped',
    metric: { key: 'Revenue', label: 'Revenue', kind: 'currency' },
    series: ['FY-26', 'FY-27'],
    is_time: true,
    more: 0,
    categories: regionRevenue.map(([label, a, b]) => ({
        label, values: [a, b], delta: b - a, delta_pct: Math.round(((b - a) / a) * 10000) / 100,
    })),
};

const regions: Array<[string, number, number]> = [
    ['South', 38438071, 42.45], ['North', 17807383, 19.67], ['West', 17508610, 19.34], ['Central', 6865786, 7.58],
    ['East', 5909106, 6.53], ['TLC', 3988973, 4.41], ['Unassigned', 35093, 0.04],
];

export const BREAKDOWN_FACTS: Facts = {
    format: 'breakdown',
    metric: leads,
    items: regions.map(([label, value, share_pct]) => ({ label, value, share_pct })),
    total: 90553022,
    top_share_pct: 42.45,
    top3_share_pct: 81.45,
};

export const LISTING_FACTS: Facts = { format: 'listing', count: 30 };

// "Monthly ops and finance, FY26 vs FY27": the real monthly figures, one chart per measure and a line per
// year (exactly what the backend builds for that result: columns 'Leads FY26', 'Leads FY27', ...).
export const TREND_OVERLAY_FACTS: Facts = {"format": "trend", "layout": "overlay", "labels": ["April", "May", "June", "July", "August"], "periods": ["FY-26", "FY-27"], "in_progress": null, "range": {"from": "April", "to": "August", "months": 5}, "measures": [{"metric": {"key": "Leads FY26", "label": "Leads", "kind": "number"}, "series": [{"period": "FY-26", "values": [8887961.0, 13344050.0, 11646134.0, 16257519.0, 14859569.0]}, {"period": "FY-27", "values": [10973621.0, 12496904.0, 13036826.0, 13243649.0, 17018650.0]}], "change": {"basis": "total", "label": "April–August", "from": "FY-26", "to": "FY-27", "delta": 1774417.0, "pct": 2.73}, "ahead": {"months": 5, "newer": 3}}, {"metric": {"key": "CPL FY26", "label": "CPL", "kind": "currency"}, "series": [{"period": "FY-26", "values": [233.6, 255.03, 265.64, 265.92, 265.46]}, {"period": "FY-27", "values": [290.38, 258.52, 269.88, 306.79, 326.16]}], "change": {"basis": "latest", "label": "August", "from": "FY-26", "to": "FY-27", "delta": 60.7, "pct": 22.87}, "ahead": {"months": 5, "newer": 5}}, {"metric": {"key": "CPA FY26", "label": "CPA", "kind": "currency"}, "series": [{"period": "FY-26", "values": [138.72, 147.77, 149.17, 137.39, 132.57]}, {"period": "FY-27", "values": [168.91, 153.66, 151.27, 161.3, 154.67]}], "change": {"basis": "latest", "label": "August", "from": "FY-26", "to": "FY-27", "delta": 22.1, "pct": 16.67}, "ahead": {"months": 5, "newer": 5}}, {"metric": {"key": "Conversion FY26", "label": "Conversion", "kind": "percentage"}, "series": [{"period": "FY-26", "values": [17.95, 26.6, 24.47, 32.9, 29.9]}, {"period": "FY-27", "values": [24.9, 24.76, 26.12, 25.58, 32.8]}], "change": {"basis": "latest", "label": "August", "from": "FY-26", "to": "FY-27", "delta": 2.9, "pct": 9.7}, "ahead": {"months": 5, "newer": 3}}, {"metric": {"key": "Profit FY26", "label": "Profit", "kind": "currency"}, "series": [{"period": "FY-26", "values": [-331834984.57, 862520960.12, 602961834.39, 1422914048.77, 1238320750.24]}, {"period": "FY-27", "values": [641813127.59, 640747203.73, 935560668.16, 1119646165.19, 2231303880.55]}], "change": {"basis": "total", "label": "April–August", "from": "FY-26", "to": "FY-27", "delta": 1774188436.27, "pct": 46.75}, "ahead": {"months": 5, "newer": 3}}, {"metric": {"key": "Revenue FY26", "label": "Revenue", "kind": "currency"}, "series": [{"period": "FY-26", "values": [3466168512.88, 5342750811.16, 4995152237.46, 6514229668.9, 6043726756.95]}, {"period": "FY-27", "values": [5084053502.62, 5178074965.17, 5620568585.89, 6258988189.76, 8126489912.82]}], "change": {"basis": "total", "label": "April–August", "from": "FY-26", "to": "FY-27", "delta": 3906147168.91, "pct": 14.82}, "ahead": {"months": 5, "newer": 3}}, {"metric": {"key": "PAT FY26", "label": "PAT", "kind": "currency"}, "series": [{"period": "FY-26", "values": [-835793362.06, 348040060.96, 257049663.92, 909504276.74, 769517509.25]}, {"period": "FY-27", "values": [202633839.45, 199253474.42, 301857246.97, 721537915.65, 1828472286.5]}], "change": {"basis": "total", "label": "April–August", "from": "FY-26", "to": "FY-27", "delta": 1805436614.18, "pct": 124.66}, "ahead": {"months": 5, "newer": 3}}]} as unknown as Facts;

// The same, with the newest period's last month still running (drawn dashed, left out of the totals).
export const TREND_OVERLAY_RUNNING_FACTS: Facts = { ...(TREND_OVERLAY_FACTS as object), in_progress: 'August', range: { from: 'April', to: 'July', months: 4 } } as unknown as Facts;

export const ALL_FACTS: Facts[] = [ANSWER_FACTS, ANSWER_KPIS_FACTS, RANKING_FACTS, TREND_FACTS, TREND_MULTI_FACTS, TREND_OVERLAY_FACTS, TREND_OVERLAY_RUNNING_FACTS, COMPARISON_FACTS, COMPARISON_MULTI_FACTS, COMPARISON_MANY_FACTS, COMPARISON_GROUPED_FACTS, BREAKDOWN_FACTS, LISTING_FACTS];

/** Wraps facts the way they travel: inside chart_data, at version 1. */
export const inChartData = (facts: Facts | Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    chart_type: 'bar', title: 'Chart title', table_data: [], pagination: { current_page: 1 }, ...extra,
    facts: { version: 1, ...facts },
});
