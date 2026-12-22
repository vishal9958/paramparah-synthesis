// src/charts/ChartTable.tsx

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
    ArrowUpDown, ArrowUp, ArrowDown,
    Filter, Search, X,
    Check, EyeOff, Columns, Sigma
} from 'lucide-react';
import { autoFormatValue, formatLabel } from './chart.utils';
import type { NormalizedChartData, ColumnSchema, FetchRowsParams } from './chart.types';
import PaginationFooter from '../ui/PaginationFooter';
import { useDebounce } from '../../hooks/useDebounce';

interface ChartTableProps {
    data: NormalizedChartData;
    id: string;
    // Server-side mode: paging, search, sort and column filters are asked of the backend (which applies them to
    // the whole result). Without it the table works on the rows it was given, in memory.
    onFetchRows?: (message_id: string, params: FetchRowsParams, append: boolean) => void;
    isLoading?: boolean;
    showTotal?: boolean;
    isShortFormat?: boolean;
    showFilters?: boolean;
    // When true, renders without its own card chrome (bg/border/shadow/rounded) —
    // used when a parent (e.g. Chart.tsx's desktop table view) already provides
    // the surrounding card, so the two don't stack into a nested double-card.
    bare?: boolean;
}

const MONTH_MAP: Record<string, number> = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, september: 9, sept: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12
};

