// src/store/userAccessStore.ts
//
// The Users page: the accounts the filter and search match, and what is being done to one of them. Only the newest
// list request counts (typing in the search box sends several), and a row changes in place when it is blocked, so the
// list does not jump.

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import * as service from '../services/userAccessService';
import type { Account, GuestCredentials, SignInFilter } from '../types/userAccess';

type ListStatus = 'idle' | 'loading' | 'ready' | 'error';

interface UserAccessState {
    accounts: Account[];
    // How many accounts match (the list holds the first 200).
    total: number;
    status: ListStatus;
    error: string | null;
    filter: SignInFilter;
    search: string;
    // Rows with a block / unblock in flight.
    busyIds: Record<string, true>;

    setFilter: (filter: SignInFilter) => void;
    setSearch: (search: string) => void;
    fetchAccounts: () => Promise<void>;
    addGuest: (email: string, password?: string) => Promise<GuestCredentials>;
    resetPassword: (guestId: string, password?: string) => Promise<GuestCredentials>;
    setActive: (accountId: string, isActive: boolean) => Promise<void>;
    reset: () => void;
}

const initial = () => ({
    accounts: [] as Account[],
    total: 0,
    status: 'idle' as ListStatus,
    error: null as string | null,
    filter: 'all' as SignInFilter,
    search: '',
    busyIds: {} as Record<string, true>,
});

// A list request that is no longer the newest is ignored when it answers.
let latestRequest = 0;

export const useUserAccessStore = create<UserAccessState>()(
    devtools((set, get) => ({
        ...initial(),

        setFilter: (filter) => set({ filter }, false, 'userAccess/setFilter'),
        setSearch: (search) => set({ search }, false, 'userAccess/setSearch'),

        fetchAccounts: async () => {
            const request = ++latestRequest;
            const { filter, search } = get();
            // What is on screen stays while it reloads; the page shows a loader only for the first load.
            set({ status: 'loading', error: null }, false, 'userAccess/fetch');
            try {
                const { accounts, total } = await service.fetchAccounts({ search, signIn: filter });
                if (request !== latestRequest) return;
                set({ accounts, total, status: 'ready' }, false, 'userAccess/fetched');
            } catch (error) {
                if (request !== latestRequest) return;
                set({ status: 'error', error: error instanceof Error ? error.message : "Couldn't load the users." }, false, 'userAccess/fetchFailed');
            }
        },

        addGuest: async (email, password) => {
            const credentials = await service.createGuest(email, password);
            // The new guest belongs in the list (it is the newest); load it again so the count and filters stay true.
            void get().fetchAccounts();
            return credentials;
        },

        resetPassword: async (guestId, password) => service.resetGuestPassword(guestId, password),

        setActive: async (accountId, isActive) => {
            set((state) => ({ busyIds: { ...state.busyIds, [accountId]: true } }), false, 'userAccess/busy');
            try {
                const updated = await service.setAccountActive(accountId, isActive);
                set((state) => ({ accounts: state.accounts.map((account) => (account.id === accountId ? updated : account)) }), false, 'userAccess/updated');
            } finally {
                set((state) => {
                    const busyIds = { ...state.busyIds };
                    delete busyIds[accountId];
                    return { busyIds };
                }, false, 'userAccess/idle');
            }
        },

        reset: () => {
            latestRequest++;
            set(initial(), false, 'userAccess/reset');
        },
    }), { name: 'UserAccessStore' }),
);
