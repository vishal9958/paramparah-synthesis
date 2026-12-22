import { describe, expect, it } from 'vitest';
import {
    ChatStreamHttpError,
    GENERIC_ERROR,
    NETWORK_ERROR,
    STOPPED_ERROR,
    isStoppedByUser,
    toMessageError,
} from './chatErrors';

describe('toMessageError', () => {
    it('maps a pre-stream 429 to a retryable "too many" error', () => {
        const error = toMessageError(new ChatStreamHttpError(429, 'Too many', 5));
        expect(error.code).toBe('too_many_requests');
        expect(error.retryable).toBe(true);
    });

    it('maps a pre-stream 503 to a retryable "unavailable" error', () => {
        const error = toMessageError(new ChatStreamHttpError(503, null, null));
        expect(error.code).toBe('service_unavailable');
        expect(error.retryable).toBe(true);
    });

    it('maps a 404 (conversation not found) to a non-retryable error', () => {
        const error = toMessageError(new ChatStreamHttpError(404, 'Not found', null));
        expect(error.code).toBe('conversation_not_found');
        expect(error.retryable).toBe(false);
    });

    it('maps a 400 to a non-retryable error', () => {
        const error = toMessageError(new ChatStreamHttpError(400, 'Empty question', null));
        expect(error.code).toBe('invalid_request');
        expect(error.retryable).toBe(false);
    });

    it('maps an expired session to a non-retryable error', () => {
        expect(toMessageError(new ChatStreamHttpError(401, null, null)).retryable).toBe(false);
    });

    it('falls back to the generic retryable error for any other HTTP status', () => {
        expect(toMessageError(new ChatStreamHttpError(500, 'boom', null))).toBe(GENERIC_ERROR);
    });

    it('treats a fetch TypeError as a network failure', () => {
        expect(toMessageError(new TypeError('Failed to fetch'))).toBe(NETWORK_ERROR);
    });

    it('treats an AbortError as a network failure', () => {
        expect(toMessageError(new DOMException('aborted', 'AbortError'))).toBe(NETWORK_ERROR);
    });

    it('never leaks exception text for unknown errors', () => {
        const error = toMessageError(new Error('SELECT * FROM secrets failed at line 3'));
        expect(error).toBe(GENERIC_ERROR);
        expect(error.message).not.toContain('SELECT');
    });

    it('does not put the HTTP detail string in the user-facing message', () => {
        const error = toMessageError(new ChatStreamHttpError(429, 'internal detail xyz', 5));
        expect(error.message).not.toContain('xyz');
    });
});

describe('isStoppedByUser', () => {
    it('recognises the stopped-by-user error, whatever message the backend words it with', () => {
        expect(isStoppedByUser(STOPPED_ERROR)).toBe(true);
        expect(isStoppedByUser({ code: 'stopped_by_user', message: 'anything', retryable: true })).toBe(true);
    });

    it('does not treat real failures, or a missing error, as a stop', () => {
        expect(isStoppedByUser(GENERIC_ERROR)).toBe(false);
        expect(isStoppedByUser(NETWORK_ERROR)).toBe(false);
        expect(isStoppedByUser(null)).toBe(false);
        expect(isStoppedByUser(undefined)).toBe(false);
    });

    it('is offered as retryable so the UI can offer "Regenerate"', () => {
        expect(STOPPED_ERROR.retryable).toBe(true);
    });
});