const ChartTable: React.FC<ChartTableProps> = ({
    data,
    id,
    onFetchRows,
    isLoading = false,
    isShortFormat: isShortFormatProp,  // ← add
    showFilters: showFiltersProp,
    bare = false,
}) => {
    const { data: rows, schema, pagination, yAxisTypes } = data;
    const [isShortFormat, setIsShortFormat] = useState(isShortFormatProp ?? true);
    const [showFilters, setShowFilters] = useState(showFiltersProp ?? false);
    const [searchTerm, setSearchTerm] = useState('');
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
    const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
    const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
    const [showColumnMenu, setShowColumnMenu] = useState(false);
    // NEW: row highlight (matches MarkdownTable behaviour)
    const [highlightedRows, setHighlightedRows] = useState<Set<number>>(new Set());
    const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number } | null>(null);
    const [filterMenuPosition, setFilterMenuPosition] = useState<{ top: number; left: number } | null>(null);

    const columnMenuRef = useRef<HTMLDivElement>(null);
    const columnButtonRef = useRef<HTMLButtonElement>(null);
    const filterMenuRef = useRef<HTMLDivElement>(null);
    const filterButtonRef = useRef<HTMLButtonElement>(null);

    // --- Server-side search / sort / filters ---------------------------------------------------------------
    // With onFetchRows the rows come from the backend, which applies the search, the sort and the column filters
    // to the WHOLE result (so they reach rows that are not on the page shown). While the complete unfiltered
    // result is already here (baseFullyLoaded) they run in memory instead, with no request, as they always did.
    const debouncedSearchTerm = useDebounce(searchTerm, 300);
    const debouncedColumnFilters = useDebounce(columnFilters, 300);
    const pageSize = pagination?.page_size || 50;
    // Every row of the result now shown is here, so a sort of it needs no request.
    const allRowsLoaded = !pagination || rows.length >= pagination.total_rows;
    // The search / filters the rows now shown were fetched with (none for the rows the parent first handed over).
    // Judged against what produced the rows, not against the live inputs, which change before the rows do.
    const shownWith = useRef<{ search?: string; columnFilters?: Record<string, string> }>({});
    const [baseFullyLoaded, setBaseFullyLoaded] = useState(() => !pagination || rows.length >= pagination.total_rows);
    useEffect(() => {
        const { search, columnFilters: filters } = shownWith.current;
        const unfiltered = !search && (!filters || Object.keys(filters).length === 0);
        setBaseFullyLoaded(unfiltered && allRowsLoaded);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows, pagination]);
    // A different table (another message or chart) starts over.
    useEffect(() => {
        shownWith.current = {};
    }, [id]);

    // The backend wants the real column name; the schema carries it as original_accessor when the accessor was renamed.
    const resolveColumnName = (accessor: string) => schema.find(c => c.accessor === accessor)?.original_accessor ?? accessor;
    const resolveColumnFilters = (filters: Record<string, string>): Record<string, string> | undefined => {
        const entries = Object.entries(filters).filter(([, value]) => value);
        if (entries.length === 0) return undefined;
        return Object.fromEntries(entries.map(([accessor, value]) => [resolveColumnName(accessor), value]));
    };

    const fetchRows = (page: number, limit: number) => {
        if (!onFetchRows) return;
        const params: FetchRowsParams = {
            page,
            limit,
            search: debouncedSearchTerm || undefined,
            sortBy: sortConfig ? resolveColumnName(sortConfig.key) : undefined,
            sortDir: sortConfig?.direction,
            columnFilters: resolveColumnFilters(debouncedColumnFilters),
        };
        shownWith.current = { search: params.search, columnFilters: params.columnFilters };
        onFetchRows(id, params, false);
    };

    // A new search, filter or sort goes back to page 1 of the server. The last values asked for are remembered, so an
    // effect that runs again for another reason never repeats a request.
    const askedFor = useRef({ search: '', filters: '{}', sort: '' });
    useEffect(() => {
        const next = {
            search: debouncedSearchTerm,
            filters: JSON.stringify(debouncedColumnFilters),
            sort: sortConfig ? `${sortConfig.key}:${sortConfig.direction}` : '',
        };
        const last = askedFor.current;
        askedFor.current = next;
        if (!onFetchRows || baseFullyLoaded) return;
        const narrowed = next.search !== last.search || next.filters !== last.filters;
        const resorted = next.sort !== last.sort;
        // Sorting a result that is entirely here changes only its order: no request.
        if (narrowed || (resorted && !allRowsLoaded)) fetchRows(1, pageSize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedSearchTerm, debouncedColumnFilters, sortConfig]);
    const filterInMemory = !onFetchRows || baseFullyLoaded;
    const sortInMemory = filterInMemory || allRowsLoaded;

    const visibleSchema = useMemo(() => {
        return schema.filter(col => !hiddenColumns.has(col.accessor));
    }, [schema, hiddenColumns]);

    // The backend filters text columns only (a filter on a number or a date column would be ignored there), so with
    // server-side fetches only those are offered a filter box; an in-memory table can filter any column.
    const filterableSchema = useMemo(
        () => (onFetchRows ? visibleSchema.filter(col => col.type === 'string') : visibleSchema),
        [visibleSchema, onFetchRows]
    );

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (columnMenuRef.current && !columnMenuRef.current.contains(event.target as Node)) {
                setShowColumnMenu(false);
            }
        };

        const updatePosition = () => {
            if (columnButtonRef.current) {
                const rect = columnButtonRef.current.getBoundingClientRect();
                setDropdownPosition({
                    top: rect.bottom + 4,
                    left: rect.left
                });
            }
        };

        const handleScroll = () => {
            if (showColumnMenu) {
                updatePosition();
            }
        };

        if (showColumnMenu) {
            document.addEventListener('mousedown', handleClickOutside);
            window.addEventListener('scroll', handleScroll, true);
            updatePosition();
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            window.removeEventListener('scroll', handleScroll, true);
        };
    }, [showColumnMenu]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                filterMenuRef.current && !filterMenuRef.current.contains(event.target as Node) &&
                filterButtonRef.current && !filterButtonRef.current.contains(event.target as Node)
            ) {
                setShowFilters(false);
            }
        };

        const updatePosition = () => {
            if (filterButtonRef.current) {
                const rect = filterButtonRef.current.getBoundingClientRect();
                setFilterMenuPosition({
                    top: rect.bottom + 4,
                    left: rect.right - 256
                });
            }
        };

        const handleScroll = () => {
            if (showFilters) updatePosition();
        };

        if (showFilters) {
            document.addEventListener('mousedown', handleClickOutside);
            window.addEventListener('scroll', handleScroll, true);
            updatePosition();
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            window.removeEventListener('scroll', handleScroll, true);
        };
    }, [showFilters]);

    useEffect(() => {
        if (isShortFormatProp !== undefined) {
            setIsShortFormat(isShortFormatProp);
        }
    }, [isShortFormatProp]);

    useEffect(() => {
        if (showFiltersProp !== undefined) {
            setShowFilters(showFiltersProp);
        }
    }, [showFiltersProp]);

    // --- Processing Pipeline ---
    const processedRows = useMemo(() => {
        let result = [...rows].map((r, i) => ({ ...r, _originalIdx: i } as Record<string, any>));

        if (filterInMemory && (searchTerm || Object.keys(columnFilters).length > 0)) {
            result = result.filter(row => {
                const matchesGlobal = !searchTerm || Object.values(row).some(val =>
                    String(val).toLowerCase().includes(searchTerm.toLowerCase())
                );
                const matchesColumns = Object.entries(columnFilters).every(([key, filterVal]) => {
                    if (!filterVal) return true;
                    return String(row[key] || '').toLowerCase().includes(filterVal.toLowerCase());
                });
                return matchesGlobal && matchesColumns;
            });
        }

        if (sortInMemory && sortConfig) {
            result.sort((a, b) => {
                const valA = a[sortConfig.key];
                const valB = b[sortConfig.key];

                if (typeof valA === 'number' && typeof valB === 'number') {
                    return sortConfig.direction === 'asc' ? valA - valB : valB - valA;
                }

                const strA = String(valA || '').toLowerCase().trim();
                const strB = String(valB || '').toLowerCase().trim();
                const monthIndexA = MONTH_MAP[strA];
                const monthIndexB = MONTH_MAP[strB];

                if (monthIndexA !== undefined && monthIndexB !== undefined) {
                    return sortConfig.direction === 'asc'
                        ? monthIndexA - monthIndexB
                        : monthIndexB - monthIndexA;
                }

                if (strA < strB) return sortConfig.direction === 'asc' ? -1 : 1;
                if (strA > strB) return sortConfig.direction === 'asc' ? 1 : -1;
                return 0;
            });
        }

        return result;
    }, [rows, searchTerm, columnFilters, sortConfig, filterInMemory, sortInMemory]);

    // --- Handlers ---
    const toggleColumn = (accessor: string) => {
        setHiddenColumns(prev => {
            const next = new Set(prev);
            next.has(accessor) ? next.delete(accessor) : next.add(accessor);
            return next;
        });
    };

    const handleSort = (key: string) => {
        setSortConfig(current => {
            if (current?.key === key) {
                return current.direction === 'asc' ? { key, direction: 'desc' } : null;
            }
            return { key, direction: 'asc' };
        });
    };

    // NEW: row highlight toggle (matches MarkdownTable)
    const toggleRowHighlight = (rowIdx: number) => {
        setHighlightedRows(prev => {
            const next = new Set(prev);
            next.has(rowIdx) ? next.delete(rowIdx) : next.add(rowIdx);
            return next;
        });
    };

    const isSingleRow = processedRows.length === 1 || (pagination && pagination.total_rows === 1);
    const shouldShowPagination = pagination && !isSingleRow;

    // --- Cell renderer ---
    const renderCell = (row: any, col: ColumnSchema) => {
        const val = row[col.accessor];
        let explicitType = col.type;

        if ((col.accessor === 'value' || col.accessor === 'metric_value') && (row.format || row._format)) {
            explicitType = row.format || row._format;
        } else if (col.type === 'number' && yAxisTypes?.[col.accessor]) {
            explicitType = yAxisTypes[col.accessor];
        }

        const formatted = autoFormatValue(val, col.accessor, explicitType as any, isShortFormat);

        // ALIGNED WITH MarkdownTable: numeric values use the same gold badge style,
        // but lighter than before — matching MarkdownTable's `bg-secondary text-cogitx-purple-600` on mobile
        if (['currency', 'number', 'percentage', 'ratio'].includes(explicitType) || ['currency', 'number', 'percentage'].includes(col.type)) {
            return (
                <code className="
                    bg-transparent text-fg-primary font-bold
                    sm:bg-edge-2 sm:text-fg-primary
                    sm:px-1.5 sm:py-0.5 sm:rounded sm:text-sm sm:font-mono sm:border sm:border-edge-3
                ">
                    {formatted}
                </code>
            );
        }
        return <span className="text-fg-primary text-sm">{formatLabel(formatted)}</span>;
    };

    // ── Shared toolbar button style — light-gray filled pill, matches the
    // reference design's Filters/Columns controls. ──
    const toolbarBtn = (active = false) =>
        `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${active
            ? 'bg-edge-3 border-edge-3 text-fg-primary'
            : 'bg-edge-2 border-edge-2 text-fg-primary hover:bg-edge-3'
        }`;

    return (
        <div className={`w-full flex flex-col h-full overflow-hidden animate-in fade-in duration-300 ${bare ? '' : 'bg-card rounded-lg border border-edge-3 shadow-sm'}`}>

            {/* ── TOOLBAR ────────────────────────────────────────────────── */}
            <div className="border-b border-edge-3">
                <div className="flex flex-nowrap items-center gap-2 p-3 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>

                    {/* Search */}
                    <div className="relative flex-1 min-w-[160px]">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted w-4 h-4" />
                        <input
                            type="text"
                            placeholder="Search rows..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            className="w-full pl-9 pr-7 py-2.5 text-sm rounded-lg bg-edge-2 border border-edge-2 text-fg-primary placeholder-fg-muted focus:outline-none focus:bg-card focus:border-black-30 transition-colors"
                        />
                        {searchTerm && (
                            <button onClick={() => setSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg-primary">
                                <X size={14} />
                            </button>
                        )}
                    </div>

                    {/* Short/Full — toggle abbreviated (K/L/Cr) vs absolute numbers */}
                    <button
                        onClick={() => setIsShortFormat(!isShortFormat)}
                        className={`${toolbarBtn(false)} flex-shrink-0`}
                        title={isShortFormat ? 'Show full numbers' : 'Show short numbers'}
                    >
                        <Sigma className="w-4 h-4" />
                        <span>{isShortFormat ? 'Short' : 'Full'}</span>
                    </button>

                    {/* Filters / Columns */}
                    <div className="relative flex-shrink-0 z-50">
                        <button
                            ref={filterButtonRef}
                            onClick={() => setShowFilters(!showFilters)}
                            className={toolbarBtn(showFilters)}
                            title="Toggle column filters"
                        >
                            <Filter className="w-4 h-4" />
                            <span>Filters</span>
                        </button>
                        {showFilters && filterMenuPosition && (
                            <div
                                ref={filterMenuRef}
                                className="fixed w-64 max-h-80 overflow-y-auto bg-card border border-edge-3 rounded-md shadow-lg z-[100] p-3 space-y-3"
                                style={{
                                    top: `${filterMenuPosition.top}px`,
                                    left: `${filterMenuPosition.left}px`
                                }}
                            >
                                <div className="text-sm font-semibold text-fg-primary">Filter columns</div>
                                {filterableSchema.map(col => (
                                    <div key={col.accessor}>
                                        <label className="text-[10px] font-semibold text-fg-muted uppercase tracking-wider">
                                            {formatLabel(col.header)}
                                        </label>
                                        <div className="relative mt-1">
                                            <input
                                                type="text"
                                                value={columnFilters[col.accessor] || ''}
                                                onChange={e => setColumnFilters(prev => ({ ...prev, [col.accessor]: e.target.value }))}
                                                placeholder={`Filter ${formatLabel(col.header)}...`}
                                                className="w-full px-2.5 py-1.5 bg-edge-2 border border-edge-2 rounded text-xs text-fg-primary placeholder-fg-muted focus:outline-none focus:bg-card focus:border-black-30"
                                            />
                                            {columnFilters[col.accessor] && (
                                                <button
                                                    onClick={() => setColumnFilters(prev => { const n = { ...prev }; delete n[col.accessor]; return n; })}
                                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg-primary"
                                                >
                                                    <X className="w-3 h-3" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="relative flex-shrink-0 z-50">
                        <button
                            ref={columnButtonRef}
                            onClick={() => setShowColumnMenu(!showColumnMenu)}
                            className={toolbarBtn(showColumnMenu)}
                        >
                            <Columns className="w-4 h-4" />
                            <span>Columns</span>
                        </button>
                        {showColumnMenu && dropdownPosition && (
                            <div
                                ref={columnMenuRef}
                                className="fixed w-48 max-h-60 overflow-y-auto bg-card border border-edge-3 rounded-md shadow-lg z-[100] p-1"
                                style={{
                                    top: `${dropdownPosition.top}px`,
                                    left: `${dropdownPosition.left}px`
                                }}
                            >
                                <div className="text-[10px] font-semibold text-fg-muted px-2 py-1 uppercase tracking-wider">Visible Columns</div>
                                {schema.map(col => {
                                    const isHidden = hiddenColumns.has(col.accessor);
                                    return (
                                        <button
                                            key={col.accessor}
                                            onClick={() => toggleColumn(col.accessor)}
                                            className="w-full flex items-center justify-between px-2 py-1.5 text-xs text-left hover:bg-menu-hover rounded-sm"
                                        >
                                            <span className={isHidden ? 'text-fg-muted line-through opacity-70' : 'text-fg-primary'}>
                                                {formatLabel(col.header)}
                                            </span>
                                            {isHidden ? <EyeOff size={10} className="text-red-400" /> : <Check size={10} className="text-green-500" />}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Highlighted status row */}
                {highlightedRows.size > 0 && (
                    <div className="flex items-center gap-3 text-xs text-fg-muted">
                        <span className="flex items-center gap-1 text-blue-600">
                            ★ {highlightedRows.size} highlighted
                        </span>
                    </div>
                )}
            </div>

            {/* ── TABLE ───────────────────────────────────────────────────── */}
            <div className="flex-1 overflow-auto scrollbar-cogitx max-h-[750px] relative z-0">
                <table className="w-full text-left border-collapse">

                    <thead className="bg-edge-2 sticky top-0 z-10">
                        <tr>
                            {visibleSchema.map(col => (
                                <th
                                    key={col.header}
                                    onClick={() => handleSort(col.accessor)}
                                    className="px-4 py-3 text-left text-sm font-semibold text-fg-primary border-b border-edge-3 cursor-pointer hover:bg-edge-3 transition-colors select-none group/header whitespace-nowrap"
                                >
                                    <div className="flex items-center gap-2">
                                        {formatLabel(col.header)}
                                        <span className="opacity-0 group-hover/header:opacity-100 transition-opacity">
                                            {sortConfig?.key === col.accessor
                                                ? (sortConfig.direction === 'asc'
                                                    ? <ArrowUp className="w-3.5 h-3.5 text-fg-primary" />
                                                    : <ArrowDown className="w-3.5 h-3.5 text-fg-primary" />)
                                                : <ArrowUpDown className="w-3.5 h-3.5 text-fg-muted" />
                                            }
                                        </span>
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>

                    <tbody className="divide-y divide-edge-3 bg-card relative">
                        {/* Loading overlay */}
                        {isLoading && (
                            <tr className="absolute inset-0 z-30 pointer-events-none">
                                <td colSpan={visibleSchema.length} className="!p-0">
                                    <div className="absolute inset-0 bg-card/60 backdrop-blur-[2px] flex items-center justify-center">
                                        <div className="flex flex-col items-center gap-3">
                                            <div className="w-10 h-10 border-2 border-edge-3 border-t-fg-primary rounded-full animate-spin"></div>
                                            <span className="text-xs font-medium text-fg-muted">Loading...</span>
                                        </div>
                                    </div>
                                </td>
                            </tr>
                        )}

                        {processedRows.length > 0 ? processedRows.map((row) => {
                            const isHighlighted = highlightedRows.has(row._originalIdx);
                            return (
                                <tr
                                    key={row._originalIdx}
                                    className={`transition-colors border-b border-edge-3 last:border-b-0 ${isHighlighted
                                        ? 'bg-cogitx-light-300 dark:bg-cogitx-dark-900/30 hover:bg-cogitx-light-400 dark:hover:bg-cogitx-dark-800/40'
                                        : 'hover:bg-edge-1'
                                        }`}
                                >
                                    {visibleSchema.map(col => {
                                        return (
                                            <td
                                                key={col.accessor}
                                                onClick={() => toggleRowHighlight(row._originalIdx)}
                                                title="Click to highlight row"
                                                className="px-4 py-3 whitespace-nowrap cursor-pointer transition-colors"
                                            >
                                                {renderCell(row, col)}
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        }) : (
                            <tr>
                                <td colSpan={visibleSchema.length} className="px-4 py-8 text-center text-sm text-fg-muted">
                                    {searchTerm || Object.keys(columnFilters).length > 0
                                        ? 'No results found matching your filters.'
                                        : 'No data available.'}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* ── PAGINATION ───────────────────────────────────────────────── */}
            {shouldShowPagination && onFetchRows && (
                <>
                    {/* Mobile pagination */}
                    <div className="sm:hidden border-t border-gray-200 dark:border-gray-700 bg-card px-3 py-2.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] text-gray-500 dark:text-gray-400 font-medium">
                                {(() => {
                                    const page = pagination?.current_page || 1;
                                    const size = pagination?.page_size || 50;
                                    const total = pagination?.total_rows || 0;
                                    const from = (page - 1) * size + 1;
                                    const to = Math.min(page * size, total);
                                    return `${from}–${to} of ${total}`;
                                })()}
                            </span>
                            {pagination?.total_rows > 20 && (
                                <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] text-gray-500">Rows</span>
                                    <select
                                        value={pagination?.page_size || 50}
                                        onChange={e => fetchRows(1, Number(e.target.value))}
                                        className="text-[11px] font-semibold text-primary bg-secondary border border-default rounded px-2 py-1 focus:outline-none appearance-none cursor-pointer"
                                    >
                                        {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
                                    </select>
                                </div>
                            )}
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={() => fetchRows((pagination?.current_page || 1) - 1, pagination?.page_size || 50)}
                                    disabled={(pagination?.current_page || 1) <= 1}
                                    className="flex items-center justify-center w-7 h-7 rounded bg-secondary border border-default text-secondary disabled:opacity-30 disabled:cursor-not-allowed hover:text-primary hover:bg-hover transition-all"
                                >
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M15 18l-6-6 6-6" /></svg>
                                </button>
                                <button
                                    onClick={() => fetchRows((pagination?.current_page || 1) + 1, pagination?.page_size || 50)}
                                    disabled={isLoading || (() => {
                                        const page = pagination?.current_page || 1;
                                        const size = pagination?.page_size || 50;
                                        const total = pagination?.total_rows || 0;
                                        return page * size >= total;
                                    })()}
                                    className="flex items-center justify-center w-7 h-7 rounded bg-secondary border border-default text-secondary disabled:opacity-30 disabled:cursor-not-allowed hover:text-primary hover:bg-hover transition-all"
                                >
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M9 18l6-6-6-6" /></svg>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Desktop pagination — unchanged */}
                    <div className="hidden sm:block border-t border-gray-200 dark:border-gray-700 bg-card p-2">
                        <PaginationFooter
                            currentPage={pagination?.current_page || 1}
                            totalRows={pagination?.total_rows || 0}
                            rowsPerPage={pagination?.page_size || 50}
                            onPageChange={(p) => fetchRows(p, pagination?.page_size || 50)}
                            onRowsPerPageChange={(l) => fetchRows(1, l)}
                            isNextDisabled={isLoading}
                        />
                    </div>
                </>
            )}
        </div>
    );
};

export default ChartTable;