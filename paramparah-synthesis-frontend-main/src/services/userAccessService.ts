// src/services/userAccessService.ts
//
// The Users page and password endpoints (paramparah-backend app/api/endpoints/admin.py and user.py) as plain async
// functions. A refusal becomes a UserAccessError carrying the backend's sentence ("A user with this email already
// exists."), so the screen can say what went wrong instead of a generic failure.
import apiClient from '../api/axios';
import { UserAccessError, type Account, type AccountList, type GuestCredentials, type SignInFilter } from '../types/userAccess';

const FALLBACK = 'Something went wrong. Please try again.';
const NO_CONNECTION = "Can't reach the server. Check your connection and try again.";

/** What went wrong, from an axios error: the backend's `detail` is a sentence (or, for a bad body, a list of problems). */
export function toUserAccessError(error: unknown, fallback = FALLBACK): UserAccessError {
    const response = (error as { response?: { status?: number; data?: { detail?: unknown } } } | undefined)?.response;
    if (!response) return new UserAccessError(NO_CONNECTION);
    const detail = response.data?.detail;
    if (typeof detail === 'string' && detail) return new UserAccessError(detail, response.status);
    // A body the backend rejected (422): the first problem, without the field path.
    if (Array.isArray(detail) && detail.length > 0) {
        const first = detail[0] as { msg?: unknown };
        if (typeof first?.msg === 'string' && first.msg) return new UserAccessError(first.msg.replace(/^Value error, /, ''), response.status);
    }
    return new UserAccessError(fallback, response.status);
}

async function run<T>(request: () => Promise<T>, fallback?: string): Promise<T> {
    try {
        return await request();
    } catch (error) {
        throw toUserAccessError(error, fallback);
    }
}

export interface AccountQuery {
    search?: string;
    signIn?: SignInFilter;
    limit?: number;
}

export const fetchAccounts = ({ search, signIn = 'all', limit = 200 }: AccountQuery = {}): Promise<AccountList> =>
    run(async () => {
        const { data } = await apiClient.get<AccountList>('/admin/accounts', {
            params: { sign_in: signIn, limit, ...(search?.trim() ? { search: search.trim() } : {}) },
        });
        return { total: data.total ?? (data.accounts ?? []).length, accounts: data.accounts ?? [] };
    }, "Couldn't load the users.");

// An empty password asks the server to generate one.
export const createGuest = (email: string, password?: string): Promise<GuestCredentials> =>
    run(async () => (await apiClient.post<GuestCredentials>('/admin/guests', { email, ...(password ? { password } : {}) })).data, "Couldn't add this guest.");

export const resetGuestPassword = (guestId: string, password?: string): Promise<GuestCredentials> =>
    run(async () => (await apiClient.post<GuestCredentials>(`/admin/guests/${guestId}/password`, password ? { password } : {})).data, "Couldn't set a new password.");

export const setAccountActive = (accountId: string, isActive: boolean): Promise<Account> =>
    run(async () => (await apiClient.patch<Account>(`/admin/accounts/${accountId}`, { is_active: isActive })).data,
        isActive ? "Couldn't unblock this user." : "Couldn't block this user.");

export const changeOwnPassword = (currentPassword: string, newPassword: string): Promise<void> =>
    run(async () => {
        await apiClient.post('/users/me/password', { current_password: currentPassword, new_password: newPassword });
    }, "Couldn't change your password.");
