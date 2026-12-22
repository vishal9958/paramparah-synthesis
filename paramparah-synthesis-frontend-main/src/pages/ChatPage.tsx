import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Sidebar from '../components/layout/Sidebar';
import ChatMessage from '../components/chat/ChatMessage';
import ChatInput, { type ChatInputRef } from '../components/chat/ChatInput';
import { useChatStore } from '../store/chatStore';
import useContextStore from '../store/contextStore';
import usePptStore from '../store/pptStore';
import { useParams } from 'react-router-dom';
import ChatHeader from '../components/layout/ChatHeader';
import WelcomeMessage from '../components/chat/WelcomeMessage';
import useNavigateWithRedirect from '../hooks/useNavigationWithRedirect';
import { useAnomalyWebSocket } from '../hooks/useAnomalyWebSocket';
import AnomalyModal from '../components/chat/AnomalyModal';
import InsightsModal from '../components/chat/InsightsModal';
import ExportPptButton from '../components/chat/ExportPptButton';
import ExportPptModal from '../components/chat/ExportPptModal';
import { BellIcon } from '../components/icons/ChatIcons';
import { getVisibleMessages } from '../utils/visibleMessages';
import { MESSAGE_SCROLL_MARGIN, isContentBelowFold, tailSpacerHeight } from '../utils/chatScroll';
import { mentionHintText } from '../utils/mentionHint';

