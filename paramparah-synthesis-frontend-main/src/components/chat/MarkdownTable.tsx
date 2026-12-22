import { useState, useMemo, useRef, useEffect, type JSX, type FC, memo } from "react";
import { Copy, Check, Search, ArrowUpDown, ArrowUp, ArrowDown, Download, Filter, X, Pin, Maximize2, Star, Sigma } from "lucide-react";
import { formatIndianNumber, parseIndianNumber } from "../../utils";
import { numberLocale } from "../../utils/numberFormat";

interface MarkdownTableProps {
    tableLines: string[];
}

const parseDateValue = (dateStr: string): number | null => {
    // Handle formats like "1 Nov 2024", "15 December 2023", etc.
    const monthMap: Record<string, number> = {
        'jan': 0, 'january': 0,
        'feb': 1, 'february': 1,
        'mar': 2, 'march': 2,
        'apr': 3, 'april': 3,
        'may': 4,
        'jun': 5, 'june': 5,
        'jul': 6, 'july': 6,
        'aug': 7, 'august': 7,
        'sep': 8, 'september': 8,
        'oct': 9, 'october': 9,
        'nov': 10, 'november': 10,
        'dec': 11, 'december': 11
    };

    const cleaned = dateStr.trim().toLowerCase();
    const parts = cleaned.split(/\s+/);

    if (parts.length !== 3) return null;

    const day = parseInt(parts[0]);
    const month = monthMap[parts[1]];
    const year = parseInt(parts[2]);

    if (isNaN(day) || month === undefined || isNaN(year)) {
        return null;
    }

    const date = new Date(year, month, day);
    return date.getTime();
};


