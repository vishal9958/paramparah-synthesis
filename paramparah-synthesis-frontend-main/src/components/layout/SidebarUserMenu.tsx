// src/components/layout/SidebarUserMenu.tsx
//
// The bottom of the sidebar: only the signed-in user. Everything else (Settings, and Chat Logs and Users for the
// superadmin) is in the menu the user opens by clicking it, so the sidebar's footer stays one row tall.

import { useEffect, useRef, useState } from 'react';
import { ChevronsUpDown, LogOut, LogsIcon, Settings, Users } from 'lucide-react';

interface SidebarUserMenuProps {
    name?: string;
    email?: string;
    // Chat Logs (every user's conversations) is for the admin only.
    canViewChatLogs: boolean;
    // So is the Users page: who can sign in, guests, blocking.
    canManageUsers: boolean;
    // The narrow rail of a collapsed sidebar: only the avatar, with the menu opening beside it.
    compact: boolean;
    loggingOut: boolean;
    onOpenSettings: () => void;
    onOpenChatLogs: () => void;
    onOpenUsers: () => void;
    onLogout: () => void;
    // Starts with the menu open (for rendering it without a click).
    initiallyOpen?: boolean;
}

const SidebarUserMenu = ({
    name, email, canViewChatLogs, canManageUsers, compact, loggingOut, onOpenSettings, onOpenChatLogs, onOpenUsers, onLogout, initiallyOpen = false,
}: SidebarUserMenuProps) => {
    const [isOpen, setIsOpen] = useState(initiallyOpen);
    const containerRef = useRef<HTMLDivElement>(null);

    // Closes on a click anywhere else, and on Escape.
    useEffect(() => {
        if (!isOpen) return;
        const onMouseDown = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) setIsOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', onMouseDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onMouseDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [isOpen]);

    const choose = (action: () => void) => () => {
        setIsOpen(false);
        action();
    };

    const displayName = name || 'Analyst';

    return (
        <div ref={containerRef} className="relative shrink-0 mt-auto border-t border-default p-2">
            {isOpen && (
                <div
                    role="menu"
                    aria-label="Account menu"
                    className={`absolute z-50 rounded-lg border border-default bg-card p-1 shadow-md
                        ${compact ? 'bottom-2 left-full ml-2 w-56' : 'bottom-full left-2 right-2 mb-1'}`}
                >
                    <MenuItem icon={<Settings size={16} />} label="Settings" onClick={choose(onOpenSettings)} />
                    {canViewChatLogs && <MenuItem icon={<LogsIcon size={16} />} label="Chat Logs" onClick={choose(onOpenChatLogs)} />}
                    {canManageUsers && <MenuItem icon={<Users size={16} />} label="Users" onClick={choose(onOpenUsers)} />}
                    <div className="my-1 border-t border-default" />
                    <MenuItem
                        icon={<LogOut size={16} className="text-red-500" />}
                        label={loggingOut ? 'Logging out...' : 'Log Out'}
                        onClick={choose(onLogout)}
                    />
                </div>
            )}

            <button
                type="button"
                onClick={() => setIsOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                title={compact ? displayName : undefined}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-menu-hover
                    ${compact ? 'justify-center' : ''} ${isOpen ? 'bg-menu-active' : ''}`}
            >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black-70 text-[10px] font-bold text-white shadow-sm">
                    {displayName.charAt(0).toUpperCase()}
                </div>
                {!compact && (
                    <>
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium leading-tight text-primary">{displayName}</div>
                            <div className="truncate text-xs leading-tight text-secondary">{email || 'cogitx.com'}</div>
                        </div>
                        <ChevronsUpDown size={16} className="shrink-0 text-secondary" aria-hidden="true" />
                    </>
                )}
            </button>
        </div>
    );
};

const MenuItem = ({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) => (
    <button
        type="button"
        role="menuitem"
        onClick={onClick}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-fg-primary transition-colors hover:bg-menu-hover"
    >
        <span className="shrink-0 text-fg-muted">{icon}</span>
        {label}
    </button>
);

export default SidebarUserMenu;
