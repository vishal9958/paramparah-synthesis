import { useEffect, useRef, useState } from 'react';
import Sidebar from '../components/layout/Sidebar';
import ChatMessage from '../components/chat/ChatMessage';
import { useParams } from 'react-router-dom';
import ChatHeader from '../components/layout/ChatHeader';
import useNavigateWithRedirect from '../hooks/useNavigationWithRedirect';
import { useChatLogsStore } from '../store/chatLogsStore';

const ChatLogsPage = () => {
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
    const [showScrollButton, setShowScrollButton] = useState(false);
    const [viewportHeight, setViewportHeight] = useState(window.innerHeight);

    const { conversationId } = useParams<{ conversationId: string }>();
    const navigate = useNavigateWithRedirect();

    const {
        logsMessages,
        isLoading,
        setActiveLogsConversationId,
        init: initChatStore,
        logsConversations,
        activeLogsConversationId,
        fetchingLogsMessages,
    } = useChatLogsStore();

    const activeConversation = logsConversations.find(c => c.id === activeLogsConversationId);
    const chatTitle = activeConversation?.title || 'New Conversation';

    // Handle viewport height changes for mobile browsers
    useEffect(() => {
        const handleResize = () => {
            // Use visualViewport if available (better for mobile)
            if (window.visualViewport) {
                setViewportHeight(window.visualViewport.height);
            } else {
                setViewportHeight(window.innerHeight);
            }
        };

        // Listen to both resize and visualViewport resize
        window.addEventListener('resize', handleResize);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', handleResize);
        }

        // Initial call
        handleResize();

        return () => {
            window.removeEventListener('resize', handleResize);
            if (window.visualViewport) {
                window.visualViewport.removeEventListener('resize', handleResize);
            }
        };
    }, []);

    const scrollToBottom = (behavior: 'smooth' | 'auto' = 'smooth') => {
        if (messagesEndRef.current && scrollContainerRef.current) {
            const scrollContainer = scrollContainerRef.current;

            if (behavior === 'auto') {
                const targetScrollTop = scrollContainer.scrollHeight - scrollContainer.clientHeight;
                scrollContainer.scrollTop = targetScrollTop;
            } else {
                messagesEndRef.current.scrollIntoView({
                    behavior: 'smooth',
                    block: 'end'
                });
            }
        }
    };

    const checkScrollPosition = () => {
        if (scrollContainerRef.current) {
            const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
            const isAtBottom = scrollTop + clientHeight >= scrollHeight - 100; // 100px threshold
            setShowScrollButton(!isAtBottom && logsMessages.length > 0);
        }
    };

    const handleScrollButtonClick = () => {
        scrollToBottom('smooth');
        setShowScrollButton(false);
    };

    // Handle scroll events to show/hide button
    useEffect(() => {
        const scrollContainer = scrollContainerRef.current;
        if (scrollContainer) {
            scrollContainer.addEventListener('scroll', checkScrollPosition);
            return () => scrollContainer.removeEventListener('scroll', checkScrollPosition);
        }
    }, [logsMessages.length]);

    // Scroll when new messages are added
    useEffect(() => {
        if (logsMessages.length === 0) return;
        // Only scroll if user is at the bottom
        const timeoutId = setTimeout(() => {
            scrollToBottom('smooth');
            setShowScrollButton(false);
        }, 50);

        return () => clearTimeout(timeoutId);

    }, [logsMessages.length]);

    // Initial load scroll
    useEffect(() => {
        if (!fetchingLogsMessages && logsMessages.length > 0) {
            setTimeout(() => {
                scrollToBottom('auto');
                setShowScrollButton(false);
            }, 200);
        }
    }, [fetchingLogsMessages]);

    // Initialize chat store
    useEffect(() => {
        initChatStore(navigate);
    }, [initChatStore, navigate]);

    // Handle conversation changes
    useEffect(() => {
        if (conversationId) {
            setActiveLogsConversationId(conversationId);
        } else {
            setActiveLogsConversationId(null);
        }
    }, [conversationId, setActiveLogsConversationId]);

    const handleNewChat = () => {
        setActiveLogsConversationId(null);
        navigate('/');
        setIsMobileSidebarOpen(false);
    };

    const LoadingMessage = () => (
        <div className="flex items-center gap-4 text-secondary">
            <div className="relative">
                <div className="w-3 h-3 bg-cogitx-purple rounded-full animate-pulse"></div>
                <div className="absolute inset-0 animate-spin" style={{ animationDuration: '3s' }}>
                    <div className="absolute w-1.5 h-1.5 bg-cogitx-purple rounded-full opacity-70" style={{ top: '-4px', left: '50%', transform: 'translateX(-50%)' }}></div>
                    <div className="absolute w-1.5 h-1.5 bg-cogitx-purple rounded-full opacity-70" style={{ bottom: '-4px', left: '50%', transform: 'translateX(-50%)' }}></div>
                    <div className="absolute w-1.5 h-1.5 bg-cogitx-purple rounded-full opacity-70" style={{ left: '-4px', top: '50%', transform: 'translateY(-50%)' }}></div>
                    <div className="absolute w-1.5 h-1.5 bg-cogitx-purple rounded-full opacity-70" style={{ right: '-4px', top: '50%', transform: 'translateY(-50%)' }}></div>
                </div>
                <div className="absolute inset-0 animate-spin" style={{ animationDuration: '2s', animationDirection: 'reverse' }}>
                    <div className="absolute w-1 h-1 bg-cogitx-purple rounded-full opacity-40" style={{ top: '-6px', right: '2px' }}></div>
                    <div className="absolute w-1 h-1 bg-cogitx-purple rounded-full opacity-40" style={{ bottom: '-6px', left: '2px' }}></div>
                </div>
            </div>
            <div className="flex items-center gap-2">
                <span className="text-sm font-medium bg-gradient-to-r from-cogitx-purple to-yellow-300 bg-clip-text text-transparent">Thinking</span>
                <div className="flex space-x-0.5">
                    <div className="w-1 h-1 bg-cogitx-purple rounded-full animate-bounce" style={{ animationDelay: '0ms', animationDuration: '1.4s' }}></div>
                    <div className="w-1 h-1 bg-cogitx-purple rounded-full animate-bounce" style={{ animationDelay: '200ms', animationDuration: '1.4s' }}></div>
                    <div className="w-1 h-1 bg-cogitx-purple rounded-full animate-bounce" style={{ animationDelay: '400ms', animationDuration: '1.4s' }}></div>
                </div>
            </div>
        </div>
    );

    if (fetchingLogsMessages) {
        return (
            <div style={{ height: `${viewportHeight}px` }} className="bg-primary flex w-full">
                <div className="hidden md:flex md:flex-shrink-0 "><Sidebar /></div>
                <div className="text-center h-full w-full flex flex-col items-center justify-center">
                    <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-cogitx-purple mb-4"></div>
                    <h2 className="text-xl font-semibold text-primary mb-2">Loading Messages</h2>
                    <p className="text-secondary">Please wait while we load the messages...</p>
                </div>
            </div>
        );
    }

    const handleToggleMobileSidebar = () => setIsMobileSidebarOpen(!isMobileSidebarOpen);
    const handleCloseMobileSidebar = () => setIsMobileSidebarOpen(false);

    return (
        <div style={{ height: `${viewportHeight}px` }} className="flex w-full bg-primary overflow-hidden">
            <div className="hidden md:flex md:flex-shrink-0 "><Sidebar /></div>
            <Sidebar isOpen={isMobileSidebarOpen} onClose={handleCloseMobileSidebar} isMobile={true} />

            <main className="flex-1 flex flex-col bg-primary relative min-h-0">
                <ChatHeader title={chatTitle} onNewChat={handleNewChat} onToggleSidebar={handleToggleMobileSidebar} />

                <div ref={scrollContainerRef} className="flex-1 w-full overflow-y-auto scrollbar-cogitx min-h-0">
                    <div className={`max-w-4xl mx-auto md:px-6 px-2.5 ${logsMessages.length === 0 && !isLoading ? 'h-full' : 'pt-6'}`}>
                        {logsMessages.length === 0 && !isLoading ? (
                            <div className='flex items-center justify-center h-full'>
                                <p className='text-secondary text-sm'>
                                    Select Conversation to view Message Logs
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-6 pb-4">
                                {logsMessages.map((msg) => (
                                    <ChatMessage key={msg.client_id} setMessage={() => { }} message={msg} showSaveChart={false} showActions={false} />
                                ))}
                                {logsMessages.length > 0 && logsMessages[logsMessages.length - 1].role === 'human' && (
                                    <div className="flex justify-start">
                                        <div className="max-w-3xl bg-card border border-default rounded-2xl px-6 py-4 shadow-sm">
                                            <LoadingMessage />
                                        </div>
                                    </div>
                                )}
                                <div ref={messagesEndRef} className="h-1" />

                            </div>
                        )}
                    </div>
                </div>

                {/* Scroll to bottom button */}
                {showScrollButton && (
                    <div className="absolute bottom-24 right-1/2 z-10 transform translate-x-1/2">
                        <button
                            onClick={handleScrollButtonClick}
                            className="cursor-pointer bg-card border border-default rounded-full p-2 shadow-md hover:shadow-lg transition-all duration-200 hover:bg-secondary/5 group"
                            aria-label="Scroll to bottom"
                        >
                            <svg
                                className="w-4 h-4 text-primary group-hover:text-cogitx-purple transition-colors duration-200"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                                xmlns="http://www.w3.org/2000/svg"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M19 14l-7 7m0 0l-7-7m7 7V3"
                                />
                            </svg>
                        </button>
                    </div>
                )}
            </main>
        </div>
    );
};

export default ChatLogsPage;