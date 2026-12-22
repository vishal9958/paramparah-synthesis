import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Code2, Table2, FileText, Sparkles, Database, ChevronDown, ChevronRight } from 'lucide-react';
import type { Citation, MatchedTerm, MessageContext } from '../../types';
import { isStructuredContext, isUnstructuredContext } from '../../utils/semanticContext';

interface SourcesModalProps {
    context: MessageContext | null;
    isLoading?: boolean;
    sqlQuery?: string | null;
    citations?: Citation[] | null;
    highlightCitationId?: string | null;
    onClose: () => void;
}

const CONTENT_PREVIEW_LENGTH = 180;

const SourcesSkeleton = () => (
    <div className="space-y-3 animate-pulse">
        <div className="h-4 w-1/3 rounded bg-secondary" />
        <div className="h-14 rounded-lg bg-secondary/60" />
        <div className="h-4 w-1/4 rounded bg-secondary" />
        <div className="h-10 rounded-lg bg-secondary/60" />
        <div className="h-10 rounded-lg bg-secondary/60" />
    </div>
);

const KpiTermCard = ({ term }: { term: MatchedTerm }) => (
    <div className="rounded-lg border border-default bg-secondary/40 px-3 py-2">
        <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-primary">{term.term}</span>
            {term.category && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-secondary">{term.category}</span>
            )}
        </div>
        {term.definition && (
            <p className="text-xs text-secondary mt-1 leading-relaxed">{term.definition}</p>
        )}
    </div>
);

const RuleCard = ({ rule }: { rule: any }) => {
    if (typeof rule === 'object' && rule !== null) {
        const text = rule.rule ?? rule.description ?? rule.text ?? JSON.stringify(rule);
        return (
            <div className="rounded-lg border border-default bg-secondary/40 px-3 py-2 text-xs text-primary">
                {String(text)}
            </div>
        );
    }
    return (
        <div className="rounded-lg border border-default bg-secondary/40 px-3 py-2 text-xs text-primary">
            {String(rule)}
        </div>
    );
};