export const renderInlineMarkdown = (
    text: string,
    onCitationClick?: (stepId: string) => void,
    onSourceCitationClick?: (citationId: string) => void,
) => {
    if (!text) return '';

    // Standard Markdown Replacements
    text = text.replace(/~~(.*?)~~/g, '<span class="text-primary line-through">$1</span>');
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong class="text-primary font-semibold">$1</strong>');
    text = text.replace(/__(.*?)__/g, '<strong class="text-primary font-semibold">$1</strong>');
    text = text.replace(/\*(.*?)\*/g, '<em class="text-primary italic">$1</em>');
    text = text.replace(/_(.*?)_/g, '<em class="text-primary italic">$1</em>');

    // 1. Literal Keywords (Keep these)
    const LITERAL_KEYWORDS = [
        'year', 'years', 'id', 'ids', 'code', 'codes', 'zip', 'zips',
        'no', 'number', 'numbers', 'ref', 'reference', 'fiscal',
        'pin', 'uid', 'sy', 'survey', 'khatha', 'katha'
    ];

    let lastContextWasProtected = false;

    // 2. ENHANCED LOGIC FOR BACKTICKS
    text = text.replace(/(\b\w+\b)?(\s*(?:,|and|&)?\s*)`([^`]+)`/g, (_match, prefix, separator, content) => {
        const lowerPrefix = prefix?.toLowerCase() || '';
        const rawContent = content.trim();
        const isNumericOnly = /^\d+$/.test(rawContent);

        if (prefix) {
            lastContextWasProtected = LITERAL_KEYWORDS.includes(lowerPrefix);
        } else if (separator && separator.trim().length > 5) {
            lastContextWasProtected = false;
        }

        const isProtected = (prefix && LITERAL_KEYWORDS.includes(lowerPrefix)) ||
            (!prefix && lastContextWasProtected && isNumericOnly);

        // --- BRANCH A: PROTECTED IDENTIFIERS ---
        if (isNumericOnly && isProtected) {
            return `${prefix || ''}${separator}<code class="bg-secondary text-cogitx-purple-600 dark:text-cogitx-purple-300 px-1.5 py-0.5 rounded text-sm font-mono">${content}</code>`;
        }

        // --- BRANCH B: METRICS FORMATTING ---
        let numericPart = rawContent;
        let explicitUnit: string | null = null;

        // Detect Units — keep $ in regex so legacy `$1234` inputs are still parsed,
        // but we will DISPLAY it as ₹ below (in Branch C)
        const unitSuffixMatch = rawContent.match(/^(.+?)\s*\(([^)]+)\)$/); // e.g., "2028 (Year)"
        const unitPrefixMatch = rawContent.match(/^([₹$])\s*(.+)$/);       // detect ₹ or $ prefix

        if (unitSuffixMatch) {
            numericPart = unitSuffixMatch[1].trim();
            explicitUnit = unitSuffixMatch[2];
        } else if (unitPrefixMatch) {
            explicitUnit = unitPrefixMatch[1];
            numericPart = unitPrefixMatch[2].trim();
        }

        // CRITICAL FIX: If the unit is "Year", treat it as an Identifier, NOT a Metric
        if (explicitUnit === 'Year' || explicitUnit === 'Years') {
            return `${prefix || ''}${separator}<code class="bg-secondary text-cogitx-purple-600 dark:text-cogitx-purple-300 px-1.5 py-0.5 rounded text-sm font-mono">${numericPart}</code>`;
        }

        // A bare four-digit whole number (a year, a code, a small count) is shown as written: abbreviating it would turn
        // the year 2026 into "2.03K". With a currency or % unit it is a value like any other and is formatted.
        if ((explicitUnit === null || explicitUnit === 'Units' || explicitUnit === 'Count') && /^\d{4}$/.test(numericPart)) {
            return `${prefix || ''}${separator}<code class="bg-secondary text-cogitx-purple-600 dark:text-cogitx-purple-300 px-1.5 py-0.5 rounded text-sm font-mono">${numericPart}</code>`;
        }

        // If NO unit found, return raw (e.g., PIN Codes)
        // if (!explicitUnit) {
        //     return `${prefix || ''}${separator}<code class="bg-secondary text-cogitx-purple-600 dark:text-cogitx-purple-300 px-1.5 py-0.5 rounded text-sm font-mono">${content}</code>`;
        // }

        const numValue = parseIndianNumber(numericPart);

        if (numValue === null) {
            return `${prefix || ''}${separator}<code class="text-black dark:text-white font-bold md:bg-secondary md:text-cogitx-purple-600 dark:md:text-cogitx-purple-300 md:px-1.5 md:py-0.5 md:rounded md:text-sm md:font-mono md:cursor-help md:inline-block">${content}</code>`;
        }

        // --- BRANCH C: UNIT PLACEMENT LOGIC ---
        // All currency variants (INR, Rs, ₹, $, USD, EUR, ₹) are normalised to ₹
        const PREFIX_UNITS = ['INR', 'Rs', '₹', '$', 'USD', 'EUR', '₹'];
        let formattedNumber: string;
        let displayUnit = '';
        let isPrefix = false;

        if (explicitUnit === '%' || explicitUnit === 'Percentage') {
            formattedNumber = numValue.toFixed(2);
            displayUnit = '%';
            isPrefix = false;
        } else {
            // In the user's chosen format (Settings > Large numbers), like the charts and tables.
            formattedNumber = formatIndianNumber(numValue, {
                decimalPlaces: 2
            });

            if (explicitUnit) {
                if (PREFIX_UNITS.includes(explicitUnit)) {
                    // ✅ ALL currency variants → ₹  (INR, Rs, $, USD, EUR, ₹ all become ₹)
                    displayUnit = '₹ ';
                    isPrefix = true;
                } else if (explicitUnit === 'Units' || explicitUnit === 'Count') {
                    displayUnit = '';
                    isPrefix = false;
                } else {
                    displayUnit = ` ${explicitUnit}`;
                    isPrefix = false;
                }
            }
        }

        const finalDisplay = isPrefix ? `${displayUnit}${formattedNumber}` : `${formattedNumber}${displayUnit}`;
        const rawFormatted = numValue.toLocaleString(numberLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        const tooltipTitle = isPrefix ? `${displayUnit.trim()} ${rawFormatted}` : `${rawFormatted} ${displayUnit.trim()}`;

        return `${prefix || ''}${separator}<code class="text-black dark:text-white font-bold md:bg-secondary md:text-cogitx-purple-600 dark:md:text-cogitx-purple-300 md:px-1.5 md:py-0.5 md:rounded md:text-sm md:font-mono md:cursor-help md:inline-block" title="Value: ${tooltipTitle}">${finalDisplay}</code>`;
    });

    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" class="text-cogitx-purple-600 hover:opacity-80 underline" target="_blank" rel="noopener noreferrer">$1</a>');
    text = text.replace(/==(.*?)==/g, '<mark class="bg-cogitx-purple-200 dark:bg-cogitx-purple-800 text-primary px-1 rounded">$1</mark>');

    // If no citation handler, render as before
    if (!onCitationClick && !onSourceCitationClick) {
        return <span dangerouslySetInnerHTML={{ __html: text }} />;
    }

    // Split on [s1], [C1], [s1, s5], [C1, C2] etc. and render citation badges.
    // "s"-prefixed ids are why-mode reasoning-step citations; "C"-prefixed ids are
    // document citations from the new structured/unstructured source routing feature.
    const citationPattern = /\[((?:s\d+|C\d+)(?:[,\s]+(?:s\d+|C\d+))*)\]/g;
    const parts: (string | JSX.Element)[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = citationPattern.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parts.push(
                <span key={`txt-${lastIndex}`} dangerouslySetInnerHTML={{ __html: text.slice(lastIndex, match.index) }} />
            );
        }
        // Split "s1, s5" → ["s1", "s5"]
        const ids = match[1].split(/[,\s]+/).filter(Boolean);
        parts.push(
            <span key={`cite-group-${match.index}`} className="inline-flex items-center gap-0.5 mx-0.5">
                {ids.map((id) => {
                    const isSourceCitation = id.startsWith('C');
                    if (isSourceCitation && !onSourceCitationClick) return null;
                    if (!isSourceCitation && !onCitationClick) return null;
                    return (
                        <button
                            key={id}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (isSourceCitation) onSourceCitationClick!(id);
                                else onCitationClick!(id);
                            }}
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer align-baseline ${
                                isSourceCitation
                                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 hover:bg-blue-500/25'
                                    : 'bg-cogitx-purple/15 text-cogitx-purple border-cogitx-purple/30 hover:bg-cogitx-purple/25'
                            }`}
                            title={isSourceCitation ? `View source ${id}` : `View evidence for ${id}`}
                        >
                            {id}
                        </button>
                    );
                })}
            </span>
        );
        lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
        parts.push(
            <span key={`txt-${lastIndex}`} dangerouslySetInnerHTML={{ __html: text.slice(lastIndex) }} />
        );
    }

    return <>{parts}</>;
};

