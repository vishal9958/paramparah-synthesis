// src/components/chat/ChatHistory.tsx
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Trash2, Share2, Edit3, Check, X, Loader2, Pin, PinOff } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useChatStore } from '../../store/chatStore';
import ConfirmationModal, { useModal } from '../ui/ConfirmationModal';
import ShareModal from '../ui/ShareModal';
import { useAuthStore } from '../../store/authStore';
import type { ConversationInfo } from '../../types';
import { useToast } from '../ui/ToastProvider';
import useNavigateWithRedirect from '../../hooks/useNavigationWithRedirect';
import { useChatLogsStore } from '../../store/chatLogsStore';
import { splitPinned } from '../../utils/groupConversations';

interface ChatHistoryProps {
    conversations: ConversationInfo[];
    activeConversationId: string | null;
    onConversationSelect: (id: string) => void;
    fetchConversations: (skip?: number, limit?: number) => Promise<number>;
    fetchingConversations: boolean;
    isInitialConversationFetched: boolean;
    isChatLogsPage?: boolean;
    // How many conversations the server has in all (for the current search). Without it (the admin logs) the list
    // learns it has reached the end from a page that comes back short.
    total?: number;
    // A title search is applied: the list is the matches, flat (no Pinned heading).
    isSearching?: boolean;
}

interface ConversationItemProps {
    conversation: ConversationInfo;
    isChatLogsPage?: boolean;
    isActive: boolean;
    onSelect: (id: string) => void;
    onDelete: (id: string) => void;
    onShare: (id: string) => void;
    onRename: (id: string, newTitle: string) => void;
    onPin: (id: string, pinned: boolean) => void;
}

