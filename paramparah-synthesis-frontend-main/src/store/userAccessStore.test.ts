import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/userAccessService', () => ({
    fetchAccounts: vi.fn(), createGuest: vi.fn(), resetGuestPassword: vi.fn(), setAccountActive: vi.fn(), changeOwnPassword: vi.fn(),
}));

import * as service from '../services/userAccessService';
import { UserAccessError, type Account, type AccountList } from '../types/userAccess';
import { useUserAccessStore } from './userAccessStore';

const api = vi.mocked(service);
const state = () => useUserAccessStore.getState();

const account = (id: string, over: Partial<Account> = {}): Account => ({
    id, email: `${id}@example.com`, name: null, role: 'user', sign_in: 'password', is_guest: true, is_active: true, is_self: false,
    created_at: '2026-10-20T09:00:00', ...over,
});
const list = (accounts: Account[], total = accounts.length): AccountList => ({ accounts, total });

// A promise the test settles by hand.
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    vi.resetAllMocks();
    useUserAccessStore.getState().reset();
});

describe('loading the list', () => {
    it('asks with the filter and the search, and keeps the total', async () => {
        api.fetchAccounts.mockResolvedValue(list([account('a')], 41));
        state().setFilter('password');
        state().setSearch('  ann ');
        await state().fetchAccounts();
        expect(api.fetchAccounts).toHaveBeenCalledWith({ search: '  ann ', signIn: 'password' });
        expect(state().accounts.map((a) => a.id)).toEqual(['a']);
        expect(state().total).toBe(41);
        expect(state().status).toBe('ready');
    });

    it('keeps what is on screen while it reloads', async () => {
        api.fetchAccounts.mockResolvedValueOnce(list([account('a')]));
        await state().fetchAccounts();
        const second = deferred<AccountList>();
        api.fetchAccounts.mockReturnValueOnce(second.promise);
        const reloading = state().fetchAccounts();
        expect(state().status).toBe('loading');
        expect(state().accounts).toHaveLength(1);
        second.resolve(list([account('a'), account('b')]));
        await reloading;
        expect(state().accounts).toHaveLength(2);
    });

    it('only the newest request counts, even if an older one answers last', async () => {
        const slow = deferred<AccountList>();
        api.fetchAccounts.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(list([account('new')]));
        const first = state().fetchAccounts();
        await state().fetchAccounts();
        slow.resolve(list([account('old')]));
        await first;
        expect(state().accounts.map((a) => a.id)).toEqual(['new']);
    });

    it('keeps the old list and says why when a reload fails', async () => {
        api.fetchAccounts.mockResolvedValueOnce(list([account('a')]));
        await state().fetchAccounts();
        api.fetchAccounts.mockRejectedValueOnce(new UserAccessError("Couldn't load the users."));
        await state().fetchAccounts();
        expect(state().status).toBe('error');
        expect(state().error).toBe("Couldn't load the users.");
        expect(state().accounts).toHaveLength(1);
    });
});

describe('adding a guest', () => {
    it('returns the credentials for the dialog and loads the list again', async () => {
        const credentials = { account: account('g'), password: 'Abcd-1234-xyz' };
        api.createGuest.mockResolvedValue(credentials);
        api.fetchAccounts.mockResolvedValue(list([account('g')]));
        await expect(state().addGuest('g@example.com', 'Abcd-1234-xyz')).resolves.toBe(credentials);
        expect(api.createGuest).toHaveBeenCalledWith('g@example.com', 'Abcd-1234-xyz');
        await flush();
        expect(api.fetchAccounts).toHaveBeenCalledTimes(1);
        expect(state().accounts.map((a) => a.id)).toEqual(['g']);
    });

    it('passes the refusal on (a duplicate email) and does not reload', async () => {
        api.createGuest.mockRejectedValue(new UserAccessError('A user with this email already exists.', 409));
        await expect(state().addGuest('g@example.com')).rejects.toThrow('already exists');
        expect(api.fetchAccounts).not.toHaveBeenCalled();
    });
});

describe('a new password', () => {
    it('returns the credentials and leaves the list alone', async () => {
        const credentials = { account: account('g'), password: 'New-pass-77' };
        api.resetGuestPassword.mockResolvedValue(credentials);
        await expect(state().resetPassword('g')).resolves.toBe(credentials);
        expect(api.resetGuestPassword).toHaveBeenCalledWith('g', undefined);
        expect(api.fetchAccounts).not.toHaveBeenCalled();
    });
});

describe('blocking and unblocking', () => {
    it('marks the row busy, then replaces it in place', async () => {
        api.fetchAccounts.mockResolvedValue(list([account('a'), account('b')]));
        await state().fetchAccounts();
        const request = deferred<Account>();
        api.setAccountActive.mockReturnValueOnce(request.promise);
        const blocking = state().setActive('b', false);
        expect(state().busyIds).toEqual({ b: true });
        request.resolve(account('b', { is_active: false }));
        await blocking;
        expect(state().busyIds).toEqual({});
        expect(state().accounts.map((a) => [a.id, a.is_active])).toEqual([['a', true], ['b', false]]);
    });

    it('clears the busy mark and rethrows when it fails, leaving the row as it was', async () => {
        api.fetchAccounts.mockResolvedValue(list([account('a')]));
        await state().fetchAccounts();
        api.setAccountActive.mockRejectedValue(new UserAccessError("You can't change your own access.", 400));
        await expect(state().setActive('a', false)).rejects.toThrow("own access");
        expect(state().busyIds).toEqual({});
        expect(state().accounts[0].is_active).toBe(true);
    });
});

describe('reset', () => {
    it('forgets everything, and an answer still in flight is ignored', async () => {
        const slow = deferred<AccountList>();
        api.fetchAccounts.mockReturnValueOnce(slow.promise);
        const loading = state().fetchAccounts();
        state().reset();
        slow.resolve(list([account('late')]));
        await loading;
        expect(state().accounts).toEqual([]);
        expect(state().status).toBe('idle');
    });
});