const DocumentAccordion = ({ doc }: { doc: { document_id: string; filename: string; summary: string; topics: string[]; combined_score: number } }) => {
    const [expanded, setExpanded] = useState(false);
    return (
        <div className="rounded-lg border border-default bg-secondary/40 overflow-hidden">
            <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="w-full flex items-center gap-2 px-3 py-2 text-left"
            >
                {expanded ? <ChevronDown size={13} className="shrink-0 text-secondary" /> : <ChevronRight size={13} className="shrink-0 text-secondary" />}
                <FileText size={13} className="shrink-0 text-secondary" />
                <span className="flex-1 truncate text-xs font-semibold text-primary">{doc.filename}</span>
                <span className="text-[10px] text-secondary shrink-0">{Math.round(doc.combined_score * 100)}%</span>
            </button>
            {expanded && (
                <div className="px-3 pb-3 pt-0.5 border-t border-default/40 animate-in fade-in duration-150">
                    {doc.summary && <p className="text-xs text-secondary leading-relaxed mt-2">{doc.summary}</p>}
                    {doc.topics?.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                            {doc.topics.map((topic) => (
                                <span key={topic} className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-secondary">
                                    {topic}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

const ChunkCard = ({
    chunk,
    docType,
    highlighted,
    setRef,
}: {
    chunk: { citation_id: string; filename: string; page: number; score: number; content: string };
    docType?: string;
    highlighted: boolean;
    setRef: (el: HTMLDivElement | null) => void;
}) => {
    const [expanded, setExpanded] = useState(false);
    const isLong = chunk.content.length > CONTENT_PREVIEW_LENGTH;
    const displayText = expanded || !isLong ? chunk.content : `${chunk.content.slice(0, CONTENT_PREVIEW_LENGTH)}…`;

    return (
        <div
            ref={setRef}
            className={`rounded-lg border px-3 py-2.5 transition-colors ${highlighted ? 'border-cogitx-purple bg-cogitx-purple/8' : 'border-default bg-secondary/40'
                }`}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] shrink-0">
                        {chunk.citation_id}
                    </span>
                    <span className="truncate text-primary">{chunk.filename}</span>
                    {docType && (
                        <span className="px-1.5 py-0.5 rounded bg-secondary text-secondary text-[10px] font-normal shrink-0">
                            {docType}
                        </span>
                    )}
                </span>
                <span className="text-[10px] text-secondary shrink-0">
                    p.{chunk.page} · {Math.round(chunk.score * 100)}%
                </span>
            </div>
            <p className="text-xs text-secondary mt-1.5 leading-relaxed">{displayText}</p>
            {isLong && (
                <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    className="text-[10px] font-semibold text-cogitx-purple hover:underline mt-1"
                >
                    {expanded ? 'Show less' : 'Show more'}
                </button>
            )}
        </div>
    );
};

const SourcesModal = ({ context, isLoading, sqlQuery, citations, highlightCitationId, onClose }: SourcesModalProps) => {
    const overlayRef = useRef<HTMLDivElement>(null);
    const [showSql, setShowSql] = useState(false);
    const chunkRefs = useRef<Record<string, HTMLDivElement | null>>({});

    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', handleKey);
        return () => document.removeEventListener('keydown', handleKey);
    }, [onClose]);

    useEffect(() => {
        if (highlightCitationId && chunkRefs.current[highlightCitationId]) {
            chunkRefs.current[highlightCitationId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [highlightCitationId]);

    const structured = context && isStructuredContext(context) ? context.structured_context : null;
    const unstructured = context && isUnstructuredContext(context) ? context.unstructured_context : null;
    const routingReasoning = context?.routing_reasoning;
    const routingConfidence = context?.routing_confidence;

    // The `citations` SSE event carries metadata (doc_type) not present on
    // unstructured_context.chunks — use it to enrich the chunk cards below.
    const citationById = new Map((citations || []).map((c) => [c.citation_id, c]));

    return createPortal(
        <div
            ref={overlayRef}
            className="fixed inset-0 z-99999 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
            style={{ backgroundColor: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)' }}
        >
            <div className="w-full sm:max-w-lg bg-card border border-default rounded-t-lg sm:rounded-lg shadow-lg flex flex-col max-h-[85vh] sm:max-h-[80vh] animate-in slide-in-from-bottom-4 duration-200">

                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-default shrink-0">
                    <div className="flex items-center gap-2">
                        {!context ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 bg-secondary text-secondary rounded">
                                <Table2 className="w-3.5 h-3.5" /> Sources
                            </span>
                        ) : structured && unstructured ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 bg-cogitx-purple/10 text-cogitx-purple rounded">
                                <Database className="w-3.5 h-3.5" />
                                <FileText className="w-3.5 h-3.5" />
                                Data + Document sources
                            </span>
                        ) : structured ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 bg-cogitx-purple/10 text-cogitx-purple rounded">
                                <Database className="w-3.5 h-3.5" /> Data sources
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded">
                                <FileText className="w-3.5 h-3.5" /> Document sources
                            </span>
                        )}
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
                    {isLoading || !context ? (
                        // Wait for the full /context/messages/{id} fetch before rendering anything.
                        <SourcesSkeleton />
                    ) : (
                        <>
                            {routingReasoning && (
                                <div className="bg-cogitx-purple/8 border border-cogitx-purple/20 rounded-lg px-3 py-2.5 flex gap-2">
                                    <Sparkles className="w-3.5 h-3.5 text-cogitx-purple shrink-0 mt-0.5" />
                                    <div>
                                        <p className="text-[10px] font-semibold uppercase tracking-wider text-cogitx-purple mb-1">
                                            Auto-routing{typeof routingConfidence === 'number' ? ` · ${Math.round(routingConfidence * 100)}% confidence` : ''}
                                        </p>
                                        <p className="text-xs text-primary leading-relaxed">{routingReasoning}</p>
                                    </div>
                                </div>
                            )}

                            {structured && (
                                <>
                                    {sqlQuery && (
                                        <div>
                                            <button
                                                onClick={() => setShowSql(v => !v)}
                                                className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-secondary hover:text-primary transition-colors"
                                            >
                                                <Code2 className="w-3.5 h-3.5" />
                                                SQL query {showSql ? '▲' : '▼'}
                                            </button>
                                            {showSql && (
                                                <pre className="mt-2 text-[10px] leading-relaxed text-secondary bg-secondary rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all border border-default">
                                                    {sqlQuery}
                                                </pre>
                                            )}
                                        </div>
                                    )}

                                    {structured.matched_terms.length > 0 && (
                                        <div>
                                            <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1.5">
                                                Matched KPIs ({structured.matched_terms.length})
                                            </p>
                                            <div className="space-y-1.5">
                                                {structured.matched_terms.map((term, idx) => (
                                                    <KpiTermCard key={term.term ?? idx} term={term} />
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {structured.business_rules.length > 0 && (
                                        <div>
                                            <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1.5">
                                                Business rules ({structured.business_rules.length})
                                            </p>
                                            <div className="space-y-1.5">
                                                {structured.business_rules.map((rule, idx) => (
                                                    <RuleCard key={idx} rule={rule} />
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {!sqlQuery && structured.matched_terms.length === 0 && structured.business_rules.length === 0 && (
                                        <p className="text-xs text-secondary italic">No additional source details for this answer.</p>
                                    )}
                                </>
                            )}

                            {unstructured && (
                                <>
                                    {unstructured.documents.length > 0 && (
                                        <div>
                                            <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1.5">
                                                Documents ({unstructured.documents.length})
                                            </p>
                                            <div className="space-y-1.5">
                                                {unstructured.documents.map((doc) => (
                                                    <DocumentAccordion key={doc.document_id} doc={doc} />
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <div>
                                        <div className="flex items-center gap-1.5 mb-1.5">
                                            <Table2 className="w-3.5 h-3.5 text-secondary" />
                                            <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary">
                                                Citations ({unstructured.chunks.length})
                                            </p>
                                        </div>
                                        {unstructured.chunks.length === 0 ? (
                                            <p className="text-xs text-secondary italic">No documents matched this question.</p>
                                        ) : (
                                            <div className="space-y-2">
                                                {unstructured.chunks.map((chunk) => (
                                                    <ChunkCard
                                                        key={chunk.citation_id}
                                                        chunk={chunk}
                                                        docType={citationById.get(chunk.citation_id)?.doc_type}
                                                        highlighted={highlightCitationId === chunk.citation_id}
                                                        setRef={(el) => { chunkRefs.current[chunk.citation_id] = el; }}
                                                    />
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
};

export default SourcesModal;
