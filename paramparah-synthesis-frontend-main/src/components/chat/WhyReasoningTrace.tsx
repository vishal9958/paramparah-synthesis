import { useState, useEffect, useRef } from 'react';
import {
    ChevronDown, ChevronUp, CheckCircle2, Clock, AlertCircle, XCircle,
    Code2, Table2, ChevronLeft, ChevronRight, Brain,
} from 'lucide-react';
import type { WhyPlanStep, WhyFinding } from '../../types';
import { renderInlineMarkdown } from './MarkdownTable';

interface WhyReasoningTraceProps {
    plan: WhyPlanStep[];
    findings: WhyFinding[];
    isStreaming: boolean;
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onStepRef?: (id: string, el: HTMLElement | null) => void;
    autoCollapse?: boolean;
}

// ── MiniTable ────────────────────────────────────────────────────────────────
const PAGE_SIZE = 8;

const MiniTable = ({ rows }: { rows: any[] }) => {
    const [page, setPage] = useState(0);
    const totalPages = Math.ceil(rows.length / PAGE_SIZE);
    const start = page * PAGE_SIZE;
    const displayed = rows.slice(start, start + PAGE_SIZE);
    const headers = displayed.length > 0 ? Object.keys(displayed[0]) : [];

    return (
        <div className="rounded-lg border border-default overflow-hidden">
            <div className="overflow-x-auto">
                <table className="text-xs w-full">
                    <thead>
                        <tr className="bg-secondary">
                            {headers.map(h => (
                                <th key={h} className="px-3 py-2 text-left font-semibold text-secondary whitespace-nowrap border-b border-default">
                                    {h}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {displayed.map((row, i) => (
                            <tr key={i} className={`${i % 2 === 0 ? 'bg-card' : 'bg-secondary'} hover:bg-hover transition-colors`}>
                                {headers.map(h => (
                                    <td key={h} className="px-3 py-2 text-primary whitespace-nowrap border-b border-default last:border-b-0 text-[11px]">
                                        {row[h] == null ? <span className="text-secondary">—</span> : String(row[h])}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {totalPages > 1 && (
                <div className="flex items-center justify-between px-3 py-2 bg-secondary border-t border-default">
                    <span className="text-[10px] text-secondary font-medium">
                        {start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} <span className="opacity-60">of</span> {rows.length} rows
                    </span>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => setPage(p => Math.max(0, p - 1))}
                            disabled={page === 0}
                            className="p-1 rounded-md hover:bg-hover disabled:opacity-30 transition-colors border border-default"
                        >
                            <ChevronLeft className="w-3 h-3 text-secondary" />
                        </button>
                        <span className="text-[10px] text-secondary px-2 font-medium">{page + 1} / {totalPages}</span>
                        <button
                            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                            disabled={page === totalPages - 1}
                            className="p-1 rounded-md hover:bg-hover disabled:opacity-30 transition-colors border border-default"
                        >
                            <ChevronRight className="w-3 h-3 text-secondary" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

// ── Status icon ───────────────────────────────────────────────────────────────
const StatusIcon = ({ status }: { status: WhyPlanStep['status'] }) => {
    switch (status) {
        case 'done': return <CheckCircle2 className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />;
        case 'failed': return <XCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />;
        case 'no_data': return <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />;
        default: return <Clock className="w-3.5 h-3.5 text-secondary flex-shrink-0 animate-pulse" />;
    }
};

// ── StepRow ───────────────────────────────────────────────────────────────────
const StepRow = ({
    step,
    finding,
    isLast,
    onRef,
}: {
    step: WhyPlanStep;
    finding?: WhyFinding;
    isLast: boolean;
    onRef?: (el: HTMLElement | null) => void;
}) => {
    const [expanded, setExpanded] = useState(false);
    const [sqlOpen, setSqlOpen] = useState(false);

    const canExpand = step.status === 'done' && finding &&
        (finding.sql || (finding.rows && finding.rows.length > 0));
    const isPending = step.status === 'pending';

    return (
        <div
            ref={onRef}
            id={`why-step-${step.id}`}
            className={!isLast ? 'border-b border-default' : ''}
        >
            {/* Main row */}
            <div
                className={`flex items-start gap-2 px-4 py-3 ${canExpand ? 'cursor-pointer hover:bg-hover' : ''} transition-colors ${isPending ? 'opacity-55' : ''}`}
                onClick={() => canExpand && setExpanded(p => !p)}
            >
                {/* Status icon */}
                <div className="mt-0.5 flex-shrink-0">
                    <StatusIcon status={step.status} />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                    {/* Label row: step id + rationale */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-widest text-cogitx-purple bg-cogitx-purple/10 px-1.5 py-0.5 rounded flex-shrink-0">
                            {step.id}
                        </span>
                        <span className="text-[11px] text-secondary leading-snug">
                            {step.rationale}
                        </span>
                    </div>

                    {/* Insight — primary content */}
                    {finding?.insight && !isPending && (
                        <p className="mt-1.5 text-sm font-medium text-primary leading-relaxed">
                            {renderInlineMarkdown(finding.insight)}
                        </p>
                    )}
                </div>

                {/* Expand chevron */}
                {canExpand && (
                    <div className="flex-shrink-0 mt-0.5">
                        {expanded
                            ? <ChevronUp className="w-3.5 h-3.5 text-secondary" />
                            : <ChevronDown className="w-3.5 h-3.5 text-secondary" />
                        }
                    </div>
                )}
            </div>

            {/* Expanded detail: data + sql */}
            {expanded && finding && (
                <div className="bg-secondary px-4 py-3 space-y-3 border-t border-default">
                    {finding.rows && finding.rows.length > 0 && (
                        <div>
                            <div className="flex items-center gap-1.5 mb-2">
                                <Table2 className="w-3.5 h-3.5 text-secondary" />
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-secondary">Data</span>
                            </div>
                            <MiniTable rows={finding.rows} />
                        </div>
                    )}

                    {finding.sql && (
                        <div>
                            <button
                                onClick={(e) => { e.stopPropagation(); setSqlOpen(v => !v); }}
                                className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-secondary hover:text-primary transition-colors py-0.5"
                            >
                                <Code2 className="w-3.5 h-3.5" />
                                SQL Query
                                {sqlOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                            {sqlOpen && (
                                <pre className="mt-2 text-[10px] leading-relaxed text-secondary bg-card rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all border border-default">
                                    {finding.sql}
                                </pre>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// ── WhyReasoningTrace ─────────────────────────────────────────────────────────
const WhyReasoningTrace = ({ plan, findings, isStreaming, isOpen, onOpenChange, onStepRef, autoCollapse = false }: WhyReasoningTraceProps) => {
    const hasAutoCollapsed = useRef(false);

    useEffect(() => {
        if (!isStreaming && !hasAutoCollapsed.current && plan.length > 0 && autoCollapse) {
            hasAutoCollapsed.current = true;
            onOpenChange(false);
        }
    }, [isStreaming, plan.length, onOpenChange, autoCollapse]);

    useEffect(() => {
        if (isStreaming) {
            hasAutoCollapsed.current = false;
            onOpenChange(true);
        }
    }, [isStreaming, onOpenChange]);

    if (plan.length === 0) return null;

    const doneCount = plan.filter(s => s.status === 'done').length;
    const allDone = doneCount === plan.length;
    const findingMap = Object.fromEntries(findings.map(f => [f.id, f]));

    return (
        <div className="mb-4 rounded-xl border border-default bg-card overflow-hidden shadow-sm">
            {/* Header */}
            <button
                onClick={() => onOpenChange(!isOpen)}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 hover:bg-hover transition-colors"
            >
                <Brain className={`w-4 h-4 text-cogitx-purple flex-shrink-0 ${isStreaming && !allDone ? 'animate-pulse' : ''}`} />
                <span className="text-sm font-semibold text-primary">Reasoning</span>

                {/* Progress bar while streaming */}
                {isStreaming && !allDone ? (
                    <div className="flex items-center gap-2 flex-1">
                        <div className="flex-1 h-1 bg-secondary rounded-full overflow-hidden">
                            <div
                                className="h-full bg-cogitx-purple rounded-full transition-all duration-500"
                                style={{ width: `${Math.round((doneCount / plan.length) * 100)}%` }}
                            />
                        </div>
                        <span className="text-[10px] font-semibold text-secondary tabular-nums flex-shrink-0">
                            {doneCount}/{plan.length}
                        </span>
                        <span className="flex gap-0.5">
                            {[0, 1, 2].map(i => (
                                <span key={i} className="w-1 h-1 rounded-full bg-cogitx-purple animate-bounce"
                                    style={{ animationDelay: `${i * 160}ms` }} />
                            ))}
                        </span>
                    </div>
                ) : (
                    <span className="text-[11px] font-medium text-secondary bg-secondary px-2 py-0.5 rounded-full">
                        {plan.length} steps
                    </span>
                )}

                <div className="ml-auto flex-shrink-0">
                    {isOpen ? <ChevronUp className="w-4 h-4 text-secondary" /> : <ChevronDown className="w-4 h-4 text-secondary" />}
                </div>
            </button>

            {/* Steps */}
            {isOpen && (
                <div className="border-t border-default">
                    {plan.map((step, index) => (
                        <StepRow
                            key={step.id}
                            step={step}
                            finding={findingMap[step.id]}
                            isLast={index === plan.length - 1}
                            onRef={onStepRef ? (el) => onStepRef(step.id, el) : undefined}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

export default WhyReasoningTrace;