// Helper component for Tables with enhanced interactivity
const MarkdownTable: FC<MarkdownTableProps> = memo(({ tableLines }) => {
    const [copied, setCopied] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [sortConfig, setSortConfig] = useState<{ column: number; direction: 'asc' | 'desc' } | null>(null);
    const [columnFilters, setColumnFilters] = useState<Record<number, string>>({});
    const [showFilters, setShowFilters] = useState(false);
    const [pinnedRows, setPinnedRows] = useState<Set<string>>(new Set());
    const [highlightedCells, setHighlightedCells] = useState<Set<string>>(new Set());
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [showAbsoluteNumbers, setShowAbsoluteNumbers] = useState(false);
    const tableRef = useRef<HTMLDivElement>(null);
    const [isStreamComplete, setIsStreamComplete] = useState(false);

    const rows = useMemo(() =>
        tableLines.map(line =>
            line.slice(1, -1).split('|').map(cell => cell.trim())
        ), [tableLines]);

    if (tableLines.length < 2) {
        return null;
    }

    const headers = rows[0];
    const dataRows = rows.slice(2);

    const currencyColumns = useMemo(() => {
        return headers.map(header => (
            header.includes('$') ||
            header.toLowerCase().includes('inr') ||
            header.toLowerCase().includes('rupee') ||
            header.toLowerCase().includes('revenue') ||
            header.toLowerCase().includes('amount')
        ));
    }, [headers]);

    const percentageColumns = useMemo(() => {
        return headers.map(header =>
            header.includes('%') ||
            header.toLowerCase().includes('percentage')
        );
    }, [headers]);

    const idCodeColumns = useMemo(() => {
        return headers.map(header => {
            const lowerHeader = header.toLowerCase();
            return lowerHeader.endsWith('id') ||
                lowerHeader.endsWith('code') ||
                lowerHeader.includes(' id') ||
                lowerHeader.includes(' code') ||
                lowerHeader.includes('_id') ||
                lowerHeader.includes('_code') ||
                lowerHeader.includes('year');
        });
    }, [headers]);

    const isVerticalTable = useMemo(() => {
        if (headers.length !== 2) return false;
        const firstHeader = headers[0].toLowerCase();
        return firstHeader.includes('metric') ||
            firstHeader.includes('attribute') ||
            firstHeader.includes('parameter') ||
            firstHeader.includes('field');
    }, [headers]);

    // UPDATE FUNCTION SIGNATURE - add rowData parameter
    const normalizeCellValue = (cell: string, columnIndex: number, isTotal = false, rowData?: string[]): string | JSX.Element => {
        if (!cell || cell.trim() === '') return cell;
        if (cell === '-') return cell;

        const isQuoted = cell.trim().startsWith('`') && cell.trim().endsWith('`');
        const cleaned = cell.replace(/`/g, '').trim();

        const unitMatch = cleaned.match(/^(.+?)\s*\(([₹$%])\)$/);
        let numericPart: string;
        let explicitUnit: string | null = null;

        if (unitMatch) {
            numericPart = unitMatch[1].trim();
            explicitUnit = unitMatch[2];
        } else {
            numericPart = cleaned;
        }

        const numValue = parseIndianNumber(numericPart);

        if (numValue === null) {
            if (isQuoted) {
                return (
                    <code className="bg-gray-100 dark:bg-gray-800 text-cogitx-purple-600 dark:text-cogitx-purple-300 px-1.5 py-0.5 rounded text-sm font-mono">
                        {cleaned}
                    </code>
                );
            }
            return cell;
        }

        const shouldSkipFormatting = idCodeColumns[columnIndex] || (isVerticalTable && columnIndex === 0);

        // UPDATED: Check if column is a count column
        const countKeywords = ['admit', 'seat', 'show', 'unit', 'item', 'capacity', 'transactions'];
        let isCountColumn = false;

        if (isVerticalTable && columnIndex === 1 && rowData && rowData[0]) {
            // For vertical tables (Metric/Value format), check the metric name from first column
            const metricName = rowData[0].replace(/`/g, '')?.toLowerCase();
            isCountColumn = countKeywords.some(keyword => metricName?.includes(keyword));
        } else {
            // For regular tables, check the column header
            const columnName = headers[columnIndex]?.toLowerCase();
            isCountColumn = countKeywords.some(keyword => columnName?.includes(keyword));
        }

        let isCurrency = false;
        let isPercentage = false;

        if (explicitUnit === '$') {
            isCurrency = true;
        } else if (explicitUnit === '%') {
            isPercentage = true;
        } else {
            isCurrency = currencyColumns[columnIndex];
            isPercentage = percentageColumns[columnIndex];
        }

        let formattedDisplay: string;

        if (shouldSkipFormatting) {
            formattedDisplay = numValue.toString();
        } else if (showAbsoluteNumbers) {
            const absValue = Math.abs(numValue);
            let formatted: string;

            if (isCountColumn) {
                formatted = Math.round(numValue).toLocaleString('en-IN');
            } else {
                formatted = absValue < 1000
                    ? absValue.toFixed(2)
                    : numValue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            }

            formattedDisplay = isCurrency ? `$${formatted}` : isPercentage ? `${formatted}%` : formatted;
        } else {
            if (isPercentage) {
                formattedDisplay = `${numValue.toFixed(2)}%`;
            } else {
                const formatted = formatIndianNumber(numValue, {
                    useIndianFormat: false,
                    decimalPlaces: 2,
                    showCurrency: false
                });
                formattedDisplay = isCurrency ? `$${formatted}` : formatted;
            }
        }

        if (isQuoted && !isTotal) {
            return (
                <code className="bg-gray-100 dark:bg-gray-800 text-cogitx-purple-600 dark:text-cogitx-purple-300 px-1.5 py-0.5 rounded text-sm font-mono">
                    {formattedDisplay}
                </code>
            );
        }

        return formattedDisplay;
    };



    useEffect(() => {
        const hasSeparator = tableLines.length > 1 && tableLines[1].includes('---');
        const hasMinimumRows = tableLines.length >= 3;

        if (hasSeparator && hasMinimumRows && !isStreamComplete) {
            const timer = setTimeout(() => {
                setIsStreamComplete(true);
            }, 500);
            return () => clearTimeout(timer);
        }
    }, [tableLines, isStreamComplete]);

    const filteredDataRows = useMemo(() => {
        let filtered = dataRows;

        if (searchQuery) {
            filtered = filtered.filter(row =>
                row.some(cell =>
                    cell.toLowerCase().includes(searchQuery.toLowerCase())
                )
            );
        }

        Object.entries(columnFilters).forEach(([colIndex, filterValue]) => {
            if (filterValue) {
                filtered = filtered.filter(row =>
                    row[parseInt(colIndex)]?.toLowerCase().includes(filterValue.toLowerCase())
                );
            }
        });

        return filtered;
    }, [dataRows, searchQuery, columnFilters]);

    const sortedDataRows = useMemo(() => {
        if (!sortConfig) {
            return filteredDataRows;
        }

        return [...filteredDataRows].sort((a, b) => {
            const aVal = a[sortConfig.column];
            const bVal = b[sortConfig.column];

            const cleanA = aVal.replace(/`/g, '').trim();
            const cleanB = bVal.replace(/`/g, '').trim();

            // Try parsing as date first
            const aDate = parseDateValue(cleanA);
            const bDate = parseDateValue(cleanB);

            if (aDate !== null && bDate !== null) {
                return sortConfig.direction === 'asc' ? aDate - bDate : bDate - aDate;
            }

            const extractNumeric = (val: string) => {
                const match = val.match(/^(.+?)\s*\(([₹$%])\)$/);
                return match ? match[1].trim() : val;
            };

            const numericA = extractNumeric(cleanA);
            const numericB = extractNumeric(cleanB);

            const aNum = parseIndianNumber(numericA);
            const bNum = parseIndianNumber(numericB);

            if (aNum !== null && bNum !== null) {
                return sortConfig.direction === 'asc' ? aNum - bNum : bNum - aNum;
            }

            return sortConfig.direction === 'asc'
                ? cleanA.localeCompare(cleanB)
                : cleanB.localeCompare(cleanA);
        });
    }, [filteredDataRows, sortConfig]);

    const { pinnedData, unpinnedData } = useMemo(() => {
        const pinned: string[][] = [];
        const unpinned: string[][] = [];

        sortedDataRows.forEach((row) => {
            // Create a unique identifier for each row based on its content
            const rowId = row.join('|');
            if (pinnedRows.has(rowId)) {
                pinned.push(row);
            } else {
                unpinned.push(row);
            }
        });

        return { pinnedData: pinned, unpinnedData: unpinned };
    }, [sortedDataRows, pinnedRows]);

    const handleSort = (columnIndex: number) => {
        setSortConfig(current => {
            if (current?.column === columnIndex) {
                if (current.direction === 'asc') {
                    return { column: columnIndex, direction: 'desc' };
                } else {
                    return null;
                }
            }
            return { column: columnIndex, direction: 'asc' };
        });
    };

    const togglePinRow = (row: string[]) => {
        const rowId = row.join('|');
        setPinnedRows(prev => {
            const newSet = new Set(prev);
            if (newSet.has(rowId)) {
                newSet.delete(rowId);
            } else {
                newSet.add(rowId);
            }
            return newSet;
        });
    };

    const toggleCellHighlight = (row: string[], cellIndex: number) => {
        const rowId = row.join('|');
        const key = `${rowId}-${cellIndex}`;
        setHighlightedCells(prev => {
            const newSet = new Set(prev);
            if (newSet.has(key)) {
                newSet.delete(key);
            } else {
                newSet.add(key);
            }
            return newSet;
        });
    };

    const copyTableData = async () => {
        const allRows = [headers, ...dataRows];
        const tsvText = allRows.map(row =>
            row.map(cell => {
                // Remove backticks and clean the cell value
                let cleanedCell = cell.replace(/`/g, '').trim();
                // Remove currency symbols and unit indicators in parentheses
                cleanedCell = cleanedCell.replace(/\s*\([₹$%]\)\s*/g, '');
                cleanedCell = cleanedCell.replace(/^[₹$%]\s*/g, '');
                return cleanedCell;
            }).join('\t')
        ).join('\n');

        try {
            await navigator.clipboard.writeText(tsvText);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error('Failed to copy table as TSV:', err);
        }
    };

    const exportToCSV = () => {
        const allRows = [headers, ...sortedDataRows];
        const csvContent = allRows.map(row =>
            row.map(cell => {
                let cleanedCell = cell.replace(/`/g, '').replace(/₹/g, '').trim();
                cleanedCell = cleanedCell.replace(/\s*\([₹$%]\s]*\)\s*/g, '');
                const escaped = cleanedCell.replace(/"/g, '""');
                return /[",\n]/.test(cleanedCell) ? `"${escaped}"` : escaped;
            }).join(',')
        ).join('\n');

        const BOM = '\uFEFF';
        const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', `table-export-${Date.now()}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const toggleFullscreen = () => {
        setIsFullscreen(!isFullscreen);
    };

    const clearAllFilters = () => {
        setSearchQuery("");
        setColumnFilters({});
        setSortConfig(null);
    };

    const hasActiveFilters = searchQuery || Object.keys(columnFilters).length > 0 || sortConfig;

    const containerClass = isFullscreen
        ? "fixed inset-0 z-50 bg-white dark:bg-gray-900 p-6 overflow-auto group shadow-xl border border-1"
        : "my-4 group";


    return (
        <div className={containerClass} ref={tableRef}>

            <div className="mb-3 space-y-2">
                <div className="flex gap-2 flex-wrap">
                    <div className="relative flex-1 min-w-[200px]">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search all columns..."
                            className="w-full pl-9 pr-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-md text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                        />
                    </div>
                    <button
                        onClick={() => setShowAbsoluteNumbers(!showAbsoluteNumbers)}
                        className={`cursor-pointer px-3 py-2 rounded-md text-sm font-medium transition-colors flex items-center gap-1.5 ${showAbsoluteNumbers
                            ? 'bg-cogitx-purple-600 text-white'
                            : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
                            }`}
                        title={showAbsoluteNumbers ? "Show formatted numbers (Cr, L, K)" : "Show absolute numbers"}
                    >
                        <Sigma className="w-4 h-4" />
                        <span className="text-xs font-bold">{showAbsoluteNumbers ? 'Full' : 'Short'}</span>
                    </button>
                    <button
                        onClick={() => setShowFilters(!showFilters)}
                        className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${showFilters
                            ? 'bg-cogitx-purple-600 text-white'
                            : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
                            }`}
                        title="Toggle column filters"
                    >
                        <Filter className="w-4 h-4" />
                    </button>
                    {hasActiveFilters && (
                        <button
                            onClick={clearAllFilters}
                            className="px-3 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600 rounded-md text-sm font-medium transition-colors"
                            title="Clear all filters"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                    <button
                        onClick={toggleFullscreen}
                        className="px-3 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600 rounded-md text-sm font-medium transition-colors"
                        title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                    >
                        <Maximize2 className="w-4 h-4" />
                    </button>
                </div>

                {showFilters && (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 p-3 bg-gray-50 dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700">
                        {headers.map((header, idx) => (
                            <div key={idx} className="relative">
                                <input
                                    type="text"
                                    value={columnFilters[idx] || ""}
                                    onChange={(e) => setColumnFilters(prev => ({
                                        ...prev,
                                        [idx]: e.target.value
                                    }))}
                                    placeholder={`Filter ${header}...`}
                                    className="w-full px-3 py-1.5 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded text-xs text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-cogitx-purple-500"
                                />
                                {columnFilters[idx] && (
                                    <button
                                        onClick={() => setColumnFilters(prev => {
                                            const newFilters = { ...prev };
                                            delete newFilters[idx];
                                            return newFilters;
                                        })}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                <div className="flex items-center justify-between text-xs text-gray-600 dark:text-gray-400">
                    <div className="flex items-center gap-3">
                        <span>
                            Showing {sortedDataRows.length} of {dataRows.length} rows
                            {hasActiveFilters && " (filtered)"}
                        </span>
                        {pinnedRows.size > 0 && (
                            <span className="flex items-center gap-1 text-cogitx-purple-600">
                                <Pin className="w-3 h-3" />
                                {pinnedRows.size} pinned
                            </span>
                        )}
                        {highlightedCells.size > 0 && (
                            <span className="flex items-center gap-1 text-cogitx-purple-600">
                                <Star className="w-3 h-3" />
                                {highlightedCells.size} highlighted
                            </span>
                        )}
                    </div>
                    <div className="flex gap-1">
                        <button
                            onClick={copyTableData}
                            className="px-2 py-1 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-xs transition-colors flex items-center gap-1 border border-gray-300 dark:border-gray-600"
                            title="Copy as TSV"
                        >
                            {copied ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
                            <span>TSV</span>
                        </button>
                        <button
                            onClick={exportToCSV}
                            className="px-2 py-1 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-xs transition-colors flex items-center gap-1 border border-gray-300 dark:border-gray-600"
                            title="Export as CSV"
                        >
                            <Download className="w-3 h-3" />
                            <span>CSV</span>
                        </button>
                    </div>
                </div>
            </div>

            <div className="overflow-x-auto relative border border-gray-200 dark:border-gray-700 rounded-lg shadow-sm max-w-full scrollbar-cogitx-thin">
                <table className="w-full border-collapse">
                    <thead className="bg-gradient-to-r from-cogitx-purple-50 to-cogitx-purple-100 dark:from-cogitx-purple-900/30 dark:to-cogitx-purple-900/30 sticky top-0 z-10">
                        <tr>
                            <th className="px-4 py-3 text-left text-sm font-semibold text-gray-900 dark:text-gray-100 border-b border-gray-300 dark:border-gray-600 whitespace-nowrap">
                                <Pin className="w-4 h-4 text-gray-400" />
                            </th>
                            {headers.map((header, idx) => (
                                <th
                                    key={idx}
                                    onClick={() => handleSort(idx)}
                                    className={`px-4 py-3 text-left text-sm font-semibold text-gray-900 dark:text-gray-100 border-b border-gray-300 dark:border-gray-600 cursor-pointer hover:bg-cogitx-purple-100 dark:hover:bg-cogitx-purple-900/40 transition-colors select-none group/header whitespace-nowrap ${idx === 0 ? 'min-w-[200px]' : 'min-w-[120px]'}`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span>{renderInlineMarkdown(header)}</span>
                                        <span className="opacity-0 group-hover/header:opacity-100 transition-opacity">
                                            {sortConfig?.column === idx ? (
                                                sortConfig.direction === 'asc' ? (
                                                    <ArrowUp className="w-3.5 h-3.5 text-cogitx-purple-600" />
                                                ) : (
                                                    <ArrowDown className="w-3.5 h-3.5 text-cogitx-purple-600" />
                                                )
                                            ) : (
                                                <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                                            )}
                                        </span>
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>


                        {pinnedData.map((row, rowIdx) => {
                            const originalIndex = sortedDataRows.findIndex(r => r === row);
                            const firstCell = row[0].trim();
                            const otherCells = row.slice(1);

                            const isFullWidthHeader = firstCell.match(/^\*\*.+\*\*$/) &&
                                otherCells.every(cell => !cell || cell.trim() === '');

                            const isInlineHeader = firstCell.match(/^\*\*.+\*\*$/) &&
                                otherCells.some(cell => cell && cell.trim() !== '');

                            const isSectionHeader = isFullWidthHeader || isInlineHeader;

                            if (isSectionHeader) {
                                if (isFullWidthHeader) {
                                    return (
                                        <tr key={`section-${rowIdx}`} className="bg-gradient-to-r from-cogitx-purple-100 to-cogitx-purple-50 dark:from-cogitx-purple-900/40 dark:to-cogitx-purple-900/20 border-t-2 border-b-2 border-cogitx-purple-300 dark:border-cogitx-purple-700">
                                            <td colSpan={headers.length + 1} className="px-4 py-3 text-sm font-bold text-gray-900 dark:text-gray-100">
                                                {renderInlineMarkdown(firstCell)}
                                            </td>
                                        </tr>
                                    );
                                } else {
                                    return (
                                        <tr key={`section-${rowIdx}`} className="bg-gradient-to-r from-cogitx-purple-100 to-cogitx-purple-50 dark:from-cogitx-purple-900/40 dark:to-cogitx-purple-900/20 border-t-2 border-cogitx-purple-300 dark:border-cogitx-purple-700">
                                            <td className="px-3 py-3 text-center">
                                                <button className="text-gray-400" disabled>
                                                    <Pin className="w-4 h-4" />
                                                </button>
                                            </td>
                                            {row.map((cell, cellIdx) => (
                                                <td key={cellIdx} className="px-4 py-3 text-sm font-bold text-gray-900 dark:text-gray-100">
                                                    {normalizeCellValue(cell, cellIdx, false, row)}
                                                </td>
                                            ))}
                                        </tr>
                                    );
                                }
                            }
                            return (
                                <tr
                                    key={`pinned-${rowIdx}`}
                                    className="border-b border-gray-200 dark:border-gray-700 bg-cogitx-purple-50 dark:bg-cogitx-purple-900/20 hover:bg-cogitx-purple-100 dark:hover:bg-cogitx-purple-900/30 transition-colors"
                                >
                                    <td className="px-3 py-3 text-center">
                                        <button
                                            onClick={() => togglePinRow(row)}
                                            className="text-cogitx-purple-600 hover:text-cogitx-purple-800 dark:text-cogitx-purple-400 dark:hover:text-cogitx-purple-300"
                                            title="Unpin row"
                                        >
                                            <Pin className="w-4 h-4 fill-current" />
                                        </button>
                                    </td>
                                    {row.map((cell, cellIdx) => {
                                        const cellKey = `${originalIndex}-${cellIdx}`;
                                        const isHighlighted = highlightedCells.has(cellKey);
                                        return (
                                            <td
                                                key={cellIdx}
                                                onClick={() => toggleCellHighlight(row, cellIdx)}
                                                className={`px-4 py-3 text-sm text-gray-900 dark:text-gray-100 cursor-pointer ${cellIdx === 0 ? 'whitespace-normal min-w-[150px]' : 'whitespace-nowrap'} ${isHighlighted ? 'bg-cogitx-purple-200 dark:bg-cogitx-purple-800' : ''}`}
                                                title="Click to highlight"
                                            >
                                                {normalizeCellValue(cell, cellIdx, false, row)}
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}

                        {unpinnedData.length > 0 ? (
                            unpinnedData.map((row, rowIdx) => {
                                const firstCell = row[0].trim();
                                const otherCells = row.slice(1);

                                const isFullWidthHeader = firstCell.match(/^\*\*.+\*\*$/) &&
                                    otherCells.every(cell => !cell || cell.trim() === '');

                                const isInlineHeader = firstCell.match(/^\*\*.+\*\*$/) &&
                                    otherCells.some(cell => cell && cell.trim() !== '');

                                const isSectionHeader = isFullWidthHeader || isInlineHeader;

                                if (isSectionHeader) {
                                    if (isFullWidthHeader) {
                                        return (
                                            <tr key={`section-${rowIdx}`} className="bg-gradient-to-r from-cogitx-purple-100 to-cogitx-purple-50 dark:from-cogitx-purple-900/40 dark:to-cogitx-purple-900/20 border-t-2 border-b-2 border-cogitx-purple-300 dark:border-cogitx-purple-700">
                                                <td colSpan={headers.length + 1} className="px-4 py-3 text-sm font-bold text-gray-900 dark:text-gray-100">
                                                    {renderInlineMarkdown(firstCell)}
                                                </td>
                                            </tr>
                                        );
                                    } else {
                                        return (
                                            <tr key={`section-${rowIdx}`} className="bg-gradient-to-r from-cogitx-purple-100 to-cogitx-purple-50 dark:from-cogitx-purple-900/40 dark:to-cogitx-purple-900/20 border-t-2 border-cogitx-purple-300 dark:border-cogitx-purple-700">
                                                <td className="px-3 py-3 text-center">
                                                    <button className="text-gray-400" disabled>
                                                        <Pin className="w-4 h-4" />
                                                    </button>
                                                </td>
                                                {row.map((cell, cellIdx) => (
                                                    <td key={cellIdx} className="px-4 py-3 text-sm font-bold text-gray-900 dark:text-gray-100">
                                                        {normalizeCellValue(cell, cellIdx, false, row)}
                                                    </td>
                                                ))}
                                            </tr>
                                        );
                                    }
                                }
                                return (
                                    <tr
                                        key={rowIdx}
                                        className="border-b border-gray-200 dark:border-gray-700 last:border-b-0 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
                                    >
                                        <td className="px-3 py-3 text-center">
                                            <button
                                                onClick={() => togglePinRow(row)}
                                                className="text-gray-400 hover:text-cogitx-purple-600 dark:hover:text-cogitx-purple-400"
                                                title="Pin row"
                                            >
                                                <Pin className="w-4 h-4" />
                                            </button>
                                        </td>
                                        {row.map((cell, cellIdx) => {
                                            const rowId = row.join('|');
                                            const cellKey = `${rowId}-${cellIdx}`;
                                            const isHighlighted = highlightedCells.has(cellKey);
                                            return (
                                                <td
                                                    key={cellIdx}
                                                    onClick={() => toggleCellHighlight(row, cellIdx)}
                                                    className={`px-4 py-3 text-sm text-gray-900 dark:text-gray-100 cursor-pointer ${cellIdx === 0 ? 'whitespace-normal min-w-[150px]' : 'whitespace-nowrap'} ${isHighlighted ? 'bg-cogitx-purple-200 dark:bg-cogitx-purple-800' : ''}`}
                                                    title="Click to highlight"
                                                >
                                                    {normalizeCellValue(cell, cellIdx, false, row)}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })
                        ) : (
                            <tr>
                                <td colSpan={headers.length + 1} className="text-center px-4 py-8 text-sm text-gray-500 dark:text-gray-400">
                                    {searchQuery || Object.keys(columnFilters).length > 0
                                        ? "No results found matching your filters."
                                        : "Loading..."}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
});

export default MarkdownTable;