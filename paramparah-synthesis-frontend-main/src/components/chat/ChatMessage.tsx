// src/components/chat/ChatMessage.tsx
import { memo, useCallback, useState } from 'react';
import MarkdownRenderer from './MarkdownRenderer';
import Chart from '../charts/Chart';
import MessageActions from './MessageActions';
import RefreshControl from './answerCard/RefreshControl';
import { isRealMessageId } from '../../utils/messageId';
import MessageErrorNotice from './MessageErrorNotice';
import { useChatStore } from '../../store/chatStore';
import ShareModal from '../ui/ShareModal';
import TypewriterMessage from './TypeWriter';
import SourceBadge from './SourceBadge';
import SourcesModal from './SourcesModal';
import type { Message } from '../../types';
import type { InsightsResponse } from '../../types/anomaly';
import { useSmartTimestamp } from '../../hooks/useSmartTimestamp';
import { Library } from 'lucide-react';

interface ChatMessageProps {
    message: Message;
    messageIndex?: number;
    showActions: boolean;
    showSaveChart: boolean;
    isLastAIMessage?: boolean;
    setMessage: React.Dispatch<React.SetStateAction<string>>;
    onFollowUpClick?: () => void;
    hasAnomaly?: boolean;
    anomalyData?: InsightsResponse | null;
    onAnomalyClick?: (messageIndex: number) => void;
}

