// src/charts/chart.utils.ts

import type { ChartDataPoint, NormalizedChartData, ColumnSchema, DataType, MetricInsight } from './chart.types';
import { isIndianFormat, numberLocale } from '../../utils/numberFormat';


// Helper for abbreviation (e.g., 1.2M, 500K). The default is the user's number format (Indian: lakh / crore;
// international: K / M / B), see utils/numberFormat.ts.
export const abbreviateNumber = (
    val: number,
    prefix: string = '',
    suffix: string = '',
    useIndianFormat: boolean = isIndianFormat()
) => {
    if (val === 0) return `${prefix}0${suffix}`;

    const abs = Math.abs(val);

    if (useIndianFormat) {
        if (abs >= 1_00_00_000)
            return `${prefix}${(val / 1_00_00_000).toFixed(2)} Cr${suffix}`;

        if (abs >= 1_00_000)
            return `${prefix}${(val / 1_00_000).toFixed(2)} L${suffix}`;

        if (abs >= 1_000)
            return `${prefix}${(val / 1_000).toFixed(1)} K${suffix}`;
    } else {
        if (abs >= 1_000_000_000)
            return `${prefix}${(val / 1_000_000_000).toFixed(2)} B${suffix}`;

        if (abs >= 1_000_000)
            return `${prefix}${(val / 1_000_000).toFixed(2)} M${suffix}`;

        if (abs >= 1_000)
            return `${prefix}${(val / 1_000).toFixed(1)} K${suffix}`;
    }

    return `${prefix}${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}${suffix}`;
};


// --- UPDATED FORMATTER ---
export const autoFormatValue = (
    value: number | string,
    key: string,
    explicitType?: DataType,
    isShortFormat: boolean = true // Default to true (Charts always want short, Table can toggle)
): string => {
    if (value === null || value === undefined) return '0';
    const numVal = Number(value);

    const keyWordsToNotConvertToShort = ['week', 'day', 'hour', 'minute', 'second', 'code', 'pin'];


    // If it's not a number, just return string
    if (isNaN(numVal) || explicitType === 'string') return String(value);

    // Priority: Key Words — but only when the key IS a calendar/time-unit label
    // column (e.g. "Week", "BusinessDay"), not when it merely contains one of
    // these words as part of a rate metric's name (e.g. "AvgOrdersPerWeek",
    // "RevenuePerDay") — those still want normal numeric formatting/rounding.
    const keyLower = key.toLowerCase();
    if (keyWordsToNotConvertToShort.some((k) => keyLower.includes(k) && !keyLower.includes(`per${k}`))) {
        return value.toString();
    }

    if (key.toLocaleLowerCase() === 'id' || key.toLocaleLowerCase() === 'year') {
        return value.toString();
    }

    // 1. If user wants FULL precision (for Table toggle), skip abbreviation
    if (!isShortFormat) {
        if (explicitType === 'currency') {
            return `₹${numVal.toLocaleString(numberLocale(), { minimumFractionDigits: 2 })}`;
        }
        if (explicitType === 'percentage') {
            return `${(numVal).toFixed(2)}%`;
        }
        return numVal.toLocaleString(numberLocale(), { maximumFractionDigits: 2 });  // Standard comma separation, capped at 2 decimals
    }

    // 2. SHORT FORMAT (Charts & Default Table)
    // Priority: Explicit Type
    if (explicitType) {
        if (explicitType === 'currency') return abbreviateNumber(numVal, '₹', '');
        if (explicitType === 'percentage') return `${(numVal).toFixed(1)}%`;
        if (explicitType === 'number') return abbreviateNumber(numVal, '', '');
    }

    // Default Number
    return abbreviateNumber(numVal, '', '');
};


