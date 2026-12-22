import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, AlertCircle, XCircle, Code2, Table2, ChevronLeft, ChevronRight } from 'lucide-react';
import type { WhyPlanStep, WhyFinding } from '../../types';
import { renderInlineMarkdown } from './MarkdownTable';

interface CitationStepPopupProps {
    stepId: string;
    plan: WhyPlanStep[];
    findings: WhyFinding[];
    onClose: () => void;
}

const PAGE_SIZE = 8;

const MiniTable = ({ rows }: { rows: any[] }) => {
    const [page, setPage] = useState(0);
    const totalPages = Math.ceil(rows.length / PAGE_SIZE);
    const start = page * PAGE_SIZE;
    const displayed = rows.slice(start, start + PAGE_SIZE);
    const headers = displayed.length > 0 ? Object.keys(displayed[0]) : [];

    return (
        <div className="rounded border border-default overflow-hidden">
            <div className="overflow-x-auto">
                <table className="text-xs w-full">
                    <thead>
                        <tr className="bg-secondary">
                            {headers.map(h => (
                                <th key={h} className="px-2 py-1.5 text-left font-semibold text-secondary whitespace-nowrap border-b border-default">
                                    {h}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {displayed.map((row, i) => (
                            <tr key={i} className={i % 2 === 0 ? 'bg-card' : 'bg-secondary'}>
                                {headers.map(h => (
                                    <td key={h} className="px-2 py-1.5 text-primary whitespace-nowrap border-b border-default last:border-b-0">
                                        {row[h] == null ? '—' : String(row[h])}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {totalPages > 1 && (
                <div className="flex items-center justify-between px-2 py-1.5 bg-secondary border-t border-default">
                    <span className="text-[10px] text-secondary">
                        {start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} of {rows.length} rows
                    </span>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => setPage(p => Math.max(0, p - 1))}
                            disabled={page === 0}
                            className="p-0.5 rounded hover:bg-hover disabled:opacity-30 transition-colors"
                        >
                            <ChevronLeft className="w-3 h-3 text-secondary" />
                        </button>
                        <span className="text-[10px] text-secondary px-1">{page + 1}/{totalPages}</span>
                        <button
                            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                            disabled={page === totalPages - 1}
                            className="p-0.5 rounded hover:bg-hover disabled:opacity-30 transition-colors"
                        >
                            <ChevronRight className="w-3 h-3 text-secondary" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

const StatusChip = ({ status }: { status: WhyPlanStep['status'] }) => {
    switch (status) {
        case 'done':
            return (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">
                    <CheckCircle2 className="w-3 h-3" /> Done
                </span>
            );
        case 'failed':
            return (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400">
                    <XCircle className="w-3 h-3" /> Failed
                </span>
            );
        case 'no_data':
            return (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400">
                    <AlertCircle className="w-3 h-3" /> No Data
                </span>
            );
        default:
            return null;
    }
};

const CitationStepPopup = ({ stepId, plan, findings, onClose }: CitationStepPopupProps) => {
    const overlayRef = useRef<HTMLDivElement>(null);
    const step = plan.find(s => s.id === stepId);
    const finding = findings.find(f => f.id === stepId);
    const [showSql, setShowSql] = useState(false);

    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', handleKey);
        return () => document.removeEventListener('keydown', handleKey);
    }, [onClose]);

    if (!step) return null;

    return createPortal(
        <div
            ref={overlayRef}
            className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
            style={{ backgroundColor: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)' }}
        >
            <div className="w-full sm:max-w-lg bg-card border border-default rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85vh] sm:max-h-[80vh] animate-in slide-in-from-bottom-4 duration-200">

                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-default flex-shrink-0">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-cogitx-purple px-2 py-1 bg-cogitx-purple/10 rounded">
                            {step.id}
                        </span>
                        <StatusChip status={step.status} />
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-lg hover:bg-hover transition-colors text-secondary hover:text-primary"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body — scrollable */}
                <div className="overflow-y-auto flex-1 px-4 py-4 space-y-4">

                    {/* Rationale */}
                    <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1">Why this step</p>
                        <p className="text-sm font-medium text-primary leading-relaxed">{step.rationale}</p>
                    </div>

                    {/* Question */}
                    {step.question && (
                        <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1">Query asked</p>
                            <p className="text-xs text-secondary italic leading-relaxed">{step.question}</p>
                        </div>
                    )}

                    {/* Insight */}
                    {finding?.insight && (
                        <div className="bg-cogitx-purple/8 border border-cogitx-purple/20 rounded-lg px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-cogitx-purple mb-1">Finding</p>
                            <p className="text-sm text-primary leading-relaxed">
                                {renderInlineMarkdown(finding.insight)}
                            </p>
                        </div>
                    )}

                    {/* Data table */}
                    {finding?.rows && finding.rows.length > 0 && (
                        <div>
                            <div className="flex items-center gap-1.5 mb-2">
                                <Table2 className="w-3.5 h-3.5 text-secondary" />
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary">Data</p>
                                <span className="text-[10px] text-secondary">({finding.rows.length} rows)</span>
                            </div>
                            <MiniTable rows={finding.rows} />
                        </div>
                    )}

                    {/* SQL toggle */}
                    {finding?.sql && (
                        <div>
                            <button
                                onClick={() => setShowSql(v => !v)}
                                className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-secondary hover:text-primary transition-colors"
                            >
                                <Code2 className="w-3.5 h-3.5" />
                                SQL {showSql ? '▲' : '▼'}
                            </button>
                            {showSql && (
                                <pre className="mt-2 text-[10px] leading-relaxed text-secondary bg-secondary rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all border border-default">
                                    {finding.sql}
                                </pre>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
};

export default CitationStepPopup;
