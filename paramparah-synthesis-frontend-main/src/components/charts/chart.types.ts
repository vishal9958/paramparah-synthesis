import type { ChartDataPoint } from '../../types';

export type { ChartDataPoint };

export type ChartType =
    | 'area' | 'line' | 'bar' | 'stacked_bar'
    | 'pie' | 'scatter' | 'histogram' | 'heatmap' | 'metric_card';

export interface MetricInsight {
    total: number;
    avg: number;
    max: number;
    min: number;
    median: number;
}

export interface PaginationMeta {
    current_page: number;
    page_size: number;
    total_rows: number;
    total_pages: number;
}

// Params for a server-side table fetch: a page, a global search, a column sort and per-column
// string filters, which /chat/paginate (and the dashboard / saved-chart equivalents) accept together.
export interface FetchRowsParams {
    page: number;
    limit: number;
    search?: string;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
    columnFilters?: Record<string, string>;
}

// 2. New API Table Schema
export interface ColumnSchema {
    header: string;
    accessor: string;
    original_accessor?: string;
    type: 'string' | 'currency' | 'number' | 'percentage' | 'date' | 'boolean' | 'ratio' | 'mixed';
}

// 3. Normalized Internal Data Structure (The Component uses this)
export type DataType = 'currency' | 'number' | 'percentage' | 'string' | 'date' | 'boolean' | 'ratio' | 'mixed';

// Update NormalizedChartData to include explicit types
export interface NormalizedChartData {
    data: ChartDataPoint[];       // For Recharts (Visuals)
    tableData: ChartDataPoint[];  // NEW: For Table View
    type: ChartType;
    xAxisKey: string;
    dataKeys: string[];
    schema: ColumnSchema[];       // Controls Column Order
    pagination?: PaginationMeta;
    title?: string;
    source: 'legacy' | 'v2';
    id?: string;
    xAxisType?: DataType;
    yAxisTypes?: Record<string, DataType>;
}

// 4. Updated Prop Interface
export interface ChartProps {
    // Accepts the raw backend response (Old or New)
    chartData: any;
    chartType: string;
    chartTitle?: string;
    isLoading?: boolean;
    isdeleteable?: boolean;
    onDeleteRequest?: () => void;
    // Context props
    message_id?: string;
    shouldSaveChart?: boolean;
    isPreview?: boolean;
    forceLegacy?: boolean;
    shouldSaveDashboard?: boolean
    // Callbacks for server-side interaction
    // `append` is false for the table's own paging, search, sort and filters (each replaces the page shown).
    onFetchRows?: (message_id: string, params: FetchRowsParams, append: boolean) => void;
    onExport?: (format: 'csv' | 'json') => void;
    isChat?:boolean;
    webContent?:any|null
}