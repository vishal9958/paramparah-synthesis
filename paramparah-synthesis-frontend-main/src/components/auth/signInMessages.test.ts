import { describe, expect, it } from 'vitest';
import { BLOCKED_MESSAGE, NO_CONNECTION_MESSAGE, describeMicrosoftClientError, describeSignInError } from './signInMessages';

const failure = (status: number, detail?: unknown) => ({ response: { status, data: { detail } } });

describe('a failed password sign-in', () => {
    it('keeps "Incorrect email or password" as a sentence for the user', () => {
        expect(describeSignInError('password', failure(400, 'Incorrect email or password'))).toBe('Incorrect email or password.');
    });

    it('tells a blocked user their access has been blocked', () => {
        expect(describeSignInError('password', failure(400, 'Inactive user'))).toBe(BLOCKED_MESSAGE);
    });

    it('does not show a reason it does not know', () => {
        const message = describeSignInError('password', failure(400, 'Traceback: something internal'));
        expect(message).not.toContain('Traceback');
        expect(message).toContain('check your email and password');
    });
});

describe('a failed Microsoft sign-in', () => {
    it('says a blocked user is blocked', () => {
        expect(describeSignInError('microsoft', failure(400, 'Inactive user'))).toBe(BLOCKED_MESSAGE);
    });

    it('never shows what the token library said', () => {
        const message = describeSignInError('microsoft', failure(401, 'Invalid Azure token: Signature verification failed'));
        expect(message).toBe("We couldn't sign you in with Microsoft. Please try again.");
        expect(message).not.toContain('Signature');
    });

    it('does not show an unknown 400 detail either', () => {
        expect(describeSignInError('microsoft', failure(400, 'Azure token missing email claim'))).toBe("We couldn't sign you in with Microsoft. Please try again.");
    });
});

describe('failures that are not about the account', () => {
    it('says the server cannot be reached when there was no response', () => {
        expect(describeSignInError('password', new Error('Network Error'))).toBe(NO_CONNECTION_MESSAGE);
        expect(describeSignInError('microsoft', undefined)).toBe(NO_CONNECTION_MESSAGE);
    });

    it('says it is on the server side for a 5xx, whatever the method', () => {
        expect(describeSignInError('password', failure(500, 'boom'))).toContain('on our side');
        expect(describeSignInError('microsoft', failure(503))).toContain('on our side');
    });

    it('copes with a detail that is not text', () => {
        expect(describeSignInError('password', failure(422, [{ msg: 'x' }]))).toContain('check your email and password');
    });
});

describe('a Microsoft sign-in that stopped before the backend', () => {
    it('is not an error when the user closed the window', () => {
        expect(describeMicrosoftClientError(new Error('Sign-in was cancelled by user'))).toBeNull();
    });

    it('keeps the two messages that are already written for the user', () => {
        expect(describeMicrosoftClientError(new Error('Popup was blocked. Please allow popups for this site or try again.'))).toContain('Popup was blocked');
        expect(describeMicrosoftClientError(new Error('Login window timed out. Please try again.'))).toContain('timed out');
    });

    it('replaces anything else with a plain line', () => {
        expect(describeMicrosoftClientError(new Error('Authentication failed: AADSTS50011 reply url mismatch'))).toBe("We couldn't sign you in with Microsoft. Please try again.");
        expect(describeMicrosoftClientError(undefined)).toBe("We couldn't sign you in with Microsoft. Please try again.");
    });
});
