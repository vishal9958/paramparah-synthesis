// src/pages/UsersPage.tsx
//
// For the superadmin: everyone who can sign in. Microsoft users join by signing in; guests are people added here, who
// sign in with an email and a password the superadmin shares. Either kind can be blocked and unblocked (not yourself),
// and a guest can be given a new password. A Microsoft user's role comes from Azure AD, so it is shown, not edited.

import React, { useEffect, useRef, useState } from 'react';
import { Ban, Search, UserPlus, Users as UsersIcon } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import withChatLayout, { type WithChatLayoutProps } from '../components/layout/ChatLayout';
import ConfirmationModal from '../components/ui/ConfirmationModal';
import { useToast } from '../components/ui/ToastProvider';
import AccountsList from '../components/users/AccountsList';
import GuestDialog, { type GuestDialogTarget } from '../components/users/GuestDialog';
import { displayName } from '../components/users/accountView';
import { useUserAccessStore } from '../store/userAccessStore';
import type { Account, SignInFilter } from '../types/userAccess';

const FILTERS: { value: SignInFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'microsoft', label: 'Microsoft' },
    { value: 'password', label: 'Guests' },
];

// How long the search box waits after a keystroke before asking the server.
const SEARCH_DELAY_MS = 250;

const Skeleton = () => (
    <div className="overflow-hidden rounded-xl border border-default bg-card" aria-busy="true" aria-label="Loading users">
        {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex animate-pulse items-center gap-4 border-b border-default px-4 py-4 last:border-b-0">
                <div className="flex-1 space-y-2"><div className="h-3 w-40 rounded bg-secondary" /><div className="h-2.5 w-56 rounded bg-secondary" /></div>
                <div className="hidden h-5 w-32 rounded-full bg-secondary md:block" />
            </div>
        ))}
    </div>
);

