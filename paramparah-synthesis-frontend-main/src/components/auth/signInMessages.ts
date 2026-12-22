// What the login page tells the user when signing in fails. The backend's reason is used only where it is a sentence meant
// for the user ("Incorrect email or password", "Inactive user"); anything else it says (a token library's wording, a
// stack of causes) is replaced by a plain line, so nothing technical reaches the screen.

export type SignInMethod = 'password' | 'microsoft';

interface ErrorLike {
    response?: { status?: number; data?: { detail?: unknown } };
    message?: unknown;
}

export const BLOCKED_MESSAGE = 'Your access has been blocked. Please contact your administrator.';
export const NO_CONNECTION_MESSAGE = "We can't reach the server. Check your connection and try again.";
const SERVER_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';
const GENERIC: Record<SignInMethod, string> = {
    password: "We couldn't sign you in. Please check your email and password and try again.",
    microsoft: "We couldn't sign you in with Microsoft. Please try again.",
};

/** The message for a failed request to the sign-in endpoints (an axios error). */
export function describeSignInError(method: SignInMethod, error: unknown): string {
    const response = (error as ErrorLike | undefined)?.response;
    if (!response) return NO_CONNECTION_MESSAGE;

    const status = response.status ?? 0;
    if (status >= 500) return SERVER_MESSAGE;

    const detail = typeof response.data?.detail === 'string' ? response.data.detail.trim() : '';
    if (/inactive/i.test(detail)) return BLOCKED_MESSAGE;
    if (/incorrect email or password/i.test(detail)) return 'Incorrect email or password.';
    return GENERIC[method];
}

/**
 * The message for a Microsoft sign-in that failed before it reached the backend (the popup was closed or blocked, or the
 * library gave up). Returns null when the user simply backed out: that is not an error to show.
 */
export function describeMicrosoftClientError(error: unknown): string | null {
    const message = typeof (error as ErrorLike | undefined)?.message === 'string' ? (error as { message: string }).message : '';
    if (/cancel/i.test(message)) return null;
    // These two are already written for the user by AzureAuthService.
    if (/popup was blocked/i.test(message) || /timed out/i.test(message)) return message;
    return GENERIC.microsoft;
}
