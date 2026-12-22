// src/types/userAccess.ts
//
// The Users page: every account, and the guests who sign in with an email and password. Mirrors
// paramparah-backend app/schemas/admin.py (AdminAccount, GuestCredentials).

// How an account signs in: with Microsoft (no password stored) or with a password (a guest, or an older password account).
export type SignInKind = 'microsoft' | 'password';
export type SignInFilter = 'all' | SignInKind;

export interface Account {
    id: string;
    email: string;
    name: string | null;
    role: string;
    sign_in: SignInKind;
    // A password account with the plain "user" role: the ones the page adds and can give a new password.
    is_guest: boolean;
    // false = blocked
    is_active: boolean;
    // the signed-in superadmin's own row
    is_self: boolean;
    created_at: string | null;
}

export interface AccountList {
    // How many match the filter and search; `accounts` holds the first 200 of them.
    total: number;
    accounts: Account[];
}

// The one response that carries a password in the clear: the superadmin copies it and shares it.
export interface GuestCredentials {
    account: Account;
    password: string;
}

export class UserAccessError extends Error {
    readonly status?: number;
    constructor(message: string, status?: number) {
        super(message);
        this.name = 'UserAccessError';
        this.status = status;
    }
}