const UsersPage: React.FC<WithChatLayoutProps> = ({ onToggleSidebar }) => {
    const { toast } = useToast();
    const accounts = useUserAccessStore((s) => s.accounts);
    const total = useUserAccessStore((s) => s.total);
    const status = useUserAccessStore((s) => s.status);
    const error = useUserAccessStore((s) => s.error);
    const filter = useUserAccessStore((s) => s.filter);
    const search = useUserAccessStore((s) => s.search);
    const busyIds = useUserAccessStore((s) => s.busyIds);
    const setFilter = useUserAccessStore((s) => s.setFilter);
    const setSearch = useUserAccessStore((s) => s.setSearch);
    const fetchAccounts = useUserAccessStore((s) => s.fetchAccounts);
    const setActive = useUserAccessStore((s) => s.setActive);

    const [dialog, setDialog] = useState<GuestDialogTarget | null>(null);
    const [toBlock, setToBlock] = useState<Account | null>(null);
    const [blocking, setBlocking] = useState(false);

    // The first load is at once; typing in the search box waits a moment so each keystroke is not a request.
    const loadedOnce = useRef(false);
    useEffect(() => {
        const timer = window.setTimeout(() => { void fetchAccounts(); }, loadedOnce.current ? SEARCH_DELAY_MS : 0);
        loadedOnce.current = true;
        return () => window.clearTimeout(timer);
    }, [search, filter, fetchAccounts]);

    const unblock = async (account: Account) => {
        try {
            await setActive(account.id, true);
            toast.success(`${displayName(account)} can sign in again.`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Couldn't unblock this user.");
        }
    };

    const confirmBlock = async () => {
        if (!toBlock) return;
        setBlocking(true);
        try {
            await setActive(toBlock.id, false);
            toast.success(`${displayName(toBlock)} is blocked.`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Couldn't block this user.");
        } finally {
            setBlocking(false);
            setToBlock(null);
        }
    };

    const firstLoad = status === 'idle' || (status === 'loading' && accounts.length === 0);
    const failedToLoad = status === 'error' && accounts.length === 0;

    return (
        <main className="flex h-full flex-1 flex-col overflow-hidden bg-primary">
            <PageHeader
                onToggleSidebar={onToggleSidebar}
                leftContent={
                    <h1 className="flex items-center gap-2 text-lg font-bold text-primary md:text-2xl">
                        <UsersIcon className="h-6 w-6 text-cogitx-purple" />
                        Users
                    </h1>
                }
                rightContent={
                    <button
                        type="button"
                        onClick={() => setDialog({ mode: 'add' })}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-3.5 py-2 text-sm font-medium text-white hover:bg-btn-black-hover"
                    >
                        <UserPlus size={15} aria-hidden="true" /> Add guest
                    </button>
                }
            />

            <div className="flex-1 overflow-y-auto p-4 scrollbar-cogitx md:p-6">
                <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
                    <p className="text-sm text-secondary">
                        Everyone who can sign in. Microsoft users appear the first time they sign in. Guests are people you add here: they sign in with an email
                        and a password you share with them.
                    </p>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="relative sm:w-80">
                            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
                            <input
                                type="search"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Search by name or email"
                                aria-label="Search users"
                                className="w-full rounded-lg border border-default bg-input py-2 pl-9 pr-3 text-sm text-primary placeholder:text-secondary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                            />
                        </div>
                        <div role="radiogroup" aria-label="Show" className="inline-flex self-start rounded-lg border border-default bg-secondary p-0.5">
                            {FILTERS.map((option) => {
                                const selected = option.value === filter;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        onClick={() => setFilter(option.value)}
                                        className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-all ${selected ? 'bg-card text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {status === 'error' && accounts.length > 0 && (
                        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
                            <span>{error}</span>
                            <button type="button" onClick={() => void fetchAccounts()} className="shrink-0 cursor-pointer font-medium underline">Try again</button>
                        </div>
                    )}

                    {firstLoad && <Skeleton />}

                    {failedToLoad && (
                        <div role="alert" className="flex flex-col items-center rounded-xl border border-default px-6 py-14 text-center">
                            <p className="text-sm font-semibold text-primary">{error ?? "Couldn't load the users."}</p>
                            <button type="button" onClick={() => void fetchAccounts()} className="mt-4 cursor-pointer rounded-lg border border-default px-4 py-2 text-sm text-primary hover:bg-hover">Try again</button>
                        </div>
                    )}

                    {!firstLoad && !failedToLoad && (
                        <>
                            <AccountsList
                                accounts={accounts}
                                busyIds={busyIds}
                                filter={filter}
                                search={search}
                                onBlock={setToBlock}
                                onUnblock={(account) => void unblock(account)}
                                onNewPassword={(account) => setDialog({ mode: 'reset', account })}
                                onAddGuest={() => setDialog({ mode: 'add' })}
                            />
                            {accounts.length > 0 && (
                                <p className="px-1 text-xs text-secondary">
                                    {total > accounts.length ? `Showing the first ${accounts.length} of ${total}. Search to narrow the list.` : `${total} ${total === 1 ? 'user' : 'users'}`}
                                </p>
                            )}
                        </>
                    )}
                </div>
            </div>

            <GuestDialog target={dialog} onClose={() => setDialog(null)} />

            <ConfirmationModal
                isOpen={toBlock !== null}
                onClose={() => setToBlock(null)}
                onConfirm={() => void confirmBlock()}
                title={toBlock ? `Block ${displayName(toBlock)}?` : 'Block this user?'}
                message={toBlock ? `${toBlock.email} will not be able to sign in, and any open session ends. You can unblock them at any time.` : ''}
                confirmText="Block"
                variant="danger"
                icon={Ban}
                isLoading={blocking}
            />
        </main>
    );
};

// Named, so fast refresh can see the file's export is a component.
const UsersPageWithLayout = withChatLayout(UsersPage);

export default UsersPageWithLayout;
