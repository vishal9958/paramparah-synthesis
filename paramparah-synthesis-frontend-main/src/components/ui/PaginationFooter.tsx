// src/components/PaginationFooter.tsx
import React from 'react';
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';

interface PaginationProps {
    currentPage: number;
    totalRows: number; // -1 if unknown
    rowsPerPage: number;
    onPageChange: (page: number) => void;
    onRowsPerPageChange: (rows: number) => void;
    isNextDisabled?: boolean;
}

const PaginationFooter: React.FC<PaginationProps> = ({
    currentPage,
    totalRows,
    rowsPerPage,
    onPageChange,
    onRowsPerPageChange,
    isNextDisabled
}) => {
    // Safety check for NaN
    const safePage = Number.isNaN(currentPage) || currentPage < 1 ? 1 : currentPage;
    const startRow = (safePage - 1) * rowsPerPage + 1;
    // If totalRows is -1 (unknown), we just show what we have calculated so far or "..."
    const endRow = totalRows === -1
        ? startRow + rowsPerPage - 1
        : Math.min(safePage * rowsPerPage, totalRows);

    return (
        <div className="px-4 py-3 border-t border-[var(--border-color)] bg-[var(--bg-card)] flex flex-col sm:flex-row items-center justify-between gap-4 select-none">

            {/* Left: Rows Per Page Selector */}
            {totalRows > 20 ? <div className="flex items-center gap-3 text-sm text-[var(--text-secondary)]">
                <span>Rows per page:</span>
                <div className="relative">
                    <select
                        value={rowsPerPage}
                        onChange={(e) => onRowsPerPageChange(Number(e.target.value))}
                        className="appearance-none bg-[var(--bg-input)] border border-[var(--border-color)] rounded px-3 py-1 pr-8 text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-cogitx-purple-500 cursor-pointer hover:bg-[var(--bg-hover)] transition-colors"
                    >
                        <option value={20}>20</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                    </select>
                    <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-secondary)]" />
                </div>
            </div> : <div className="text-sm text-[var(--text-secondary)]">
                Total: <span className="text-[var(--text-primary)] font-medium">{totalRows === -1 ? 'Many' : totalRows}</span> rows
            </div>}

            {/* Right: Navigation Controls */}
            <div className="flex items-center gap-4">
                <span className="text-sm text-[var(--text-secondary)]">
                    {startRow}-{totalRows === -1 ? '?' : endRow} of {totalRows === -1 ? 'many' : totalRows}
                </span>

                <div className="flex items-center gap-1">
                    <button
                        onClick={() => onPageChange(safePage - 1)}
                        disabled={safePage <= 1}
                        className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:cursor-not-allowed text-[var(--text-primary)] transition-colors"
                        title="Previous Page"
                    >
                        <ChevronLeft size={18} />
                    </button>
                    <button
                        onClick={() => onPageChange(safePage + 1)}
                        disabled={isNextDisabled || (totalRows !== -1 && endRow >= totalRows)}
                        className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:cursor-not-allowed text-[var(--text-primary)] transition-colors"
                        title="Next Page"
                    >
                        <ChevronRight size={18} />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default PaginationFooter;