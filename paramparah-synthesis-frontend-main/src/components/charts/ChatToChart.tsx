/* eslint-disable @typescript-eslint/no-unused-vars */
import { useEffect, useRef, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '../../../components/ui/dialog';
import ChatMessage from '../chat/ChatMessage';
import ChatInput, { type ChatInputRef } from '../chat/ChatInput';
import { useChatStore } from '../../store/chatStore';
import { useNavigate } from 'react-router-dom';

const CHART_CONVERSATION_ID = 'd0d6eab4-7c1c-41b2-b8af-2fe125ac2c05';

const ChatToChart: React.FC = () => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const chatInputRef = useRef<ChatInputRef>(null);
    const [showScrollButton, setShowScrollButton] = useState(false);
    const [message, setMessage] = useState('');
    const navigate = useNavigate();

    const {
        messages,
        // isLoading,
        disableInput,
        sendMessage,
        setActiveConversationId,
        init: initChatStore,
        fetchingMessages,
    } = useChatStore();

    // ─── Init ─────────────────────────────────────────────────────────────────

    useEffect(() => {
        initChatStore(navigate);
    }, [initChatStore, navigate]);

    useEffect(() => {
        setActiveConversationId(CHART_CONVERSATION_ID);
    }, [setActiveConversationId]);

    // ─── Scroll helpers (same as ChatPage) ───────────────────────────────────

    const scrollToBottom = (behavior: 'smooth' | 'auto' = 'smooth') => {
        if (messagesEndRef.current && scrollContainerRef.current) {
            const scrollContainer = scrollContainerRef.current;
            if (behavior === 'auto') {
                scrollContainer.scrollTop = scrollContainer.scrollHeight - scrollContainer.clientHeight;
            } else {
                messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
            }
        }
    };

    const checkScrollPosition = () => {
        if (scrollContainerRef.current) {
            const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
            const isAtBottom = scrollTop + clientHeight >= scrollHeight - 100;
            setShowScrollButton(!isAtBottom && messages.length > 0);
        }
    };

    const handleSendMessage = async (msg: string) => {
        await sendMessage(msg);
    };

    const handleScrollButtonClick = () => {
        scrollToBottom('smooth');
        setShowScrollButton(false);
    };

    const handleFocusInput = () => {
        chatInputRef.current?.focus();
    };

    useEffect(() => {
        const scrollContainer = scrollContainerRef.current;
        if (scrollContainer) {
            scrollContainer.addEventListener('scroll', checkScrollPosition);
            return () => scrollContainer.removeEventListener('scroll', checkScrollPosition);
        }
    }, [messages.length]);

    useEffect(() => {
        if (messages.length === 0) return;
        const timeoutId = setTimeout(() => {
            scrollToBottom('smooth');
            setShowScrollButton(false);
        }, 50);
        return () => clearTimeout(timeoutId);
    }, [messages.length]);

    useEffect(() => {
        if (!fetchingMessages && messages.length > 0) {
            setTimeout(() => {
                scrollToBottom('auto');
                setShowScrollButton(false);
            }, 200);
        }
    }, [fetchingMessages]);

    // ─── Loading indicator (copied from ChatPage) ─────────────────────────────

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

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <Dialog>
            <DialogTrigger asChild>
                <button className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-sm transition-all text-secondary hover:text-primary">
                    <MessageCircle className="w-3.5 h-3.5" />
                    Chat
                </button>
            </DialogTrigger>

            <DialogContent className="sm:max-w-4xl h-[70vh] border border-default flex flex-col p-0 gap-0 overflow-hidden">
                <DialogHeader className="px-5 pt-4 pb-3 border-b border-default flex-shrink-0">
                    <DialogTitle className="text-sm font-semibold text-primary">Chart Chat</DialogTitle>
                </DialogHeader>

                {/* Messages — mirrors ChatPage message list, no welcome branch */}
                <div ref={scrollContainerRef} className="flex-1 w-full overflow-y-auto scrollbar-cogitx min-h-0 relative">
                    <div className="max-w-4xl mx-auto px-4 pt-4">
                        <div className="space-y-6 pb-4">
                            {messages.map((msg, index) => (
                                <ChatMessage
                                    key={msg.client_id}
                                    setMessage={setMessage}
                                    message={msg}
                                    showSaveChart={true}
                                    showActions={true}
                                    isLastAIMessage={index === messages.length - 1 && msg.role === 'ai'}
                                    onFollowUpClick={handleFocusInput}
                                />
                            ))}
                            {disableInput && messages.length > 0 && messages[messages.length - 1].role === 'human' && (
                                <div className="flex justify-start">
                                    <div className="max-w-3xl bg-card border border-default rounded-2xl px-6 py-4 shadow-sm">
                                        <LoadingMessage />
                                    </div>
                                </div>
                            )}
                            <div ref={messagesEndRef} className="h-1" />
                        </div>
                    </div>

                    {/* Scroll to bottom button */}
                    {showScrollButton && (
                        <div className="sticky bottom-4 flex justify-center z-10">
                            <button
                                onClick={handleScrollButtonClick}
                                className="cursor-pointer bg-card border border-default rounded-full p-2 shadow-md hover:shadow-lg transition-all duration-200 hover:bg-secondary group"
                                aria-label="Scroll to bottom"
                            >
                                <svg
                                    className="w-4 h-4 text-primary group-hover:text-cogitx-purple transition-colors duration-200"
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                    xmlns="http://www.w3.org/2000/svg"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                                </svg>
                            </button>
                        </div>
                    )}
                </div>

                {/* Input — same as ChatPage */}
                <div className="w-full px-4 pb-3 pt-2 bg-primary flex-shrink-0 border-t border-default">
                    <div className="border border-default rounded-2xl shadow-sm backdrop-blur-sm">
                        <ChatInput
                            ref={chatInputRef}
                            onSendMessage={handleSendMessage}
                            isLoading={disableInput}
                            message={message}
                            setMessage={setMessage}
                        />
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default ChatToChart;
export { ChatToChart as ChatTochart };