// Polls GET /chat/messages/{id} until the answer is settled. The backend keeps generating
// after the client disconnects, so this is how a dropped stream (or a reload mid-answer)
// gets completed. Kept free of axios/store imports: the caller injects `fetchOnce`, which
// makes the backoff/timeout/abort behavior unit-testable without real timers or a network.
import type { PolledMessage } from './chatService';

export const POLL_MAX_DURATION_MS = 5 * 60 * 1000;

export type PollOutcome =
    | { kind: 'complete'; message: PolledMessage }
    | { kind: 'failed'; message: PolledMessage }
    | { kind: 'not_found' }
    | { kind: 'timeout' }
    | { kind: 'aborted' };

export interface PollOptions {
    fetchOnce: (messageId: string, signal?: AbortSignal) => Promise<PolledMessage>;
    signal?: AbortSignal;
    // Called with each still-`generating` snapshot (its `content` grows as the answer is written).
    onProgress?: (message: PolledMessage) => void;
    maxDurationMs?: number;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    now?: () => number;
}

// ~2s between polls, easing off to 5s so a long answer doesn't hammer the endpoint.
export function nextPollDelay(attempt: number): number {
    return Math.min(2000 + attempt * 250, 5000);
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal?.aborted) {
            resolve();
            return;
        }
        const done = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal?.addEventListener('abort', done, { once: true });
    });
}

export async function pollMessageUntilSettled(messageId: string, options: PollOptions): Promise<PollOutcome> {
    const {
        fetchOnce,
        signal,
        onProgress,
        maxDurationMs = POLL_MAX_DURATION_MS,
        sleep = defaultSleep,
        now = Date.now,
    } = options;

    const startedAt = now();
    let attempt = 0;

    while (true) {
        if (signal?.aborted) return { kind: 'aborted' };

        try {
            const message = await fetchOnce(messageId, signal);
            if (signal?.aborted) return { kind: 'aborted' };

            if (message.status === 'complete') return { kind: 'complete', message };
            if (message.status === 'failed') return { kind: 'failed', message };
            onProgress?.(message);
        } catch (err) {
            if (signal?.aborted) return { kind: 'aborted' };

            const status = (err as { response?: { status?: number } })?.response?.status;
            if (status === 404) return { kind: 'not_found' };
            // A 401/403 that survived the axios refresh-and-retry interceptor means the refresh
            // failed and the user is already being logged out — nothing left to poll for.
            if (status === 401 || status === 403) return { kind: 'aborted' };
            // Anything else (offline, timeout, 5xx) is transient — keep polling until the deadline.
        }

        if (now() - startedAt >= maxDurationMs) return { kind: 'timeout' };
        await sleep(nextPollDelay(attempt++), signal);
    }
}