const ConversationItem = ({
    conversation,
    isChatLogsPage,
    isActive,
    onSelect,
    onDelete,
    onShare,
    onRename,
    onPin
}: ConversationItemProps) => {
    const [showMenu, setShowMenu] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editTitle, setEditTitle] = useState(conversation.title);
    const menuRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                setShowMenu(false);
            }
        };
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setShowMenu(false);
                buttonRef.current?.focus();
            }
        };
        if (showMenu) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('keydown', handleEscape);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [showMenu]);

    useEffect(() => {
        if (isEditing && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isEditing]);

    const formatRelativeTime = (dateString?: string) => {
        if (!dateString) return '';

        try {
            // Ensure it's treated as UTC
            const utcString = dateString.endsWith('Z') ? dateString : `${dateString}Z`;
            const date = new Date(utcString);

            const now = new Date();
            const diffMs = now.getTime() - date.getTime();
            const diffMins = Math.floor(diffMs / (1000 * 60));
            const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
            const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

            if (diffMins < 1) return 'Just now';
            if (diffMins < 60) return `${diffMins}m ago`;
            if (diffHours < 24) return `${diffHours}h ago`;
            if (diffDays < 7) return `${diffDays}d ago`;

            // Show local date in a friendly format
            return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        } catch {
            return '';
        }
    };


    const handleMenuClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        setShowMenu(!showMenu);
    };

    const handleDelete = (e: React.MouseEvent) => {
        e.stopPropagation();
        onDelete(conversation.id);
        setShowMenu(false);
    };

    const handleShare = (e: React.MouseEvent) => {
        e.stopPropagation();
        onShare(conversation.id);
        setShowMenu(false);
    };

    const handleRename = (e: React.MouseEvent) => {
        e.stopPropagation();
        setIsEditing(true);
        setShowMenu(false);
    };

    const handleSaveRename = () => {
        if (editTitle.trim() && editTitle.trim() !== conversation.title) {
            onRename(conversation.id, editTitle.trim());
        }
        setIsEditing(false);
    };

    const handleCancelRename = () => {
        setIsEditing(false);
        setEditTitle(conversation.title);
    };

    const handleKeyPress = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            handleSaveRename();
        } else if (e.key === 'Escape') {
            handleCancelRename();
        }
    };

    const handleConversationClick = () => {
        if (!isEditing) {
            onSelect(conversation.id);
        }
    };

    // Calculate menu position for portal
    const getMenuPosition = () => {
        if (!buttonRef.current) return { top: 0, left: 0 };

        const rect = buttonRef.current.getBoundingClientRect();
        const menuWidth = 176; // w-44 = 11rem = 176px
        const menuHeight = 120; // approximate height

        let top = rect.bottom + 4;
        let left = rect.right - menuWidth;

        // Adjust if menu would go off screen
        if (left < 8) left = 8;
        if (left + menuWidth > window.innerWidth - 8) {
            left = window.innerWidth - menuWidth - 8;
        }
        if (top + menuHeight > window.innerHeight - 8) {
            top = rect.top - menuHeight - 4;
        }

        return { top, left };
    };

    const pinned = !!conversation.pinned_at;
    const handlePin = (e: React.MouseEvent) => {
        e.stopPropagation();
        onPin(conversation.id, !pinned);
        setShowMenu(false);
    };

    return (
        <div
            className={`group relative flex items-center rounded-md border-l-2 transition-colors duration-150 ${isActive
                ? 'bg-menu-active border-black-70 text-fg-primary font-medium'
                : 'border-transparent text-fg-muted hover:bg-menu-hover hover:text-fg-primary'
                }`}
        >
            {isEditing ? (
                <div className="flex items-center gap-2 w-full px-3 py-2.5">
                    <input
                        ref={inputRef}
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={handleKeyPress}
                        aria-label="Chat title"
                        className="flex-1 bg-transparent border-b border-current text-current placeholder:text-current/60 focus:outline-none text-sm"
                        placeholder="Enter title..."
                    />
                    <button
                        onClick={handleSaveRename}
                        className="p-1.5 rounded-lg text-green-600 hover:bg-green-100 dark:text-green-400 dark:hover:bg-green-900/30 transition-colors"
                        title="Save"
                        aria-label="Save title"
                    >
                        <Check size={14} />
                    </button>
                    <button
                        onClick={handleCancelRename}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-900/30 transition-colors"
                        title="Cancel"
                        aria-label="Cancel renaming"
                    >
                        <X size={14} />
                    </button>
                </div>
            ) : (
                <>
                    {/* The row is a real button (Enter / Space, focus ring, announced as the current chat); the options
                        button beside it is a sibling, not inside it. */}
                    <button
                        type="button"
                        onClick={handleConversationClick}
                        aria-current={isActive ? 'page' : undefined}
                        title={conversation.title}
                        className="flex-1 min-w-0 cursor-pointer rounded-md px-3 py-2.5 pr-9 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black-30"
                    >
                        <div className="flex min-w-0 items-center gap-1.5">
                            {pinned && <Pin size={12} className="shrink-0 text-secondary" aria-label="Pinned" />}
                            <span className={`font-medium text-sm truncate ${isActive ? 'text-fg-primary' : 'text-inherit'}`}>
                                {conversation.title}
                            </span>
                        </div>
                        {conversation.updated_at && formatRelativeTime(conversation.updated_at) && (
                            <div className="text-xs mt-1 text-secondary">
                                {formatRelativeTime(conversation.updated_at)}
                            </div>
                        )}
                    </button>

                    {!isChatLogsPage && <button
                        ref={buttonRef}
                        type="button"
                        onClick={handleMenuClick}
                        aria-label="Chat options"
                        aria-haspopup="menu"
                        aria-expanded={showMenu}
                        className={`cursor-pointer absolute right-2 top-1/2 transform -translate-y-1/2 p-1.5 rounded-md transition-all duration-200 text-secondary hover:text-primary hover:bg-hover opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 ${showMenu ? 'opacity-100' : ''}`}
                    >
                        <MoreVertical size={16} />
                    </button>}
                </>
            )}

            {/* Render menu as portal */}
            {showMenu &&
                createPortal(
                    <div
                        ref={menuRef}
                        role="menu"
                        className="fixed w-44 bg-card border border-default rounded-lg shadow-lg p-1 z-[9999]"
                        style={getMenuPosition()}
                    >
                        <button
                            role="menuitem"
                            onClick={handlePin}
                            className="cursor-pointer w-full flex items-center gap-3 px-3 py-2 text-sm text-primary hover:bg-hover rounded-md transition-colors"
                        >
                            {pinned ? <PinOff size={14} /> : <Pin size={14} />}
                            {pinned ? 'Unpin chat' : 'Pin chat'}
                        </button>
                        <button
                            role="menuitem"
                            onClick={handleRename}
                            className="cursor-pointer w-full flex items-center gap-3 px-3 py-2 text-sm text-primary hover:bg-hover rounded-md transition-colors"
                        >
                            <Edit3 size={14} />
                            Rename
                        </button>
                        <button
                            role="menuitem"
                            onClick={handleShare}
                            className="cursor-pointer w-full flex items-center gap-3 px-3 py-2 text-sm text-primary hover:bg-hover rounded-md transition-colors"
                        >
                            <Share2 size={14} />
                            Share chat
                        </button>
                        <div className="border-t border-default my-1"></div>
                        <button
                            role="menuitem"
                            onClick={handleDelete}
                            className="cursor-pointer w-full flex items-center gap-3 px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors"
                        >
                            <Trash2 size={14} />
                            Delete
                        </button>
                    </div>,
                    document.body
                )}
        </div>
    );
};