export const normalizeChartData = (
    rawData: any,
    fallbackType: string = 'bar',
    fallbackTitle: string = ''
): NormalizedChartData => {

    const result: NormalizedChartData = {
        data: [],
        tableData: [], // Initialize
        type: (fallbackType as any),
        xAxisKey: 'name',
        dataKeys: [],
        schema: [],
        title: fallbackTitle,
        source: 'legacy',
        yAxisTypes: {},
        id: rawData?.id
    };

    if (!rawData) return result;

    // The backend wrapper usually returns { chart_data: { ... } }
    const innerData = rawData;

    // Detect V2 by checking for pagination or specific data arrays
    const isV2 = innerData && typeof innerData === 'object' && ('pagination' in innerData || 'table_data' in innerData);

    if (isV2) {
        result.source = 'v2';
        result.type = innerData.chart_type || fallbackType;
        result.title = innerData.title || fallbackTitle;
        result.pagination = innerData.pagination;
        result.xAxisType = innerData.x_axis_type;

        // 1. CHART DATA (For Visualization)
        // New structure: innerData.chart_data is the array for charts
        // Fallback: check innerData.data (previous V2 iteration)
        const chartDataArray = innerData.chart_data || innerData.data || [];
        result.data = cleanChartData(chartDataArray);

        // 2. TABLE DATA (For Table View)
        // If table_data exists, use it. Otherwise fall back to chart data.
        const tableDataArray = innerData.table_data || chartDataArray;
        result.tableData = cleanChartData(tableDataArray);

        // 3. TABLE SCHEMA (Controls Column Order)
        // We trust the backend order implicitly.
        result.schema = innerData.table_schema || [];

        // 4. AXIS TYPES
        if (innerData.y_axis_types) {
            result.yAxisTypes = innerData.y_axis_types;
        } else if (innerData.y_axis_type) {
            // Backward compat for V2 string format
            const keys = innerData.y_axis_keys || [];
            keys.forEach((k: string) => { result.yAxisTypes![k] = innerData.y_axis_type; });
        }

        // 5. DATA KEYS (For Chart Series)
        result.xAxisKey = innerData.x_axis_key || 'name';
        let providedKeys = innerData.y_axis_keys || [];

        // Validate provided keys against CHART data
        if (result.data.length > 0) {
            const firstRow = result.data[0];
            const keysMatchData = providedKeys.length > 0 && providedKeys.every((k: string) => k in firstRow);
            if (keysMatchData) result.dataKeys = providedKeys;
            else {
                const { dataKeys } = extractKeys(result.data, result.xAxisKey);
                result.dataKeys = dataKeys;
            }
        } else {
            result.dataKeys = providedKeys;
        }

        // --- SPECIAL HANDLING ---

        // Metric Card
        if (result.type === 'metric_card') {
            // If explicit table_data is missing, transform chart data
            if (!innerData.table_data) {
                result.tableData = result.data.map((item: any) => ({
                    ...item,
                    metric_name: item.label || formatLabel(item.key),
                    metric_value: item.value,
                    _format: item.format
                }));
                result.schema = [
                    { header: 'Metric', accessor: 'metric_name', type: 'string' },
                    { header: 'Value', accessor: 'metric_value', type: 'number' }
                ];
            }
            result.dataKeys = ['metric_value'];
        }
        // Heatmap
        else if (result.type === 'heatmap') {
            // Ensure 'name' exists for Recharts if missing
            result.data = result.data.map(item => ({
                ...item,
                name: item.name || item.x || 'Unknown'
            }));

            // If schema missing, generate default
            if (result.schema.length === 0) {
                const valType = result.yAxisTypes?.['value'] || 'number';
                result.schema = [
                    { header: 'Category', accessor: 'name', type: 'string' },
                    { header: 'Y Axis', accessor: 'y', type: 'string' },
                    { header: 'Value', accessor: 'value', type: valType }
                ];
            }
            result.dataKeys = ['value'];
        }
        // Standard Charts Fallback Schema
        else if (result.schema.length === 0) {
            // If backend sent no schema, generate from tableData
            result.schema = generateSchemaFromData(result.tableData, result.xAxisKey);
        }

        return result;
    }

    // --- LEGACY FORMAT FALLBACK ---
    // Old JSON: { chart_data: { chart_data: [...] } }
    let legacyArray: any[] = [];
    if (Array.isArray(rawData)) legacyArray = rawData;
    else if (rawData.chart_data && Array.isArray(rawData.chart_data)) legacyArray = rawData.chart_data;
    else if (rawData.chart_data?.chart_data && Array.isArray(rawData.chart_data.chart_data)) legacyArray = rawData.chart_data.chart_data;

    if (legacyArray.length > 0) {
        result.source = 'legacy';
        const cleaned = cleanChartData(legacyArray);
        result.data = cleaned;
        result.tableData = cleaned; // Legacy uses same data for both
        result.type = rawData.chart_data?.chart_type || (fallbackType as any);
        result.title = rawData.title || fallbackTitle;
        const { xAxisKey, dataKeys } = extractKeys(result.data);
        result.xAxisKey = xAxisKey;
        result.dataKeys = dataKeys;
        result.schema = generateSchemaFromData(result.data, xAxisKey);
    }

    return result;
};