const ChatMessage = ({
    message,
    messageIndex = 0,
    showActions,
    showSaveChart,
    setMessage,
    isLastAIMessage = false,
    onFollowUpClick,
    hasAnomaly = false,
    anomalyData,
    onAnomalyClick
}: ChatMessageProps) => {

    // Selector-based subscriptions: this component only re-renders when these
    // specific fields change, not on every store update (e.g. every SSE delta
    // touching a different message's `content`, which used to re-render every
    // message row via the previous whole-store `useChatStore()` subscription).
    const shareMessage = useChatStore((s) => s.shareMessage);
    const sendFeedback = useChatStore((s) => s.sendFeedback);
    const generatingChart = useChatStore((s) => s.generatingChart);
    const fetchMessageContext = useChatStore((s) => s.fetchMessageContext);
    const isFetchingContext = useChatStore((s) => s.fetchingMessageContextIds.includes(message.id));
    const retryMessage = useChatStore((s) => s.retryMessage);
    const disableInput = useChatStore((s) => s.disableInput);

    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [shareLink, setShareLink] = useState<string | undefined>(undefined);
    const [sourcesModalOpen, setSourcesModalOpen] = useState(false);
    const [highlightCitationId, setHighlightCitationId] = useState<string | null>(null);

    // Full sources context is fetched lazily (GET /context/messages/{id}) rather than
    // arriving inline via SSE — shared by both the "Sources" chip and inline [C1] clicks.
    // Opens the modal immediately (showing a loading skeleton) instead of waiting for
    // the fetch to resolve, so clicking never feels like a dead delay.
    const openSourcesModal = useCallback((citationId: string | null) => {
        setHighlightCitationId(citationId);
        setSourcesModalOpen(true);
        if (!message.context) {
            fetchMessageContext(message.id);
        }
    }, [message.context, message.id, fetchMessageContext]);

    const formattedTime = useSmartTimestamp(message.created_at);

    const generateShareableLink = (messageId: string, token: string) => {
        return `${window.location.origin}/shared-message/${messageId}?share_token=${token}`;
    };

    const shareViaEmail = async () => {
        if (!message.id) return;
        const subject = encodeURIComponent(`Check out this conversation: ${message.id}`);
        const token = await shareMessage(message.id);
        if (token) {
            const body = encodeURIComponent(`I wanted to share this conversation with you: ${message.id}\n\nView it here: ${generateShareableLink(message.id, token)}`);
            window.open(`mailto:?subject=${subject}&body=${body}`);
        }
    };

    const shareViaWhatsApp = async () => {
        if (!message.id) return;
        const token = await shareMessage(message.id);
        if (token) {
            const text = encodeURIComponent(`Check out this Message \n${generateShareableLink(message.id, token)}`);
            window.open(`https://wa.me/?text=${text}`);
        }
    };

    const handleOnShare = async () => {
        if (!message.id) return;
        const token = await shareMessage(message.id);
        if (token) {
            setShareLink(generateShareableLink(message.id, token));
            setShareModalOpen(true);
        }
    };

    const handleUpvote = async () => {
        await sendFeedback(message.id, 'like');
    }

    const handleDownvote = async (rating_message?: string) => {
        await sendFeedback(message.id, 'dislike', rating_message);
    }

    // A message with no status is a normal complete one (human, old, streamed, shared, ...).
    const isFailed = message.status === 'failed';
    const isGenerating = message.status === 'generating';

    const handleRetry = useCallback(() => {
        void retryMessage(message.client_id);
    }, [retryMessage, message.client_id]);

    const isHuman = message.role === 'human';
    const timestampVisibilityClass = isHuman
        ? "opacity-0 group-hover/message:opacity-100 transition-opacity duration-300 ease-in-out"
        : "opacity-100";

    return (
        <div className="mb-0 px-2 sm:px-4 w-full flex flex-col items-center group/message">
            <div className="w-full max-w-[95%] sm:max-w-2xl md:max-w-3xl py-1 rounded-2xl">
                <div>

                    <TypewriterMessage
                        MarkdownRenderer={MarkdownRenderer}
                        message={message}
                        ChartComponent={Chart}
                        showSaveChart={showSaveChart}
                        generatingChart={generatingChart && isLastAIMessage}
                        setMessage={setMessage}
                        onFollowUpClick={onFollowUpClick}
                        isLastAIMessage={isLastAIMessage}
                        onSourceCitationClick={openSourcesModal}
                    />

                    {/* Retry is only offered where the page can resend (showActions); read-only
                        views (admin logs, shared pages) still show what went wrong. */}
                    {isFailed && message.error && (
                        <MessageErrorNotice
                            error={message.error}
                            onRetry={showActions ? handleRetry : undefined}
                            retryDisabled={disableInput}
                        />
                    )}

                    {/* Anomaly Detected Button - Right after response content, before actions */}
                    {message.role === 'ai' && hasAnomaly && anomalyData && onAnomalyClick && (
                        <div className="flex justify-start mt-2 pl-3">
                            <button
                                onClick={() => onAnomalyClick(messageIndex)}
                                className="flex items-center gap-2 px-4 py-1.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-gray-800 text-sm font-semibold transition-all active:scale-95 shadow-sm group"
                            >
                                <span className="relative flex h-2.5 w-2.5">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500" />
                                </span>
                                Anomaly Detected
                                <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-xs font-bold leading-none">
                                    {anomalyData.after_filter}
                                </span>
                                <svg className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                                </svg>
                            </button>
                        </div>
                    )}

                    {/* --- Metadata Footer (Like/Dislike + Timestamp) --- */}
                    <div className={`flex items-center mt-2 ${message.role === 'ai' ? 'justify-between' : 'justify-end'}`}>

                        {/* 1. AI Actions (Left Side) */}
                        {message.role === 'ai' && !message.toStream && !isFailed && !isGenerating ? (
                            <div className="shrink-0 flex items-center gap-1 sm:gap-2">
                                <MessageActions
                                    messageId={message.id}
                                    content={message.content}
                                    onShare={handleOnShare}
                                    showActionButton={showActions}
                                    initialUpvoted={message.feedback_status === 'like'}
                                    initialDownvoted={message.feedback_status === 'dislike'}
                                    onUpvote={handleUpvote}
                                    onDownvote={handleDownvote}
                                    ratingReason={message.rating_message}
                                />
                                {/* Any answer with data can be re-run, whichever shape it was stored in. Only where the page can
                                    act on the answer (the chat page): not in read-only logs or shared views. */}
                                {showActions && !!message.chart_data && isRealMessageId(message.id) && (
                                    <RefreshControl messageId={message.id} chartData={message.chart_data} />
                                )}
                                <SourceBadge source={message.response_source ?? null} />
                                {message.response_source && (
                                    <button
                                        onClick={() => openSourcesModal(null)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-secondary hover:text-primary hover:bg-hover transition-colors"
                                        title="View sources"
                                    >
                                        <Library size={12} />
                                        Sources
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div />
                        )}

                        {/* 2. Date & Time (Right Side) */}
                        {formattedTime && (
                            <span className={`text-[10px] font-medium text-secondary whitespace-nowrap select-none ml-2 tracking-tight ${timestampVisibilityClass}`}>
                                {formattedTime}
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {shareModalOpen && (
                <ShareModal
                    onClose={() => setShareModalOpen(false)}
                    shareViaEmail={shareViaEmail}
                    shareViaWhatsApp={shareViaWhatsApp}
                    selectedItem={{ title: "Message", id: message.id }}
                    shareLink={shareLink}
                />
            )}

            {sourcesModalOpen && (
                <SourcesModal
                    context={message.context ?? null}
                    isLoading={isFetchingContext && !message.context}
                    sqlQuery={message.sql_query}
                    citations={message.citations}
                    highlightCitationId={highlightCitationId}
                    onClose={() => setSourcesModalOpen(false)}
                />
            )}
        </div>
    );
};

export default memo(ChatMessage);