// Loading skeleton component
const ConversationSkeleton = () => (
    <div className="animate-pulse px-3 py-3 rounded-md">
        <div className="flex items-center gap-3">
            <div className="flex-1">
                <div className="h-4 bg-hover rounded w-3/4 mb-2"></div>
                <div className="h-3 bg-hover rounded w-1/2"></div>
            </div>
        </div>
    </div>
);

// Initial loading component
const InitialLoader = () => (
    <div className="flex flex-col items-center justify-center py-12 px-4">
        <div className="relative">
            <div className="w-12 h-12 rounded-full border-4 border-cogitx-purple-200 dark:border-cogitx-purple-900"></div>
            <Loader2 className="absolute top-0 left-0 h-12 w-12 animate-spin text-cogitx-purple" />
        </div>
        <p className="text-sm text-secondary text-center mt-4 font-medium">Loading conversations...</p>
    </div>
);


const ChatHistory = ({ conversations, activeConversationId, onConversationSelect, fetchConversations, fetchingConversations, isInitialConversationFetched, isChatLogsPage = false, total, isSearching = false }: ChatHistoryProps) => {
    // Selectors, not the whole store: this list would otherwise re-render on every streamed token.
    const deleteConversation = useChatStore((s) => s.deleteConversation);
    const renameConversation = useChatStore((s) => s.renameConversation);
    const shareConversation = useChatStore((s) => s.shareConversation);
    const pinConversation = useChatStore((s) => s.pinConversation);

    const { user } = useAuthStore();
    const { isOpen: isDeleteModalOpen, openModal: openDeleteModal, closeModal: closeDeleteModal } = useModal();
    const [conversationToDelete, setConversationToDelete] = useState<string | null>(null);
    const [selectedConversation, setSelectedConversation] = useState<ConversationInfo | null>(null);
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [shareConversationLink, setShareConversationLink] = useState('');
    const [isDeleting, setIsDeleting] = useState(false);
    const [hasMoreConversations, setHasMoreConversations] = useState(true);
    const [isFetchingMore, setIsFetchingMore] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigateWithRedirect();
    const { toast } = useToast();
    const { selectedUserId, activeLogsTab, startDate, endDate } = useChatLogsStore(
        useShallow((s) => ({ selectedUserId: s.selectedUserId, activeLogsTab: s.activeLogsTab, startDate: s.startDate, endDate: s.endDate }))
    );

    const LIMIT_PER_PAGE = 20;

    // Initial fetch
    useEffect(() => {
        if (user && !isInitialConversationFetched) {
            fetchConversations(0, LIMIT_PER_PAGE)
        }
    }, [user, fetchConversations, isInitialConversationFetched]);

    useEffect(() => {
        setHasMoreConversations(true);
    }, [activeLogsTab, selectedUserId, startDate, endDate]);

    // With the server's total the list knows exactly whether there is more; without it (the admin logs) a short page says so.
    const hasMore = total === undefined ? hasMoreConversations : conversations.length < total;

    // Infinite scroll handler with debouncing to prevent multiple calls
    const handleScroll = useCallback(() => {
        const container = scrollContainerRef.current;
        if (!container || fetchingConversations || !hasMore || isFetchingMore) return;

        const { scrollTop, scrollHeight, clientHeight } = container;
        const threshold = 200; // Load more when 200px from bottom

        if (scrollHeight - scrollTop - clientHeight < threshold) {
            setIsFetchingMore(true);
            const currentCount = conversations.length;

            fetchConversations(currentCount, LIMIT_PER_PAGE).then((total_count: number) => {
                // Check if we got fewer conversations than requested, indicating no more data
                if ((currentCount) >= total_count) {
                    setHasMoreConversations(false);
                }
                setIsFetchingMore(false);
            }).catch(() => {
                setIsFetchingMore(false);
            });
        }
    }, [conversations.length, fetchingConversations, hasMore, fetchConversations, isFetchingMore]);

    // Attach scroll listener
    useEffect(() => {
        const container = scrollContainerRef.current;
        if (container) {
            container.addEventListener('scroll', handleScroll);
            return () => container.removeEventListener('scroll', handleScroll);
        }
    }, [handleScroll]);

    const handleDelete = (conversationId: string) => {
        setConversationToDelete(conversationId);
        openDeleteModal();
    };

    const handleConfirmDelete = async () => {
        if (!conversationToDelete) return;

        setIsDeleting(true);
        try {
            await deleteConversation(conversationToDelete);
            closeDeleteModal();
            setConversationToDelete(null);
            toast.success('Conversation deleted');

            if (activeConversationId === conversationToDelete) {
                navigate('/');
            }
        } catch (error) {
            console.error('Failed to delete conversation:', error);
            toast.error('Failed to delete conversation');
        } finally {
            setIsDeleting(false);
        }
    };

    const handleCancelDelete = () => {
        if (!isDeleting) {
            closeDeleteModal();
            setConversationToDelete(null);
        }
    };

    const handleRename = async (conversationId: string, newTitle: string) => {
        try {
            await renameConversation(conversationId, newTitle);
            toast.success('Chat renamed');
        } catch {
            toast.error('Failed to rename the chat');
        }
    };

    const handlePin = async (conversationId: string, pinned: boolean) => {
        try {
            await pinConversation(conversationId, pinned);
        } catch {
            toast.error(pinned ? 'Failed to pin the chat' : 'Failed to unpin the chat');
        }
    };

    // Pinned chats get their own heading at the top; everything else is one plain list. (Not while searching or in the
    // admin logs, which list what they have, flat.)
    const { pinned, others } = useMemo(() => splitPinned(conversations), [conversations]);
    const showPinned = !isChatLogsPage && !isSearching && pinned.length > 0;

    const renderItem = (convo: ConversationInfo) => (
        <ConversationItem
            key={convo.id}
            conversation={convo}
            isActive={activeConversationId === convo.id}
            onSelect={onConversationSelect}
            onDelete={handleDelete}
            onShare={handleShareConversation}
            onRename={handleRename}
            onPin={handlePin}
            isChatLogsPage={isChatLogsPage}
        />
    );

    const handleShareConversation = async (conversationId: string) => {
        const token = await shareConversation(conversationId);
        if (token) {
            setShareConversationLink(generateShareableLink(conversationId, token));
            setShareModalOpen(true);
            setSelectedConversation(conversations.find((c) => c.id === conversationId) || null);
        }
    };

    const generateShareableLink = (conversationId: string, token: string) => {
        return `${window.location.origin}/shared-conversation/${conversationId}?share_token=${token}`;
    };

    const shareViaEmail = async () => {
        if (!selectedConversation) return;
        const subject = encodeURIComponent(`Check out this conversation: ${selectedConversation.title}`);
        const token = await shareConversation(selectedConversation.id);
        if (token) {
            const body = encodeURIComponent(
                `I wanted to share this conversation with you: ${selectedConversation.title}\n\nView it here: ${generateShareableLink(selectedConversation.id, token)}`
            );
            window.open(`mailto:?subject=${subject}&body=${body}`);
        }
    };

    const shareViaWhatsApp = async () => {
        if (!selectedConversation) return;
        const token = await shareConversation(selectedConversation.id);
        if (token) {
            const text = encodeURIComponent(
                `Check out this conversation: ${selectedConversation.title}\n${generateShareableLink(selectedConversation.id, token)}`
            );
            window.open(`https://wa.me/?text=${text}`);
        }
    };

    const conversationToDeleteTitle = conversationToDelete
        ? conversations.find((c) => c.id === conversationToDelete)?.title
        : '';

    return (
        <>
            <div ref={scrollContainerRef} className="flex-1 min-h-0 p-2.5 overflow-y-auto scrollbar-cogitx-thin">


                {/* Show initial loader when first loading */}
                {!isInitialConversationFetched && fetchingConversations ? (
                    <InitialLoader />
                ) : (
                    <div className="space-y-1.5">
                        {conversations.length > 0 ? (
                            <>
                                {showPinned ? (
                                    <>
                                        <section aria-label="Pinned chats">
                                            <h3 className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-secondary">Pinned</h3>
                                            <div className="space-y-1.5">{pinned.map(renderItem)}</div>
                                        </section>
                                        {others.length > 0 && <div className="mx-3 border-t border-default" />}
                                        {others.map(renderItem)}
                                    </>
                                ) : (
                                    conversations.map(renderItem)
                                )}

                                {/* Show loading skeletons while fetching more */}
                                {isFetchingMore && (
                                    <>
                                        <ConversationSkeleton />
                                        <ConversationSkeleton />
                                    </>
                                )}

                                {/* Show end message when no more conversations */}
                                {!hasMore && conversations.length > LIMIT_PER_PAGE && (
                                    <div className="px-3 py-6 text-center">
                                        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-hover">
                                            <div className="w-1.5 h-1.5 rounded-full bg-secondary"></div>
                                            <span className="text-xs text-secondary font-medium">
                                                You've reached the end
                                            </span>
                                            <div className="w-1.5 h-1.5 rounded-full bg-secondary"></div>
                                        </div>
                                    </div>
                                )}
                            </>
                        ) : !fetchingConversations && isSearching ? (
                            <div className="px-3 py-12 text-center">
                                <p className="text-sm text-primary font-medium mb-1">No chats match your search</p>
                                <p className="text-xs text-secondary">Try another word from the title.</p>
                            </div>
                        ) : !fetchingConversations ? (
                            <div className="px-3 py-12 text-center">
                                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-cogitx-purple-100 dark:bg-cogitx-purple-900/20 mb-4">
                                    <svg
                                        className="w-8 h-8 text-cogitx-purple"
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                                        />
                                    </svg>
                                </div>
                                <p className="text-sm text-primary font-medium mb-1">No conversations yet</p>
                                <p className="text-xs text-secondary">Start a new chat to begin!</p>
                            </div>
                        ) : null}
                    </div>
                )}
            </div>

            {/* Render modals as portals to escape sidebar constraints */}
            {createPortal(
                <ConfirmationModal
                    isOpen={isDeleteModalOpen}
                    onClose={handleCancelDelete}
                    onConfirm={handleConfirmDelete}
                    title="Delete Conversation"
                    message={`Are you sure you want to delete "${conversationToDeleteTitle}"? This action cannot be undone.`}
                    confirmText="Delete"
                    cancelText="Cancel"
                    variant="danger"
                    isLoading={isDeleting}
                >
                    {conversationToDeleteTitle && (
                        <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/50 rounded-lg p-3 text-center">
                            <p className="text-sm text-red-800 dark:text-red-200 font-medium truncate">
                                "{conversationToDeleteTitle}"
                            </p>
                        </div>
                    )}
                </ConfirmationModal>,
                document.body
            )}

            {shareModalOpen &&
                selectedConversation &&
                createPortal(
                    <ShareModal
                        onClose={() => setShareModalOpen(false)}
                        selectedItem={selectedConversation}
                        shareViaEmail={shareViaEmail}
                        shareViaWhatsApp={shareViaWhatsApp}
                        shareLink={shareConversationLink}
                    />,
                    document.body
                )}
        </>
    );
};

export default ChatHistory;