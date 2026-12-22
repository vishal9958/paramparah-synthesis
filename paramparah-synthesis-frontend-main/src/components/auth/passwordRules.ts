// The rules a new password has to meet, in the same words the backend uses, so the form can say so before sending.
// (The backend has the last word: paramparah-backend app/services/user_access_service.py.)

export const MIN_PASSWORD_LENGTH = 8;
// bcrypt only reads the first 72 bytes of a password; a longer one would be silently cut.
export const MAX_PASSWORD_BYTES = 72;

/** The first thing wrong with a new password, as a sentence to show; null when it is fine. */
export function newPasswordProblem(current: string, next: string, confirm: string): string | null {
    if (next.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters for the new password.`;
    if (new TextEncoder().encode(next).length > MAX_PASSWORD_BYTES) return `The new password is too long (${MAX_PASSWORD_BYTES} bytes at most).`;
    if (next === current) return 'Choose a password that is different from the current one.';
    if (next !== confirm) return 'The two new passwords do not match.';
    return null;
}
