import React, { useCallback, useEffect, useRef, useState, useMemo, type JSX } from 'react';
import { MessageSquare } from 'lucide-react';
import { useChatStore } from '../../store/chatStore';
import { usePreferencesStore } from '../../store/preferencesStore';
import { useToast } from '../ui/ToastProvider';
import ChartLoading from './ChartLoading';
import CitationTooltip from './CitationTooltip';
import WhyReasoningTrace from './WhyReasoningTrace';
import CitationStepPopup from './CitationStepPopup';
import FormatCard from './answerCard/FormatCard';
import { canAct } from './answerCard/cardView';
import { factsOf, resolveAnswer, usesCard } from './answerCard/answerKind';
import type { ChartProps, FetchRowsParams } from '../charts/chart.types';
import type { Message } from '../../types';

// The inline marker the backend writes into a saved answer where the chart sits
// (between the opening summary and the insights).
const CHART_MARKER = ':::CHART_WIDGET:::';

interface TypewriterMessageProps {
    message: Message;
    MarkdownRenderer: React.ComponentType<{
        content: string;
        showCursor?: boolean;
        setMessage: React.Dispatch<React.SetStateAction<string>>;
        onFollowUpClick?: () => void;
        suppressMobileFollowUp?: boolean;
        onCitationClick?: (stepId: string) => void;
        onSourceCitationClick?: (citationId: string) => void;
    }>;
    ChartComponent?: React.ComponentType<ChartProps>;
    typewriterSpeed?: number;
    showSaveChart?: boolean;
    generatingChart?: boolean;
    typewriterLimit?: number;
    setMessage: React.Dispatch<React.SetStateAction<string>>;
    onDisplayUpdate?: (content: string) => void;
    onFollowUpClick?: () => void;
    isLastAIMessage?: boolean;
    onSourceCitationClick?: (citationId: string) => void;
    // Overrides the default chatStore.paginateTable: a view whose messages live in another store (the chat
    // logs) must send the table's page / search / sort / filter fetches there, or the table never updates.
    onFetchRows?: (message_id: string, params: FetchRowsParams, append: boolean) => void;
    // Overrides chatStore.messageLoadingId for the same reason (the table's loading overlay).
    messageLoadingId?: string | null;
}

function parseFollowUps(text: string): string[] {
    const lines = text.split("\n");
    const results: string[] = [];
    let inSection = false;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim().match(/(?:might also want to explore|follow.?up|related questions?)/i)) {
            inSection = true;
            continue;
        }
        if (inSection) {
            if (line.trim() === "") continue;
            const match = line.trim().match(/^[•\-*]\s+(.+)$/);
            if (match) {
                results.push(match[1].trim());
            } else {
                break;
            }
        }
    }
    return results;
}

