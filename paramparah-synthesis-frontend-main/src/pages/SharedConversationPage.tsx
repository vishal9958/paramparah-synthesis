import { useEffect, useState, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import ChatMessage from '../components/chat/ChatMessage';
import { MessageSquare, Share2, Copy, Download, Printer } from 'lucide-react';
import { useChatStore } from '../store/chatStore';
import type { SharedConversationData } from '../types';


const SharedConversationPage = () => {
    const [conversationData, setConversationData] = useState<SharedConversationData | null>(null);

    const messagesEndRef = useRef<HTMLDivElement>(null);

    const params = useParams<{ conversationId: string }>();
    const [queryParams] = useSearchParams();

    const { getSharedConversation, sharedConversation, fetchingConversations, error } = useChatStore();

    useEffect(() => {
        if (params && params.conversationId && queryParams.get('share_token')) {
            getSharedConversation(params.conversationId, queryParams.get('share_token') || '');
        }

    }, [queryParams]);

    useEffect(() => {
        if (sharedConversation) {
            setConversationData(sharedConversation);
        }
    }, [sharedConversation]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [conversationData]);

    const handlePrint = () => {
        window.print();
    };

    const copyCurrentUrl = () => {
        navigator.clipboard.writeText(window.location.href);
        // You can add a toast notification here
    };

    const handleDownloadConversation = () => {
        if (!conversationData) return;

        // Create a text version of the conversation
        const conversationText = conversationData.messages
            .map(msg => `${msg.role.toUpperCase()}: ${msg.content}`)
            .join('\n\n');

        const blob = new Blob([conversationText], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${conversationData.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    if (fetchingConversations || (!conversationData && !error)) {
        return (
            <div className="min-h-screen bg-primary flex items-center justify-center">
                <div className="text-center">
                    <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-cogitx-purple mb-4"></div>
                    <h2 className="text-xl font-semibold text-primary mb-2">Loading Conversation</h2>
                    <p className="text-secondary">Please wait while we fetch the shared conversation...</p>
                </div>
            </div>
        );
    }

    if (error || !conversationData) {
        return (
            <div className="min-h-screen bg-primary flex items-center justify-center">
                <div className="text-center max-w-md">
                    <div className="bg-card rounded-full p-6 mb-6 inline-block shadow-sm border border-default">
                        <MessageSquare className="w-12 h-12 text-red-500" />
                    </div>
                    <h2 className="text-2xl font-bold text-primary mb-4">Conversation Not Found</h2>
                    <p className="text-secondary mb-6">
                        {error || 'The conversation you\'re looking for doesn\'t exist or is no longer publicly available.'}
                    </p>
                    <button
                        onClick={() => window.location.href = '/'}
                        className="bg-cogitx-purple hover:bg-cogitx-purple-hover text-white px-6 py-3 rounded-lg font-medium transition-colors duration-200"
                    >
                        Go to Homepage
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-secondary scrollbar-cogitx- flex flex-col">
            {/* Header */}
            <header className="bg-card shadow-sm border-b border-default sticky top-0 z-10">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between h-16">
                        {/* Logo/Brand */}
                        <div className="flex items-center gap-3">
                            <div className="relative">
                                <div className="w-10 h-10 bg-gradient-to-br from-cogitx-purple-400 to-cogitx-purple-600 rounded-full flex items-center justify-center">
                                    <MessageSquare size={20} className="text-white" />
                                </div>
                                <div className="absolute -top-1 -right-1 w-4 h-4 bg-gradient-to-br from-cogitx-purple-300 to-cogitx-purple-500 rounded-full flex items-center justify-center">
                                    <Share2 size={10} className="text-white" />
                                </div>
                            </div>
                            <div>
                                <h1 className="text-lg font-bold text-primary">CogitX AI Synthesis</h1>
                                <p className="text-xs text-secondary">Shared Conversation</p>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-2">
                            <button
                                onClick={copyCurrentUrl}
                                className="hidden sm:flex items-center gap-2 px-3 py-2 bg-input hover:bg-hover text-secondary hover:text-primary rounded-lg transition-all duration-200"
                                title="Copy Link"
                            >
                                <Copy size={16} />
                                <span className="text-sm">Copy</span>
                            </button>

                            <button
                                onClick={handleDownloadConversation}
                                className="hidden sm:flex items-center gap-2 px-3 py-2 bg-input hover:bg-hover text-secondary hover:text-primary rounded-lg transition-all duration-200"
                                title="Download Conversation"
                            >
                                <Download size={16} />
                                <span className="text-sm">Download</span>
                            </button>

                            <button
                                onClick={handlePrint}
                                className="flex items-center gap-2 px-3 py-2 bg-cogitx-purple hover:bg-cogitx-purple-hover text-white rounded-lg transition-all duration-200"
                                title="Print Conversation"
                            >
                                <Printer size={16} />
                                <span className="text-sm hidden sm:inline">Print</span>
                            </button>
                        </div>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex flex-col bg-primary flex-1">
                {/* Conversation Header Info */}
                <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6">
                    <div className="bg-card rounded-lg shadow-sm border border-default p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex-1">
                                <h1 className="text-2xl sm:text-3xl font-bold text-primary mb-2">
                                    {conversationData.title}
                                </h1>
                                <div className="flex flex-wrap items-center gap-4 text-sm text-secondary">
                                    <div className="flex items-center gap-2">
                                        <div className="w-2 h-2 bg-cogitx-purple rounded-full"></div>
                                        <span>{conversationData.messages.length} messages</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <MessageSquare size={16} />
                                        <span>Created: {new Date(conversationData.created_at).toLocaleDateString()}</span>
                                    </div>

                                </div>
                            </div>

                            {/* Mobile Actions */}
                            <div className="flex sm:hidden items-center gap-2">
                                <button
                                    onClick={copyCurrentUrl}
                                    className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-input hover:bg-hover text-secondary hover:text-primary rounded-lg transition-all duration-200"
                                >
                                    <Copy size={16} />
                                    <span className="text-sm">Copy</span>
                                </button>
                                <button
                                    onClick={handleDownloadConversation}
                                    className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-input hover:bg-hover text-secondary hover:text-primary rounded-lg transition-all duration-200"
                                >
                                    <Download size={16} />
                                    <span className="text-sm">Download</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Messages Container */}
                <div className="flex-1 w-full overflow-y-auto">
                    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-8">
                        {conversationData.messages.length > 0 ? (
                            <div className="space-y-6">
                                {conversationData.messages.map((msg, index) => (
                                    <ChatMessage
                                        key={msg.id || `msg-${index}`}
                                        message={{ ...msg, client_id: msg.id }}
                                        showSaveChart={false}
                                        showActions={false}
                                        setMessage={() => { }}

                                    />
                                ))}
                                <div ref={messagesEndRef} />
                            </div>
                        ) : (
                            <div className="flex items-center justify-center py-16">
                                <div className="text-center">
                                    <MessageSquare className="w-16 h-16 text-secondary mx-auto mb-4" />
                                    <h3 className="text-lg font-semibold text-primary mb-2">
                                        No Messages
                                    </h3>
                                    <p className="text-secondary">
                                        This conversation appears to be empty.
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Footer Info */}
                <div className="w-full border-t border-default bg-card">
                    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                            <div className="flex items-center gap-2 text-sm text-secondary">
                                <MessageSquare size={16} />
                                <span>This conversation was shared from CogitX Synthesis</span>
                            </div>
                            <div className="flex items-center gap-4 text-sm text-secondary">
                                <button
                                    onClick={() => window.location.href = '/'}
                                    className="hover:text-cogitx-purple transition-colors"
                                >
                                    Try CogitX Synthesis
                                </button>
                                <span>•</span>
                                <span>AI-powered business insights</span>
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            {/* Print Styles */}
            <style>{`
                @media print {
                    header, footer, .no-print {
                        display: none !important;
                    }
                    .bg-secondary {
                        background: white !important;
                    }
                    .bg-card {
                        background: white !important;
                        border: 1px solid #e5e7eb !important;
                    }
                    .bg-primary {
                        background: white !important;
                    }
                }
            `}</style>
        </div>
    );
};

export default SharedConversationPage;