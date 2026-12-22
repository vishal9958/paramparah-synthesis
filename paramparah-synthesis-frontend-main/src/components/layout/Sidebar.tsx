import { X, PanelLeft, Search, SquarePen, LayoutDashboard } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '../../store/chatStore';
import BrandLogo from '../ui/BrandLogo';
import { useLocation } from 'react-router-dom';
import ChatHistory from '../chat/ChatHistory';
import { useState, useRef, useEffect } from 'react';
import { useMsal } from '@azure/msal-react';
import { AzureAuthService } from '../../services/azureAuth';
import useNavigateWithRedirect from '../../hooks/useNavigationWithRedirect';
import ChatLogsFilter from '../chat/ChatLogsFilter';
import { useChatLogsStore } from '../../store/chatLogsStore';
import ViewSwitcher from './ViewSwitcher';
import SidebarUserMenu from './SidebarUserMenu';
import { useDebounce } from '../../hooks/useDebounce';

interface SidebarProps {
    isOpen?: boolean;
    onClose?: () => void;
    isMobile?: boolean;
}

const Sidebar = ({ isOpen = true, onClose, isMobile = false }: SidebarProps) => {
    const user = useAuthStore((state) => state.user);
    const logout = useAuthStore((state) => state.logout);

    // Selectors, not the whole stores: the sidebar would otherwise re-render on every streamed token.
    const {
        conversations, conversationsTotal, conversationSearch, activeConversationId, fetchConversations, searchConversations,
        fetchingConversations, isInitialConversationFetched,
    } = useChatStore(useShallow((s) => ({
        conversations: s.conversations, conversationsTotal: s.conversationsTotal, conversationSearch: s.conversationSearch,
        activeConversationId: s.activeConversationId, fetchConversations: s.fetchConversations, searchConversations: s.searchConversations,
        fetchingConversations: s.fetchingConversations, isInitialConversationFetched: s.isInitialConversationFetched,
    })));
    const {
        logsConversations, activeLogsConversationId, fetchLogsConversations, fetchLogsFeedbacks, setActiveLogsConversationId, fetchingLogsFeedbacks,
        activeLogsTab, fetchingLogsConversations, isInitialLogsConversationFetched, isInitialLogsFeedbackFetched,
    } = useChatLogsStore(useShallow((s) => ({
        logsConversations: s.logsConversations, activeLogsConversationId: s.activeLogsConversationId, fetchLogsConversations: s.fetchLogsConversations,
        fetchLogsFeedbacks: s.fetchLogsFeedbacks, setActiveLogsConversationId: s.setActiveLogsConversationId, fetchingLogsFeedbacks: s.fetchingLogsFeedbacks,
        activeLogsTab: s.activeLogsTab, fetchingLogsConversations: s.fetchingLogsConversations,
        isInitialLogsConversationFetched: s.isInitialLogsConversationFetched, isInitialLogsFeedbackFetched: s.isInitialLogsFeedbackFetched,
    })));

    const navigate = useNavigateWithRedirect();

    const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
        const saved = localStorage.getItem('cogitx-sidebar-collapsed');
        return saved ? JSON.parse(saved) : true;
    });
    // Title search of the chat list: the input opens from the search icon; the server filters (two characters or more).
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [searchText, setSearchText] = useState('');
    const debouncedSearch = useDebounce(searchText, 300);

    const sidebarRef = useRef<HTMLDivElement>(null);
    const { instance: msalInstance } = useMsal();
    const [loggingOut, setLoggingOut] = useState(false);
    const pathname = useLocation().pathname;
    const isChatLogsPage = pathname.startsWith('/chat-logs');


    const toggleCollapse = () => {
        const newState = !isCollapsed;
        setIsCollapsed(newState);
        localStorage.setItem('cogitx-sidebar-collapsed', JSON.stringify(newState));
    };
    const toggleSearch = () => {
        if (isSearchOpen) setSearchText('');
        setIsSearchOpen(!isSearchOpen);
    };

    useEffect(() => {
        void searchConversations(debouncedSearch);
    }, [debouncedSearch, searchConversations]);

    const handleConversationSelect = (id: string) => {
        let path = isChatLogsPage ? '/chat-logs' : '/chat';
        if (activeLogsTab === 'feedback' && isChatLogsPage) {
            setActiveLogsConversationId(id);
            return;
        }
        navigate(`${path}/${id}`);
        if (isMobile && onClose) {
            onClose();
        }
    };

    const handleLogout = async () => {
        setLoggingOut(true)

        if (user?.oid) {
            const azureAuth = new AzureAuthService(msalInstance);
            await azureAuth.signOut();
        }

        await logout();
        navigate('/login');
        if (isMobile && onClose) {
            onClose();
        }
        setLoggingOut(false)
    };

    const handleNavigation = (path: string) => {
        navigate(path);
        if (isMobile && onClose) {
            onClose();
        }
    };

    // Handle mobile backdrop click
    useEffect(() => {
        if (!isMobile) return;

        const handleClickOutside = (event: MouseEvent) => {
            if (sidebarRef.current && !sidebarRef.current.contains(event.target as Node)) {
                onClose?.();
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }

        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isMobile, isOpen, onClose]);

    // Prevent body scroll when mobile sidebar is open
    useEffect(() => {
        if (isMobile && isOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = 'unset';
        }

        return () => {
            document.body.style.overflow = 'unset';
        };
    }, [isMobile, isOpen]);

    const sidebarContent = (
        <div
            className={`flex h-full flex-col bg-secondary border-r border-default transition-all duration-300 ease-in-out relative z-40
                ${isMobile ? 'w-80' : isCollapsed ? 'w-16' : 'w-72'}`}
        >
            {/* 1. Header Area */}
            <div className={`flex items-center shrink-0 h-14 transition-all duration-300
                ${isCollapsed && !isMobile ? 'justify-center px-0' : 'justify-between px-3'}`}
            >
                <div className={`flex items-center gap-2 transition-all duration-300
                    ${isCollapsed && !isMobile ? 'opacity-0 scale-0 w-0' : 'opacity-100 scale-100'}`}
                >
                    <BrandLogo className="w-auto h-6" />
                    <div>
                        <h1 className="font-bold text-primary text-base">Synthesis</h1>
                    </div>
                </div>

                {!isMobile && (
                    <div className="flex items-center gap-0.5">
                        {!isCollapsed && !isChatLogsPage && (
                            <button
                                onClick={toggleSearch}
                                aria-label="Search chats"
                                aria-expanded={isSearchOpen}
                                className="p-1.5 rounded-md text-secondary hover:text-primary hover:bg-hover transition-all cursor-pointer"
                                title="Search chats"
                            >
                                <Search size={17} />
                            </button>
                        )}
                        <div className="relative group">
                            <button
                                onClick={toggleCollapse}
                                className="p-1.5 rounded-md text-secondary hover:text-primary hover:bg-hover transition-all cursor-pointer"
                            >
                                <PanelLeft size={18} />
                            </button>
                            {isCollapsed && (
                                <span className="absolute left-full ml-3 px-2 py-1.5 bg-gray-900 text-white text-[11px] rounded-md opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 shadow-sm transition-opacity">
                                    Expand Sidebar
                                </span>
                            )}
                        </div>
                    </div>
                )}

                {isMobile && (
                    <button onClick={onClose} className="p-2 rounded-lg text-secondary">
                        <X size={20} />
                    </button>
                )}
            </div>

            {/* 2. Global Actions */}
            <div className="px-3 space-y-1">
                {(!isCollapsed || isMobile) && (
                    <span className="block px-2 pb-1 text-[11px] font-semibold tracking-wide text-secondary uppercase">
                        Main
                    </span>
                )}
                <div className="flex flex-col gap-1">
                    <NavButton
                        icon={<SquarePen size={18} />}
                        label="New chat"
                        isActive={pathname === '/'}
                        isCollapsed={isCollapsed && !isMobile}
                        onClick={() => handleNavigation('/')}
                    />
                    <NavButton
                        icon={<LayoutDashboard size={18} />}
                        label="Dashboard"
                        isActive={pathname.startsWith('/dashboard')}
                        isCollapsed={isCollapsed && !isMobile}
                        onClick={() => handleNavigation('/dashboard')}
                    />
                </div>
            </div>

            {
                isChatLogsPage ? (
                    <>
                        <ViewSwitcher />
                        <ChatLogsFilter />
                    </>
                ) : null

            }



            {/* 3. Your Chats (Scrollable) */}
            {(!isCollapsed || isMobile) && (
                <div className="flex-1 flex flex-col min-h-0 mt-6 overflow-hidden">
                    <div className="px-4 mb-2 flex items-center justify-between">
                        <span className="text-[11px] font-semibold tracking-wide text-secondary uppercase">Your chats</span>
                        <div className="flex items-center gap-1.5">
                            {isMobile && !isChatLogsPage && (
                                <button
                                    onClick={toggleSearch}
                                    aria-label="Search chats"
                                    aria-expanded={isSearchOpen}
                                    className="p-1 rounded-md text-secondary hover:text-primary hover:bg-hover transition-all cursor-pointer"
                                >
                                    <Search size={15} />
                                </button>
                            )}
                            {(isChatLogsPage ? logsConversations : conversations).length > 0 && (
                                <span className="text-[10px] font-medium text-white bg-black-70 rounded-full px-1.5 py-0.5 min-w-[18px] text-center">
                                    {/* The real number of chats (of the matches, while searching), not the pages loaded so far. */}
                                    {isChatLogsPage ? logsConversations.length : Math.max(conversationsTotal, conversations.length)}
                                </span>
                            )}
                        </div>
                    </div>
                    {isSearchOpen && !isChatLogsPage && (
                        <div className="px-3 pb-2">
                            <div className="relative">
                                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-secondary" />
                                <input
                                    autoFocus
                                    type="text"
                                    value={searchText}
                                    onChange={(e) => setSearchText(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Escape') toggleSearch(); }}
                                    placeholder="Search chats"
                                    aria-label="Search chats by title"
                                    className="w-full rounded-md border border-default bg-card py-1.5 pl-8 pr-7 text-sm text-primary placeholder:text-secondary focus:border-black-30 focus:outline-none"
                                />
                                {searchText && (
                                    <button
                                        onClick={() => setSearchText('')}
                                        aria-label="Clear search"
                                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-secondary hover:text-primary cursor-pointer"
                                    >
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                    <div className="flex-1 min-h-0 flex flex-col">
                        <ChatHistory
                            conversations={isChatLogsPage ? logsConversations : conversations}
                            activeConversationId={isChatLogsPage ? activeLogsConversationId : activeConversationId}
                            onConversationSelect={handleConversationSelect}
                            fetchingConversations={isChatLogsPage ? activeLogsTab === 'feedback' ? fetchingLogsFeedbacks : fetchingLogsConversations : fetchingConversations}
                            isInitialConversationFetched={isChatLogsPage ? activeLogsTab === 'feedback' ? isInitialLogsFeedbackFetched : isInitialLogsConversationFetched : isInitialConversationFetched}
                            fetchConversations={isChatLogsPage ? activeLogsTab === 'feedback' ? fetchLogsFeedbacks : fetchLogsConversations : fetchConversations}
                            isChatLogsPage={isChatLogsPage}
                            total={isChatLogsPage ? undefined : conversationsTotal}
                            isSearching={!isChatLogsPage && !!conversationSearch}
                        />
                    </div>
                </div>
            )}

            {/* 4. Bottom Section: only the user; Settings and (for admins) Chat Logs are in its menu. */}
            <SidebarUserMenu
                name={user?.name}
                email={user?.email}
                canViewChatLogs={user?.role === 'superadmin'}
                canManageUsers={user?.role === 'superadmin'}
                compact={isCollapsed && !isMobile}
                loggingOut={loggingOut}
                onOpenSettings={() => handleNavigation('/settings')}
                onOpenChatLogs={() => handleNavigation('/chat-logs')}
                onOpenUsers={() => handleNavigation('/users')}
                onLogout={handleLogout}
            />
        </div>
    );

    if (isMobile) {
        return (
            <>
                {isOpen && <div className="fixed inset-0 bg-primary z-40 md:hidden transition-opacity" />}
                <div ref={sidebarRef} className={`fixed top-0 left-0 h-full z-50 transform transition-transform duration-300 md:hidden ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                    {sidebarContent}
                </div>
            </>
        );
    }

    return sidebarContent;
};

interface NavButtonProps {
    icon: React.ReactNode;
    label: string;
    isActive?: boolean;
    onClick: () => void;
    isCollapsed: boolean;
}

const NavButton = ({ icon, label, isActive, onClick, isCollapsed }: NavButtonProps) => (
    <div className="relative group">
        <button
            onClick={onClick}
            className={`w-full flex items-center rounded-md cursor-pointer transition-all gap-3 px-2 py-2
                ${isCollapsed ? 'justify-center' : ''}
                ${isActive ? 'bg-menu-active text-fg-primary font-medium' : 'text-fg-muted hover:bg-menu-hover hover:text-fg-primary'}`}
        >
            <div className={`shrink-0 ${isActive ? 'text-fg-primary' : 'text-fg-muted'}`}>
                {icon}
            </div>
            {!isCollapsed && (
                <span className="text-sm whitespace-nowrap truncate">
                    {label}
                </span>
            )}
        </button>

        {/* Tooltip */}
        {isCollapsed && (
            <span className="absolute left-full top-1/2 -translate-y-1/2 ml-3 px-2 py-1.5 bg-gray-900 text-white text-[11px] rounded-md opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 shadow-sm transition-opacity">
                {label}
            </span>
        )}
    </div>
);

export default Sidebar;