// ... (Keep cleanChartData, extractKeys, generateSchemaFromData as they were)
const extractKeys = (data: any[], preferredXKey: string = 'name') => {
    if (!data.length) return { xAxisKey: 'name', dataKeys: [] };
    const first = data[0];
    const keys = Object.keys(first);
    const xKey = keys.find(k => k === preferredXKey || k === 'original_name') || keys[0];
    const yKeys = keys.filter(k =>
        k !== 'name' &&
        k !== 'original_name' &&
        k !== preferredXKey &&
        typeof first[k] === 'number'
    );
    return { xAxisKey: xKey, dataKeys: yKeys };
};

export const cleanChartData = (data: any[]): ChartDataPoint[] => {
    if (!Array.isArray(data) || data.length === 0) return [];
    return data.map(item => {
        const cleaned: any = { ...item };
        if ('name' in item) {
            const rawName = item.name;
            if (rawName === null || rawName === undefined || String(rawName) === 'None') cleaned.name = 'Unknown';
            else cleaned.name = String(rawName);
        }
        Object.keys(item).forEach(key => {
            if (key === 'name' || key === 'original_name' || key === 'x' || key === 'y') return;
            const val = item[key];
            if (val === null || val === undefined || val === 'None') cleaned[key] = 0;
            else if (typeof val === 'string') {
                const trimmed = val.trim();
                // Only parse strings that are numeric percentages (e.g. "12%", "-3.5%", "25.0%")
                if (/^[+-]?[\d,]+(?:\.\d+)?\s*%$/.test(trimmed)) {
                    const parsed = parseFloat(trimmed.replace(/[%\s,]/g, ''));
                    cleaned[key] = isNaN(parsed) ? val : parsed;
                }
                else if (trimmed !== '' && !isNaN(Number(trimmed))) {
                    cleaned[key] = Number(trimmed);
                }
                else {
                    cleaned[key] = val;
                }
            }
            else cleaned[key] = val;
        });
        return cleaned;
    });
};

const generateSchemaFromData = (data: any[], xKey: string = 'name'): ColumnSchema[] => {
    // ... same as previous implementation
    if (!data.length) return [];
    const sample = data[0];
    const keys = Object.keys(sample);
    const schema: ColumnSchema[] = [];

    if (keys.includes(xKey)) schema.push({ header: xKey, accessor: xKey, type: 'string' });

    keys.forEach(key => {
        if (key === xKey || key === 'original_name') return;
        const val = sample[key];
        let type: ColumnSchema['type'] = 'string';
        if (typeof val === 'number') type = 'number';
        schema.push({ header: key, accessor: key, type: type });
    });
    return schema;
};

export const calculateInsights = (data: ChartDataPoint[], keys: string[]): Record<string, MetricInsight> => {
    const result: Record<string, MetricInsight> = {};

    keys.forEach(key => {
        const values = data.map(d => Number(d[key]) || 0);
        if (values.length === 0) return;

        const total = values.reduce((a, b) => a + b, 0);
        const avg = total / values.length;
        const max = Math.max(...values);
        const min = Math.min(...values);

        // Median calculation
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

        result[key] = { total, avg, max, min, median };
    });

    return result;
};

// src/charts/chart.utils.ts

export const formatLabel = (key: string): string => {
    if (!key) return '';

    if (/^\d{4}$/.test(key)) return key;

    let label = key
        .replace(/_/g, ' ')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/([a-z])(\d)/g, '$1 $2')
        .replace(/(\d)([A-Z])/g, '$1$2')
        .trim();

    // Fix known mangled terms
    label = label.replace(/Fn B/g, 'FnB');

    return label.charAt(0).toUpperCase() + label.slice(1);
};