// ── Main Component ────────────────────────────────────────────────────────────
const ChatPage = () => {
    // The end of the last message's content (the blank room after a fresh answer is not part of it).
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const messagesColumnRef = useRef<HTMLDivElement>(null);
    const tailRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const chatInputRef = useRef<ChatInputRef>(null);
    const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});

    const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
    const [showScrollButton, setShowScrollButton] = useState(false);
    // Blank room after a fresh answer, so the question that started it can sit at the top (see chatScroll.ts).
    const [tailHeight, setTailHeight] = useState(0);
    const [message, setMessage] = useState('');
    const [viewportHeight, setViewportHeight] = useState(window.innerHeight);
    const [isExportPptOpen, setIsExportPptOpen] = useState(false);

    const { conversationId } = useParams<{ conversationId: string }>();
    const navigate = useNavigateWithRedirect();

    const {
        messages,
        isLoading,
        disableInput,
        sendMessage,
        setActiveConversationId,
        init: initChatStore,
        conversations,
        activeConversationId,
        fetchingMessages,
        stopGeneration,
    } = useChatStore();

    // A failed turn is only worth showing while it is the last thing in the chat (where it carries
    // Retry); once the user retried or asked something else it is hidden. Positions in `messages`
    // are kept as the index (insights are keyed by it).
    const visibleMessages = useMemo(() => getVisibleMessages(messages), [messages]);

    // Drives the "Type @ to mention ..." hint below the input — the
    // dimensions list itself is fetched by ChatInput on mount and cached for the
    // session, so this just reads whatever's already there. Three distinct states:
    // still loading (show a skeleton, not empty/generic text), loaded with none
    // (hide the hint entirely — nothing to suggest), loaded with some (show them).
    const dimensions = useContextStore((s) => s.dimensions);
    const dimensionsLoaded = useContextStore((s) => s.dimensionsLoaded);
    const fetchingDimensions = useContextStore((s) => s.fetchingDimensions);
    const isDimensionsLoading = fetchingDimensions || !dimensionsLoaded;
    const mentionHint = useMemo(() => mentionHintText(dimensions.map((d) => d.label)), [dimensions]);

    const anomaly = useAnomalyWebSocket();

    const activeConversation = conversations.find(c => c.id === activeConversationId);
    // The sidebar list can stop holding the open conversation (a search lists only its matches), so the title it
    // had is kept for as long as the same conversation stays open.
    const [knownTitle, setKnownTitle] = useState<{ id: string; title: string } | null>(null);
    useEffect(() => {
        if (activeConversation) setKnownTitle({ id: activeConversation.id, title: activeConversation.title });
    }, [activeConversation]);
    const keptTitle = knownTitle && knownTitle.id === activeConversationId ? knownTitle.title : '';
    const chatTitle = activeConversation?.title || keptTitle || 'New Conversation';

    // ── Override sendMessage to also call insights ────────────────────────────
    const handleSendMessage = async (msg: string) => {
        const messageIndex = messages.length + 1; // index where AI reply will appear
        sendMessage(msg).catch(err => console.error('Chat error:', err));
        anomaly.fetchInsights(msg, messageIndex);
    };

    // Stable reference so React.memo on ChatMessage/WelcomeMessage actually bails
    // out on unrelated re-renders instead of seeing a new function prop every time.
    const handleFocusInput = useCallback(() => chatInputRef.current?.focus(), []);

    // ── Viewport resize ───────────────────────────────────────────────────────
    useEffect(() => {
        const handleResize = () => {
            setViewportHeight(window.visualViewport?.height ?? window.innerHeight);
        };
        window.addEventListener('resize', handleResize);
        window.visualViewport?.addEventListener('resize', handleResize);
        handleResize();
        return () => {
            window.removeEventListener('resize', handleResize);
            window.visualViewport?.removeEventListener('resize', handleResize);
        };
    }, []);

    const isEmptyState = messages.length === 0 && !isLoading;

    // A message is actively being sent/streamed while the last one is the fresh human question or the AI
    // placeholder it spawned. Then the question itself is scrolled to the top of the chat, with blank room after
    // the short answer (the tail) so there is something to scroll against.
    const lastMessage = messages[messages.length - 1];
    const isActiveSend = !!lastMessage && (lastMessage.role === 'human' || !!lastMessage.isNewMessage);
    const lastHumanId = useMemo(() => [...messages].reverse().find((m) => m.role === 'human')?.client_id, [messages]);

    // Scrolls so the end of the last message's content (not the blank tail after it) is at the bottom edge.
    const scrollToBottom = (behavior: 'smooth' | 'auto' = 'smooth') => {
        const sc = scrollContainerRef.current;
        const end = messagesEndRef.current;
        if (!sc || !end) return;
        const top = sc.scrollTop + end.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom;
        sc.scrollTo({ top: Math.max(0, top), behavior });
    };

    // The arrow is offered when some content is hidden below the fold; the blank tail does not count as content.
    const updateScrollButton = useCallback(() => {
        const sc = scrollContainerRef.current;
        const end = messagesEndRef.current;
        setShowScrollButton(!!sc && !!end && isContentBelowFold(end.getBoundingClientRect().bottom, sc.getBoundingClientRect().bottom));
    }, []);

    const updateTail = useCallback(() => {
        const sc = scrollContainerRef.current;
        const tail = tailRef.current;
        const question = lastHumanId ? messageRefs.current[lastHumanId] : null;
        if (!isActiveSend || !sc || !tail || !question) {
            setTailHeight(0);
            return;
        }
        setTailHeight(tailSpacerHeight(sc.clientHeight, tail.getBoundingClientRect().top - question.getBoundingClientRect().top));
    }, [isActiveSend, lastHumanId]);

    // Before the browser paints a new message (and so before the scroll below starts), so the room is already there.
    useLayoutEffect(() => {
        updateTail();
        updateScrollButton();
    }, [updateTail, updateScrollButton, messages.length]);

    // Keeps both in step with what changes without a new message: the answer streaming in, charts settling,
    // the window resizing, the user scrolling.
    useEffect(() => {
        const sc = scrollContainerRef.current;
        const column = messagesColumnRef.current;
        if (!sc || !column) return;
        const onChange = () => { updateTail(); updateScrollButton(); };
        const observer = new ResizeObserver(onChange);
        observer.observe(sc);
        observer.observe(column);
        sc.addEventListener('scroll', updateScrollButton, { passive: true });
        return () => {
            observer.disconnect();
            sc.removeEventListener('scroll', updateScrollButton);
        };
    }, [updateTail, updateScrollButton, isEmptyState, fetchingMessages]);

    useEffect(() => {
        if (messages.length === 0) return;
        const t = setTimeout(() => {
            if (isActiveSend) {
                const el = lastHumanId ? messageRefs.current[lastHumanId] : null;
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    return;
                }
            }
            scrollToBottom('smooth');
        }, 50);
        return () => clearTimeout(t);
    }, [messages.length]);

    useEffect(() => {
        if (!fetchingMessages && messages.length > 0) {
            setTimeout(() => scrollToBottom('auto'), 200);
        }
    }, [fetchingMessages]);

    useEffect(() => { initChatStore(navigate); }, [initChatStore, navigate]);

    useEffect(() => {
        setActiveConversationId(conversationId ?? null);
        // Don't let a deck generated for the previous conversation leak into this one.
        setIsExportPptOpen(false);
        usePptStore.getState().reset();
    }, [conversationId, setActiveConversationId]);

    const handleNewChat = () => {
        setActiveConversationId(null);
        navigate('/');
        setIsMobileSidebarOpen(false);
    };

    // ── Loading dots ──────────────────────────────────────────────────────────
    const LoadingMessage = ({ statusText }: { statusText?: string }) => (
        <div className="flex items-center gap-4 text-secondary">
            <div className="relative">
                <div className="w-3 h-3 bg-cogitx-purple rounded-full animate-pulse" />
                <div className="absolute inset-0 animate-spin" style={{ animationDuration: '3s' }}>
                    {[{ top: '-4px', left: '50%', transform: 'translateX(-50%)' }, { bottom: '-4px', left: '50%', transform: 'translateX(-50%)' }, { left: '-4px', top: '50%', transform: 'translateY(-50%)' }, { right: '-4px', top: '50%', transform: 'translateY(-50%)' }].map((s, i) => (
                        <div key={i} className="absolute w-1.5 h-1.5 bg-cogitx-purple rounded-full opacity-70" style={s} />
                    ))}
                </div>
            </div>
            <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-fg-muted">
                    {statusText || 'Sending...'}
                </span>
                <div className="flex space-x-0.5">
                    {[0, 200, 400].map(d => (
                        <div key={d} className="w-1 h-1 bg-cogitx-purple rounded-full animate-bounce"
                            style={{ animationDelay: `${d}ms`, animationDuration: '1.4s' }} />
                    ))}
                </div>
            </div>
        </div>
    );

    // ── Bell Button ───────────────────────────────────────────────────────────
    const BellButton = () => (
        <div className="relative inline-flex items-center">
            <button
                onClick={anomaly.handleBellClick}
                disabled={!anomaly.anomalyModalData}
                title={anomaly.anomalyModalData ? 'View anomaly report' : anomaly.wsStatus === 'connecting' ? 'Connecting...' : 'No alerts yet'}
                className={`relative flex items-center justify-center w-9 h-9 rounded-full border transition-all duration-200
                    ${anomaly.unreadCount > 0
                        ? 'border-red-500 text-red-500 bg-red-500/10 hover:bg-red-500/20 cursor-pointer hover:scale-110'
                        : anomaly.anomalyModalData
                            ? 'border-default text-secondary hover:text-primary bg-transparent cursor-pointer'
                            : 'border-transparent text-secondary bg-transparent cursor-not-allowed opacity-40'}`}
            >
                <BellIcon className="w-5 h-5" />
                {anomaly.unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-4.5 h-4.5 px-1 flex items-center justify-center rounded-full bg-red-500 text-white text-[10px] font-bold leading-none shadow-sm">
                        {anomaly.unreadCount > 9 ? '9+' : anomaly.unreadCount}
                    </span>
                )}
            </button>
            <span title={anomaly.wsStatus} className={`absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full border border-white pointer-events-none
                ${anomaly.wsStatus === 'connected' ? 'bg-green-500' : anomaly.wsStatus === 'connecting' ? 'bg-yellow-400 animate-pulse' : 'bg-red-500 animate-pulse'}`} />
        </div>
    );

    if (fetchingMessages) {
        return (
            <div style={{ height: `${viewportHeight}px` }} className="bg-primary flex w-full">
                <div className="hidden md:flex md:shrink-0"><Sidebar /></div>
                <div className="text-center h-full w-full flex flex-col items-center justify-center">
                    <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-cogitx-purple mb-4" />
                    <h2 className="text-xl font-semibold text-primary mb-2">Loading Messages</h2>
                    <p className="text-secondary">Please wait while we load the messages...</p>
                </div>
            </div>
        );
    }

    const handleToggleMobileSidebar = () => setIsMobileSidebarOpen(p => !p);
    const handleCloseMobileSidebar = () => setIsMobileSidebarOpen(false);

    const chatInputBlock = (
        <>
            <div className="border border-default rounded-xl shadow-sm backdrop-blur-sm">
                <ChatInput
                    ref={chatInputRef}
                    onSendMessage={handleSendMessage}
                    isLoading={disableInput}
                    onStop={stopGeneration}
                    message={message}
                    setMessage={setMessage}
                />
            </div>
            {isDimensionsLoading ? (
                <div className="flex items-center gap-2 text-xs py-1">
                    <div className="h-3 w-48 rounded bg-secondary/60 animate-pulse" />
                </div>
            ) : mentionHint ? (
                <div className="flex items-center gap-2 text-xs py-1 text-primary">
                    <span>💡</span>
                    <span>Type <strong className="text-primary">@</strong> {mentionHint}</span>
                </div>
            ) : null}
        </>
    );

    return (
        <div style={{ height: `${viewportHeight}px` }} className="flex w-full bg-primary overflow-hidden">
            <div className="hidden md:flex md:shrink-0"><Sidebar /></div>
            <Sidebar isOpen={isMobileSidebarOpen} onClose={handleCloseMobileSidebar} isMobile={true} />

            {/* Modals — sit above everything */}
            <AnomalyModal
                isOpen={anomaly.isAnomalyModalOpen}
                data={anomaly.anomalyModalData}
                onClose={anomaly.handleCloseAnomalyModal}
            />
            <InsightsModal
                isOpen={anomaly.isInsightsModalOpen}
                data={anomaly.insightsData}
                loading={anomaly.insightsLoading}
                error={anomaly.insightsError}
                selectedInsight={anomaly.selectedInsight}
                onSelectInsight={anomaly.setSelectedInsight}
                onClose={anomaly.handleCloseInsightsModal}
            />
            {activeConversationId && (
                <ExportPptModal
                    isOpen={isExportPptOpen}
                    conversationId={activeConversationId}
                    chatTitle={chatTitle}
                    onClose={() => setIsExportPptOpen(false)}
                />
            )}

            <main className="flex-1 flex flex-col bg-primary relative min-h-0">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-default px-4 py-3 bg-primary">
                    {/* min-w-0: a long title is cut short (ChatHeader truncates it) instead of pushing the buttons off screen. */}
                    <div className="flex min-w-0 flex-1 items-center gap-4">
                        <ChatHeader title={chatTitle} onNewChat={handleNewChat} onToggleSidebar={handleToggleMobileSidebar} />
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                        <ExportPptButton
                            disabled={!activeConversationId || messages.length === 0}
                            onClick={() => setIsExportPptOpen(true)}
                        />
                        <BellButton />
                        {/* Just the "+" on a phone, so the conversation title keeps some room. */}
                        <button onClick={handleNewChat} aria-label="New chat"
                            className="flex items-center gap-2 px-3.5 sm:px-4 py-2 bg-btn-black hover:bg-btn-black-hover text-white rounded-full text-sm font-medium transition-colors shrink-0">
                            <span>+</span> <span className="hidden sm:inline">New Chat</span>
                        </button>
                    </div>
                </div>

                {isEmptyState ? (
                    // New conversation: greeting + input centered together on the page,
                    // instead of an empty scroll area with the input pinned at the bottom.
                    <div className="flex-1 w-full flex items-center justify-center px-2.5 md:px-6">
                        <div className="w-full max-w-2xl -translate-y-12">
                            <WelcomeMessage />
                            {chatInputBlock}
                        </div>
                    </div>
                ) : (
                    <>
                        <div ref={scrollContainerRef} className="flex-1 w-full overflow-y-auto scrollbar-cogitx min-h-0">
                            <div ref={messagesColumnRef} className="max-w-4xl mx-auto md:px-6 px-2.5 pt-6">
                                <div className="space-y-6 pb-4">
                                    {visibleMessages.map((msg) => {
                                        const index = messages.indexOf(msg);
                                        return (
                                            <div
                                                key={msg.client_id}
                                                ref={(el) => { messageRefs.current[msg.client_id] = el; }}
                                                style={{ scrollMarginTop: MESSAGE_SCROLL_MARGIN }}
                                            >
                                                <ChatMessage
                                                    setMessage={setMessage}
                                                    message={msg}
                                                    messageIndex={index}
                                                    showSaveChart={true}
                                                    showActions={true}
                                                    isLastAIMessage={index === messages.length - 1 && msg.role === 'ai'}
                                                    onFollowUpClick={handleFocusInput}
                                                    hasAnomaly={anomaly.insightsMap.has(index)}
                                                    anomalyData={anomaly.insightsMap.get(index) || null}
                                                    onAnomalyClick={anomaly.openInsightsModal}
                                                />
                                            </div>
                                        );
                                    })}
                                    {disableInput && messages.length > 0 && messages[messages.length - 1].role === 'human' && (
                                        <div className="flex justify-start">
                                            <div className="max-w-3xl bg-card border border-default rounded-2xl px-6 py-4 shadow-sm">
                                                <LoadingMessage statusText={messages.find(m => (m as any).toStream)?.statusText} />
                                            </div>
                                        </div>
                                    )}

                                    <div ref={messagesEndRef} className="h-1" />
                                </div>
                            </div>

                            {/* Blank room after a fresh, still short answer (see chatScroll.ts); not content. */}
                            <div ref={tailRef} aria-hidden="true" style={{ height: tailHeight }} />

                            {/* A zero-height row stuck to the bottom edge of the scroll area, so the arrow always
                                sits just above the input and never depends on how tall the input is. */}
                            <div className="sticky bottom-3 z-10 h-0">
                                {showScrollButton && (
                                    <button onClick={() => scrollToBottom('smooth')}
                                        className="absolute bottom-0 left-1/2 -translate-x-1/2 cursor-pointer bg-card border border-default rounded-full p-2 shadow-md hover:shadow-lg transition-all duration-200 hover:bg-secondary/5 group"
                                        aria-label="Scroll to bottom">
                                        <svg className="w-4 h-4 text-primary group-hover:text-cogitx-purple transition-colors duration-200"
                                            fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                                        </svg>
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="w-full md:px-6 px-2.5 pb-2 pt-2 bg-primary shrink-0">
                            <div className="max-w-4xl mx-auto">
                                {chatInputBlock}
                            </div>
                        </div>
                    </>
                )}
            </main>
        </div>
    );
};

export default ChatPage;
