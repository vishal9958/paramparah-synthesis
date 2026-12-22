import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Presentation, Download, CheckCircle2, AlertTriangle, ArrowUp, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import usePptStore from '../../store/pptStore';
import { base64ToBlob, downloadBlob } from '../../utils/downloadBlob';

interface ExportPptModalProps {
    isOpen: boolean;
    conversationId: string;
    chatTitle: string;
    onClose: () => void;
}

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const ExportPptModal = ({ isOpen, conversationId, chatTitle, onClose }: ExportPptModalProps) => {
    const overlayRef = useRef<HTMLDivElement>(null);
    const {
        ir, lastResult, editLog, isGenerating, isEditing, error, scope,
        generate, edit, fetchScope, reset,
    } = usePptStore();

    const [title, setTitle] = useState(chatTitle);
    const [subtitle, setSubtitle] = useState('');
    const [editPrompt, setEditPrompt] = useState('');
    const [showScopeHint, setShowScopeHint] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);

    // Reset the "loading" state of the embedded viewer whenever the underlying
    // deck changes (new generate/edit result), so the spinner shows again while
    // the new revision loads instead of leaving the stale previous render up.
    useEffect(() => {
        if (lastResult?.download_url) setPreviewLoading(true);
    }, [lastResult?.download_url]);

    useEffect(() => {
        if (isOpen) {
            fetchScope();
            // Re-sync the default title/subtitle each time the modal opens fresh
            // (e.g. for a different conversation), rather than only on first mount.
            if (!ir) {
                setTitle(chatTitle);
                setSubtitle('');
            }
        }
    }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose(); };
        if (isOpen) document.addEventListener('keydown', handleKey);
        return () => document.removeEventListener('keydown', handleKey);
    }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!isOpen) return null;

    const handleClose = () => {
        reset();
        onClose();
    };

    const handleGenerate = () => {
        if (!title.trim() || !subtitle.trim()) return;
        generate({ conversation_id: conversationId, title: title.trim(), subtitle: subtitle.trim(), upload: true, include_pptx: true });
    };

    const handleApplyEdit = () => {
        if (!editPrompt.trim() || isEditing) return;
        edit(editPrompt.trim());
        setEditPrompt('');
    };

    const handleDownload = () => {
        if (!lastResult) return;
        if (lastResult.download_url) {
            window.open(lastResult.download_url, '_blank');
        } else if (lastResult.pptx_base64) {
            downloadBlob(base64ToBlob(lastResult.pptx_base64, PPTX_MIME), PPTX_MIME, `${title || 'deck'}.pptx`);
        }
    };

    const canDownload = !!(lastResult?.download_url || lastResult?.pptx_base64);

    return createPortal(
        <div
            ref={overlayRef}
            className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={(e) => { if (e.target === overlayRef.current) handleClose(); }}
            style={{ backgroundColor: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)' }}
        >
            <div className={`w-full ${ir ? 'sm:max-w-3xl' : 'sm:max-w-lg'} bg-card border border-default rounded-t-lg sm:rounded-lg shadow-lg flex flex-col max-h-[90vh] sm:max-h-[85vh] animate-in slide-in-from-bottom-4 duration-200 transition-[max-width] duration-200`}>

                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-default flex-shrink-0">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 bg-cogitx-purple/10 text-cogitx-purple rounded">
                        <Presentation className="w-3.5 h-3.5" /> Export to PowerPoint
                    </span>
                    <button
                        onClick={handleClose}
                        className="p-1.5 rounded-lg hover:bg-hover transition-colors text-secondary hover:text-primary"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="overflow-y-auto flex-1 px-4 py-4 space-y-4">

                    {error && (
                        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2.5 text-xs text-red-700 dark:text-red-400">
                            {error}
                        </div>
                    )}

                    {!ir ? (
                        // ── Pre-generate: title/subtitle form ──
                        <div className="space-y-3">
                            <div>
                                <label className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1 block">Title</label>
                                <input
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="Deck title"
                                    className="w-full px-3 py-2 text-sm rounded-lg bg-secondary/40 border border-transparent focus:outline-none focus:border-cogitx-purple-500 focus:bg-input transition-colors"
                                />
                            </div>
                            <div>
                                <label className="text-[10px] font-semibold uppercase tracking-wider text-secondary mb-1 block">Subtitle</label>
                                <input
                                    value={subtitle}
                                    onChange={(e) => setSubtitle(e.target.value)}
                                    placeholder="e.g. Weekly performance summary"
                                    className="w-full px-3 py-2 text-sm rounded-lg bg-secondary/40 border border-transparent focus:outline-none focus:border-cogitx-purple-500 focus:bg-input transition-colors"
                                />
                            </div>
                            <button
                                onClick={handleGenerate}
                                disabled={isGenerating || !title.trim() || !subtitle.trim()}
                                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cogitx-purple text-white text-sm font-medium hover:bg-cogitx-purple/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {isGenerating ? (
                                    <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin" />
                                ) : (
                                    <Presentation className="w-4 h-4" />
                                )}
                                {isGenerating ? 'Generating…' : 'Generate deck'}
                            </button>
                        </div>
                    ) : (
                        // ── Post-generate / edit loop ──
                        <div className="space-y-4">
                            <div className="flex items-center justify-between rounded-lg border border-default bg-secondary/40 px-3 py-2.5">
                                <div className="text-xs text-secondary">
                                    <span className="font-semibold text-primary">{lastResult?.slide_count ?? ir.slides.length}</span> slides
                                </div>
                                <div className="flex items-center gap-2">
                                    {lastResult?.download_url && (
                                        <a
                                            href={lastResult.download_url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-default text-secondary hover:text-primary hover:bg-hover text-xs font-medium transition-colors"
                                            title="Open in a new tab"
                                        >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                        </a>
                                    )}
                                    <button
                                        onClick={handleDownload}
                                        disabled={!canDownload}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cogitx-purple text-white text-xs font-medium hover:bg-cogitx-purple/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        Download .pptx
                                    </button>
                                </div>
                            </div>

                            {/* Live preview — embeds the deck via Office Online Viewer, which needs a
                                publicly reachable URL, so this only shows up when the backend uploaded
                                the deck to blob storage (download_url present). The pptx_base64 fallback
                                can't be previewed this way since it's raw bytes, not a URL. */}
                            {lastResult?.download_url ? (
                                <div className="relative rounded-xl border border-default overflow-hidden bg-secondary/30" style={{ aspectRatio: '16 / 9' }}>
                                    {previewLoading && (
                                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-secondary/30">
                                            <span className="w-6 h-6 border-2 border-cogitx-purple border-t-transparent rounded-full animate-spin" />
                                            <p className="text-xs text-secondary">Loading preview…</p>
                                        </div>
                                    )}
                                    <iframe
                                        key={lastResult.download_url}
                                        src={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(lastResult.download_url)}`}
                                        title="Deck preview"
                                        className="w-full h-full"
                                        onLoad={() => setPreviewLoading(false)}
                                    />
                                </div>
                            ) : lastResult?.pptx_base64 ? (
                                <p className="text-xs text-secondary italic">
                                    Live preview isn't available for this deck (no shareable link was returned) — download to view it.
                                </p>
                            ) : null}

                            {editLog.length > 0 && (
                                <div className="space-y-2">
                                    {editLog.map((entry, idx) => (
                                        <div key={idx} className="rounded-lg border border-default bg-secondary/30 px-3 py-2.5">
                                            <p className="text-xs italic text-secondary mb-1.5">"{entry.prompt}"</p>
                                            {entry.applied.map((a, i) => (
                                                <div key={i} className="flex items-start gap-1.5 text-xs text-primary mt-1">
                                                    <CheckCircle2 className="w-3.5 h-3.5 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
                                                    <span>{a}</span>
                                                </div>
                                            ))}
                                            {entry.warnings.map((w, i) => (
                                                <div key={i} className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400 mt-1">
                                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                                    <span>{w}</span>
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            )}

                            {scope && (
                                <div>
                                    <button
                                        onClick={() => setShowScopeHint((v) => !v)}
                                        className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-secondary hover:text-primary transition-colors"
                                    >
                                        {showScopeHint ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                                        What can I edit?
                                    </button>
                                    {showScopeHint && (
                                        <p className="text-[11px] text-secondary leading-relaxed mt-1.5">
                                            {scope.in_scope.map((s) => s.replace(/_/g, ' ')).join(', ')}. {scope.note}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="relative flex items-end border border-default rounded-xl overflow-hidden bg-input focus-within:border-cogitx-purple-500 transition-all duration-200">
                                <textarea
                                    value={editPrompt}
                                    onChange={(e) => setEditPrompt(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleApplyEdit(); } }}
                                    placeholder="Describe an edit, e.g. 'make slide 2's chart a pie chart'"
                                    rows={1}
                                    disabled={isEditing}
                                    className="flex-1 w-full py-3 px-3 pr-12 text-sm text-primary placeholder:text-secondary bg-transparent border-none focus:outline-none resize-none max-h-24 overflow-y-auto"
                                />
                                <button
                                    onClick={handleApplyEdit}
                                    disabled={isEditing || !editPrompt.trim()}
                                    className="absolute right-2 bottom-2 w-8 h-8 flex items-center justify-center rounded-xl bg-cogitx-purple text-white transition-all duration-200 hover:bg-cogitx-purple-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                    title="Apply edit"
                                >
                                    {isEditing ? (
                                        <span className="w-3.5 h-3.5 border-2 border-white/60 border-t-transparent rounded-full animate-spin" />
                                    ) : (
                                        <ArrowUp size={16} />
                                    )}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
};

export default ExportPptModal;
