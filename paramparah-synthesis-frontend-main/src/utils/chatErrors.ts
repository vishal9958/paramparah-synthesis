import type { MessageError } from '../types';

// Thrown for HTTP errors returned *before* the SSE stream opens (400, 404, 429, 503, ...).
// Once the stream has started the backend always answers 200 and reports failures
// in-band as an `error` event instead. Lives here (not in chatService) so this module
// stays free of axios/store imports and can be unit-tested in isolation.
export class ChatStreamHttpError extends Error {
    status: number;
    detail: string | null;
    retryAfterSeconds: number | null;

    constructor(status: number, detail: string | null, retryAfterSeconds: number | null) {
        super(detail ?? `Server error: ${status}`);
        this.name = 'ChatStreamHttpError';
        this.status = status;
        this.detail = detail;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

// Not a failure: the user pressed Stop. The backend models it as a terminal "failed" turn with this
// code (so every client ends a turn the same way), but the UI renders it neutrally — the partial
// text plus a small "Stopped" label — never as a red error.
export const STOPPED_BY_USER_CODE = 'stopped_by_user';

export const STOPPED_ERROR: MessageError = {
    code: STOPPED_BY_USER_CODE,
    message: 'You stopped this response.',
    retryable: true,
};

export const isStoppedByUser = (error: MessageError | null | undefined): boolean =>
    error?.code === STOPPED_BY_USER_CODE;

export const NETWORK_ERROR: MessageError = {
    code: 'network_error',
    message: 'Connection lost before the answer arrived. Please check your connection and try again.',
    retryable: true,
};

export const GENERIC_ERROR: MessageError = {
    code: 'internal_error',
    message: 'Something went wrong while generating this answer. Please try again.',
    retryable: true,
};

export const ANSWER_NOT_FOUND: MessageError = {
    code: 'answer_not_found',
    message: "We couldn't find this answer. Please try asking again.",
    retryable: true,
};

// Maps whatever sendMessage threw (never an in-band `error` event — those already
// carry a backend-written MessageError) to a user-safe error to render under the message.
export function toMessageError(err: unknown): MessageError {
    if (err instanceof ChatStreamHttpError) {
        switch (err.status) {
            case 429:
                return {
                    code: 'too_many_requests',
                    message: 'Too many answers are being generated right now. Please wait a few seconds and try again.',
                    retryable: true,
                };
            case 503:
                return {
                    code: 'service_unavailable',
                    message: 'The service is temporarily unavailable. Please try again in a moment.',
                    retryable: true,
                };
            case 404:
                return {
                    code: 'conversation_not_found',
                    message: 'This conversation could not be found. Start a new chat to continue.',
                    retryable: false,
                };
            case 400:
                return {
                    code: 'invalid_request',
                    message: 'Your question could not be sent. Please check it and try again.',
                    retryable: false,
                };
            case 401:
            case 403:
                return {
                    code: 'session_expired',
                    message: 'Your session has expired. Please sign in again.',
                    retryable: false,
                };
            default:
                return GENERIC_ERROR;
        }
    }

    // fetch() rejects with a TypeError on network failure, and a body read that dies
    // mid-stream rejects with a TypeError too; AbortError covers cancelled requests.
    if (err instanceof TypeError || (err instanceof DOMException && err.name === 'AbortError')) {
        return NETWORK_ERROR;
    }

    return GENERIC_ERROR;
}
