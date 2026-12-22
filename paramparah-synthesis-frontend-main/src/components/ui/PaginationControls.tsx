import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

interface PaginationProps {
    currentPage: number;
    totalPages: number;
    pageSize: number;
    totalRows: number;
    onPageChange: (page: number) => void;
    onPageSizeChange: (size: number) => void;
}

const PaginationControls: React.FC<PaginationProps> = ({
    currentPage,
    totalPages,
    pageSize,
    totalRows,
    onPageChange,
    onPageSizeChange
}) => {
    return (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-2 py-3 border-t border-default bg-secondary/30">
            <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                    <span className="text-xs text-secondary font-medium">Rows per page:</span>
                    <select
                        value={pageSize}
                        onChange={(e) => onPageSizeChange(Number(e.target.value))}
                        className="bg-card border border-default text-primary text-xs rounded-md px-2 py-1 focus:outline-none focus:border-cogitx-purple"
                    >
                        {[10, 20, 30, 40, 50].map(size => (
                            <option key={size} value={size}>{size}</option>
                        ))}
                    </select>
                </div>
                <span className="text-xs text-secondary font-medium">
                    Total: <span className="text-primary font-bold">{totalRows}</span> rows
                </span>
            </div>

            <div className="flex items-center gap-2">
                <span className="text-xs text-secondary mr-2">
                    Page <span className="text-primary font-bold">{currentPage}</span> of {totalPages}
                </span>
                <div className="flex items-center gap-1">
                    <button
                        onClick={() => onPageChange(1)}
                        disabled={currentPage === 1}
                        className="p-1.5 rounded-md border border-default hover:bg-hover disabled:opacity-30 text-secondary"
                    >
                        <ChevronsLeft className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => onPageChange(currentPage - 1)}
                        disabled={currentPage === 1}
                        className="p-1.5 rounded-md border border-default hover:bg-hover disabled:opacity-30 text-secondary"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => onPageChange(currentPage + 1)}
                        disabled={currentPage === totalPages}
                        className="p-1.5 rounded-md border border-default hover:bg-hover disabled:opacity-30 text-secondary"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => onPageChange(totalPages)}
                        disabled={currentPage === totalPages}
                        className="p-1.5 rounded-md border border-default hover:bg-hover disabled:opacity-30 text-secondary"
                    >
                        <ChevronsRight className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default PaginationControls;