const TypewriterMessage: React.FC<TypewriterMessageProps> = ({
    message,
    MarkdownRenderer,
    ChartComponent,
    showSaveChart = true,
    generatingChart = false,
    setMessage,
    // onDisplayUpdate,
    onFollowUpClick,
    isLastAIMessage = false,
    onSourceCitationClick,
    onFetchRows,
    messageLoadingId: messageLoadingIdProp,
}) => {
    // Selector-based subscriptions instead of the whole store, so this component
    // doesn't re-render on every unrelated store change (e.g. every SSE delta for
    // a different message, which previously re-rendered every message in the list).
    const chatStoreMessageLoadingId = useChatStore((s) => s.messageLoadingId);
    const messageLoadingId = messageLoadingIdProp !== undefined ? messageLoadingIdProp : chatStoreMessageLoadingId;
    const paginateTable = useChatStore((s) => s.paginateTable);
    const editMessagePeriod = useChatStore((s) => s.editMessagePeriod);
    // Read-only views (shared links, the admin logs) cannot ask the backend for pages of someone else's answer: their
    // table works on the rows it was given.
    const fetchRows = onFetchRows ?? (showSaveChart ? paginateTable : undefined);

    // The user's preferred side for an answer card. Only where the page can act on the answer (the chat page): shared
    // links and the admin logs keep opening as the answer was written.
    const answerView = usePreferencesStore((s) => s.prefs.answerView);
    const setPreference = usePreferencesStore((s) => s.setPreference);
    const { toast } = useToast();
    const saveAnswerView = useCallback(async (view: 'visual' | 'table') => {
        const saved = await setPreference('answerView', view);
        if (saved) toast.success(view === 'table' ? 'New answers will open on the table.' : 'New answers will open on the visual.');
        else toast.error("Couldn't save your preference. Please try again.");
    }, [setPreference, toast]);

    const [isTraceOpen, setIsTraceOpen] = useState(true);
    const [activeCitationId, setActiveCitationId] = useState<string | null>(null);

    const stepRefs = useRef<Record<string, HTMLElement | null>>({});

    const handleStepRef = useCallback((id: string, el: HTMLElement | null) => {
        stepRefs.current[id] = el;
    }, []);

    const handleCitationClick = useCallback((stepId: string) => {
        setActiveCitationId(stepId);
    }, []);

    const messageRef = useRef(message);
    useEffect(() => {
        messageRef.current = message;
    });

    // Legacy path: scans text for the inline ":::CHART_WIDGET:::" marker. Kept indefinitely
    // for messages that predate the `hasChart` flag (fetched from persistence, since the
    // backend never returns `hasChart`/`chartInsertedAtLength`).
    const splitContent = (text: string) => {
        if (!text) return { summary: '', insights: '', hasMarker: false };
        const idx = text.indexOf(CHART_MARKER);
        if (idx !== -1) {
            return {
                summary: text.substring(0, idx).trim(),
                insights: text.substring(idx + CHART_MARKER.length).trim(),
                hasMarker: true
            };
        }
        return { summary: text, insights: '', hasMarker: false };
    };

    // New path: splits on a client-tracked numeric offset instead of a text marker.
    const splitContentAtOffset = (text: string, offset?: number) => {
        if (!text) return { summary: '', insights: '', hasMarker: false };
        if (offset == null) return { summary: text, insights: '', hasMarker: false };
        return {
            summary: text.slice(0, offset).trim(),
            insights: text.slice(offset).trim(),
            hasMarker: true,
        };
    };

    if (message.role === 'human') {
        return (
            <div className="flex items-start gap-2 sm:gap-4 justify-end sm:px-4">
                <div className="max-w-[85%] sm:max-w-2xl md:max-w-3xl bg-black-70 text-white px-2.5 py-3 rounded-2xl rounded-tr-md shadow-sm">
                    <p className="text-md sm:text-md leading-relaxed whitespace-pre-wrap wrap-break-word">{message.content}</p>
                </div>
            </div>
        );
    }

    if (message.role === 'ai') {
        const contentToRender = message.content || '';
        // Cursor should only show while actively streaming, hide once complete
        const showCursor = !!message.toStream && !message.streamComplete;

        // `hasChart === undefined` means this message predates the flag (fetched from
        // persistence, or streamed before this mechanism existed) — fall back to the
        // legacy marker scan. `hasChart === true` means the flag/offset are authoritative.
        const usesLegacyMarker = message.hasChart === undefined;
        const { summary, insights, hasMarker: hasMarkerInDisplay } = usesLegacyMarker
            ? splitContent(contentToRender)
            : splitContentAtOffset(contentToRender, message.chartInsertedAtLength);
        // Which generation of answer this is: a visual snapshot is drawn by the card (even with no visual, as
        // its table); anything older is the generic chart widget, exactly as it always was.
        const answer = resolveAnswer(message.chart_data, message.response_format);
        const cardAnswer = !!message.chart_data && usesCard(answer);
        const hasChartData = !!message.chart_data && (!!ChartComponent || cardAnswer);
        const chartType = (message.chart_data as { chart_type?: string } | undefined)?.chart_type || 'bar';
        const chartTitle = (message.chart_data as { title?: string } | undefined)?.title;
        const card = cardAnswer ? (
            <FormatCard
                facts={factsOf(answer)}
                title={chartTitle}
                chartData={message.chart_data}
                chartType={chartType}
                messageId={message.id}
                isLoading={messageLoadingId === message.id}
                onFetchRows={fetchRows}
                canAct={canAct(message.id, showSaveChart)}
                preferredView={showSaveChart ? answerView : undefined}
                onSetPreferredView={showSaveChart ? saveAnswerView : undefined}
                onEditPeriod={message.id && canAct(message.id, showSaveChart) ? (request) => editMessagePeriod(message.id as string, request) : undefined}
            />
        ) : null;

        const isWhyMessage = !!message.why_plan && message.why_plan.length > 0;
        const isReframePending = message.why_stage === 'reframe_pending';
        const followUpOptions: string[] = isReframePending ? (message.why_plan?.[0]?.follow_up_options ?? []) : [];
        const isStreaming = !!message.toStream;
        const showStatusText = isStreaming && !contentToRender && message.statusText;

        const hasMarkerInFullContent = usesLegacyMarker
            ? (message.content || '').includes(CHART_MARKER)
            : !!message.hasChart;
        const isNewFormat = hasMarkerInFullContent || generatingChart;
        const isLegacyChart = hasChartData && !isNewFormat;
        // Show the chart slot once we know where it goes (hasMarkerInDisplay) OR while
        // it's actively being generated but hasn't arrived yet — otherwise the
        // ChartLoading indicator never had a window to actually appear, since
        // `chartInsertedAtLength`/the marker only exist once the chart itself has arrived.
        const showMiddleSection = isNewFormat && (hasMarkerInDisplay || (generatingChart && !hasChartData));

        const followUpQuestions = useMemo(
            () => (showMiddleSection || isLegacyChart ? parseFollowUps(summary) : []),
            [summary, showMiddleSection, isLegacyChart]
        );

        const mobileFollowUpBlock: JSX.Element | null =
            (showMiddleSection || isLegacyChart) && followUpQuestions.length > 0 ? (
                <div className="block md:hidden mt-6 px-1 animate-in fade-in duration-500">
                    <div className="mt-6">
                        <h4 className="text-lg font-semibold text-fg-primary flex items-center gap-2 mb-3">
                            <MessageSquare className="w-5 h-5 text-fg-muted" />
                            <span>Suggested follow-ups:</span>
                        </h4>
                        <ul className="space-y-2 mb-4">
                            {followUpQuestions.map((q, idx) => (
                                <li key={`mobile-followup-${idx}`} className="list-none">
                                    <button
                                        onClick={(e) => {
                                            e.preventDefault();
                                            setMessage(q);
                                            if (onFollowUpClick) setTimeout(() => onFollowUpClick(), 0);
                                        }}
                                        className="cursor-pointer flex items-center gap-3 px-4 py-2.5 bg-card hover:bg-edge-1 border border-edge-3 hover:border-black-30 rounded-lg text-left transition-colors duration-150 text-fg-primary group w-full"
                                    >
                                        <MessageSquare className="w-4 h-4 text-fg-muted shrink-0" />
                                        <span className="flex-1 text-sm">{q}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            ) : null;

        return (
            <div className="relative w-full px-0 sm:px-0">
                {/* Why reasoning trace — shown for why questions */}
                {isWhyMessage && !isReframePending && (
                    <WhyReasoningTrace
                        plan={message.why_plan!}
                        findings={message.why_findings || []}
                        isStreaming={isStreaming}
                        isOpen={isTraceOpen}
                        onOpenChange={setIsTraceOpen}
                        onStepRef={handleStepRef}
                        autoCollapse={!isLastAIMessage}
                    />
                )}

                {/* Why summary chart — shown above the synthesis text once streaming is done */}
                {!isStreaming && message.why_summary_chart && ChartComponent && (
                    <div className="mb-4 animate-in fade-in duration-500">
                        <ChartComponent
                            chartData={message.why_summary_chart}
                            webContent={undefined}
                            chartType={message.why_summary_chart?.chart_type || 'bar'}
                            chartTitle={message.why_summary_chart?.title || 'Summary'}
                            message_id={message.id}
                            shouldSaveChart={showSaveChart}
                        />
                    </div>
                )}

                {/* Status text shown while streaming before any content arrives */}
                {showStatusText && (
                    <p className="text-xs italic text-secondary mb-2 animate-pulse">
                        {message.statusText}
                    </p>
                )}

                {/* NO CHART: Single Renderer */}
                {!isNewFormat && !isLegacyChart && (
                    <MarkdownRenderer
                        content={contentToRender}
                        showCursor={showCursor}
                        setMessage={setMessage}
                        onFollowUpClick={onFollowUpClick}
                        onCitationClick={isWhyMessage ? handleCitationClick : undefined}
                        onSourceCitationClick={onSourceCitationClick}
                    />
                )}

                {/* NEW FORMAT WITH CHART */}
                {isNewFormat && (
                    <>
                        <MarkdownRenderer
                            content={summary}
                            showCursor={showCursor}
                            setMessage={setMessage}
                            onFollowUpClick={onFollowUpClick}
                            suppressMobileFollowUp={false}
                            onCitationClick={isWhyMessage ? handleCitationClick : undefined}
                            onSourceCitationClick={onSourceCitationClick}
                        />

                        {showMiddleSection && (
                            <div className="my-3 sm:my-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                                {generatingChart && !hasChartData && <ChartLoading />}
                                {/* A snapshot answer is its visual with the table behind a toggle (or just its table): no second chart. */}
                                {cardAnswer ? card : hasChartData && ChartComponent && (
                                    <div className="rounded-xl overflow-hidden">
                                        <ChartComponent
                                            chartData={message.chart_data}
                                            webContent={undefined}
                                            chartType={chartType}
                                            chartTitle={chartTitle || 'Chart'}
                                            message_id={message.id}
                                            isLoading={messageLoadingId === message.id}
                                            shouldSaveChart={showSaveChart}
                                            onFetchRows={fetchRows}
                                        />
                                    </div>
                                )}
                            </div>
                        )}

                        {insights && (
                            <div className="mt-3 sm:mt-4 animate-in fade-in duration-500">
                                <MarkdownRenderer
                                    content={insights}
                                    showCursor={showCursor}
                                    setMessage={setMessage}
                                    onFollowUpClick={onFollowUpClick}
                                    suppressMobileFollowUp={false}
                                    onCitationClick={isWhyMessage ? handleCitationClick : undefined}
                                    onSourceCitationClick={onSourceCitationClick}
                                />
                            </div>
                        )}
                    </>
                )}


                {/* LEGACY CHART: a snapshot answer is drawn by the card, anything older by the generic widget */}
                {isLegacyChart && cardAnswer && (
                    <>
                        <MarkdownRenderer
                            content={contentToRender}
                            showCursor={showCursor}
                            setMessage={setMessage}
                            onFollowUpClick={onFollowUpClick}
                            suppressMobileFollowUp={true}
                            onCitationClick={isWhyMessage ? handleCitationClick : undefined}
                            onSourceCitationClick={onSourceCitationClick}
                        />
                        <div className="mt-4 border-t border-default pt-4">{card}</div>
                        {mobileFollowUpBlock}
                    </>
                )}
                {isLegacyChart && !cardAnswer && ChartComponent && (
                    <>
                        <MarkdownRenderer
                            content={contentToRender}
                            showCursor={showCursor}
                            setMessage={setMessage}
                            onFollowUpClick={onFollowUpClick}
                            suppressMobileFollowUp={true}
                            onCitationClick={isWhyMessage ? handleCitationClick : undefined}
                            onSourceCitationClick={onSourceCitationClick}
                        />
                        <div className="mt-4 border-t border-default pt-4">
                            <ChartComponent
                                chartData={message.chart_data}
                                webContent={undefined}
                                chartType={(message.chart_data as any)?.chart_type || 'bar'}
                                chartTitle={(message.chart_data as any)?.title || 'Chart'}
                                message_id={message.id}
                                shouldSaveChart={showSaveChart}
                            />
                        </div>
                        {mobileFollowUpBlock}
                    </>
                )}

                {message.citation_context && (
                    <CitationTooltip citation={message.citation_context} />
                )}

                {isReframePending && followUpOptions.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2 animate-in fade-in duration-300">
                        {followUpOptions.map((option, idx) => (
                            <button
                                key={idx}
                                disabled={!isLastAIMessage}
                                onClick={() => {
                                    setMessage(option);
                                    if (onFollowUpClick) setTimeout(() => onFollowUpClick(), 0);
                                }}
                                className="px-4 py-2 rounded-md border text-sm transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-cogitx-purple-400 dark:border-cogitx-purple-600 bg-cogitx-purple-50 dark:bg-cogitx-purple-900/20 text-cogitx-purple-700 dark:text-cogitx-purple-300 hover:enabled:bg-cogitx-purple-100 dark:hover:enabled:bg-cogitx-purple-900/40 hover:enabled:border-cogitx-purple-500 hover:enabled:shadow-sm"
                            >
                                {option}
                            </button>
                        ))}
                    </div>
                )}

                {activeCitationId && isWhyMessage && (
                    <CitationStepPopup
                        stepId={activeCitationId}
                        plan={message.why_plan!}
                        findings={message.why_findings || []}
                        onClose={() => setActiveCitationId(null)}
                    />
                )}
            </div>
        );
    }

    return null;
};

export default React.memo(TypewriterMessage);