// What a row of the Users page says about an account, as plain text. No React here, so it can be tested on its own.
import { parseServerDate } from '../../utils/groupConversations';
import type { Account, SignInFilter } from '../../types/userAccess';

/** The badge for how the account signs in. A "Password" account that is not a guest is an older one with another role. */
export function signInLabel(account: Account): 'Microsoft' | 'Guest' | 'Password' {
    if (account.sign_in === 'microsoft') return 'Microsoft';
    return account.is_guest ? 'Guest' : 'Password';
}

/** The name to lead with: their name, else their email. */
export const displayName = (account: Account): string => account.name?.trim() || account.email;

export const roleLabel = (role: string): string => (role ? role.charAt(0).toUpperCase() + role.slice(1) : '');

/** "20 Oct 2026" in the reader's own format; empty when the backend did not say. */
export function addedLabel(createdAt: string | null): string {
    const date = parseServerDate(createdAt);
    return date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

export interface EmptyState {
    title: string;
    hint: string;
    // The empty state of a list nobody has been added to offers the way to add someone.
    offersAddGuest: boolean;
}

/** What to say when nothing is listed: no match for a search, or nobody of that kind yet. */
export function emptyState(filter: SignInFilter, search: string): EmptyState {
    const term = search.trim();
    if (term) return { title: `No users match "${term}"`, hint: 'Check the spelling, or search by part of an email or name.', offersAddGuest: false };
    if (filter === 'password') {
        return { title: 'No guests yet', hint: 'Add a guest to let someone outside Microsoft sign-in use the portal with an email and password.', offersAddGuest: true };
    }
    if (filter === 'microsoft') return { title: 'No Microsoft users yet', hint: 'They appear here the first time they sign in with Microsoft.', offersAddGuest: false };
    return { title: 'No users yet', hint: 'People appear here when they sign in with Microsoft, or when you add them as guests.', offersAddGuest: true };
}

/** The text a superadmin shares with a guest: where to sign in, and the credentials. */
export function credentialsMessage(email: string, password: string, origin: string): string {
    return `Sign in at ${origin}/login\nEmail: ${email}\nPassword: ${password}`;
}
