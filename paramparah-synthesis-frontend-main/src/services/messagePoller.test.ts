import { describe, expect, it, vi } from 'vitest';
import { nextPollDelay, pollMessageUntilSettled } from './messagePoller';
import type { PolledMessage } from './chatService';

const row = (status: PolledMessage['status'], overrides: Partial<PolledMessage> = {}): PolledMessage => ({
    id: 'ai-1',
    conversation_id: 'c-1',
    role: 'ai',
    status,
    content: '',
    chart_data: null,
    response_source: null,
    sql_query: null,
    why_stage: null,
    why_plan: null,
    why_findings: null,
    why_synthesis: null,
    why_summary_chart: null,
    why_summary_sql: null,
    why_summary_rows: null,
    error_code: null,
    error: null,
    created_at: '2026-10-03T10:00:00',
    updated_at: '2026-10-03T10:00:05',
    ...overrides,
});

// A network failure as axios reports it: an error with no `response`.
const networkError = () => Object.assign(new Error('Network Error'), { response: undefined });
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

// Instant sleep that also advances a fake clock, so deadline logic runs without real timers.
function fakeClock() {
    let t = 0;
    const sleep = vi.fn(async (ms: number) => {
        t += ms;
    });
    return { sleep, now: () => t };
}

describe('nextPollDelay', () => {
    it('starts at 2s, eases off, and never exceeds 5s', () => {
        expect(nextPollDelay(0)).toBe(2000);
        expect(nextPollDelay(1)).toBeGreaterThan(2000);
        expect(nextPollDelay(100)).toBe(5000);
        for (let i = 0; i < 50; i++) expect(nextPollDelay(i)).toBeLessThanOrEqual(5000);
    });
});

describe('pollMessageUntilSettled', () => {
    it('reports progress while generating, then resolves complete', async () => {
        const { sleep, now } = fakeClock();
        const fetchOnce = vi
            .fn()
            .mockResolvedValueOnce(row('generating', { content: 'Hel' }))
            .mockResolvedValueOnce(row('generating', { content: 'Hello' }))
            .mockResolvedValueOnce(row('complete', { content: 'Hello world' }));
        const onProgress = vi.fn();

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, onProgress, sleep, now });

        expect(outcome.kind).toBe('complete');
        expect(outcome.kind === 'complete' && outcome.message.content).toBe('Hello world');
        expect(onProgress.mock.calls.map(([m]) => m.content)).toEqual(['Hel', 'Hello']);
        expect(fetchOnce).toHaveBeenCalledTimes(3);
        expect(sleep).toHaveBeenCalledTimes(2);
        expect(sleep.mock.calls[0][0]).toBe(2000);
    });

    it('resolves failed with the error the server reported', async () => {
        const { sleep, now } = fakeClock();
        const error = { code: 'generation_interrupted', message: 'Server restarted', retryable: true };
        const fetchOnce = vi.fn().mockResolvedValue(row('failed', { error, error_code: error.code }));

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now });

        expect(outcome.kind).toBe('failed');
        expect(outcome.kind === 'failed' && outcome.message.error).toEqual(error);
    });

    it('stops on a 404', async () => {
        const { sleep, now } = fakeClock();
        const fetchOnce = vi.fn().mockRejectedValue(httpError(404));

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now });

        expect(outcome.kind).toBe('not_found');
        expect(fetchOnce).toHaveBeenCalledTimes(1);
    });

    it('keeps polling through network errors and 5xx until the answer arrives', async () => {
        const { sleep, now } = fakeClock();
        const fetchOnce = vi
            .fn()
            .mockRejectedValueOnce(networkError())
            .mockRejectedValueOnce(httpError(502))
            .mockResolvedValueOnce(row('complete', { content: 'done' }));

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now });

        expect(outcome.kind).toBe('complete');
        expect(fetchOnce).toHaveBeenCalledTimes(3);
    });

    it('gives up quietly on a 401 that survived the token refresh', async () => {
        const { sleep, now } = fakeClock();
        const fetchOnce = vi.fn().mockRejectedValue(httpError(401));

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now });

        expect(outcome.kind).toBe('aborted');
        expect(fetchOnce).toHaveBeenCalledTimes(1);
    });

    it('times out once the deadline passes while still generating', async () => {
        const { sleep, now } = fakeClock();
        const fetchOnce = vi.fn().mockResolvedValue(row('generating'));

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now, maxDurationMs: 10_000 });

        expect(outcome.kind).toBe('timeout');
        // 2000 + 2250 + 2500 + 2750 = 9500 < 10000, so a fifth poll still happens before the deadline trips.
        expect(fetchOnce.mock.calls.length).toBeGreaterThanOrEqual(4);
        expect(now()).toBeGreaterThanOrEqual(10_000);
    });

    it('still polls once even when the deadline is already zero', async () => {
        const { sleep, now } = fakeClock();
        const fetchOnce = vi.fn().mockResolvedValue(row('complete'));

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now, maxDurationMs: 0 });

        expect(outcome.kind).toBe('complete');
    });

    it('returns aborted without another request once the signal fires', async () => {
        const { sleep, now } = fakeClock();
        const controller = new AbortController();
        const fetchOnce = vi.fn().mockResolvedValue(row('generating'));
        const onProgress = vi.fn(() => controller.abort());

        const outcome = await pollMessageUntilSettled('ai-1', {
            fetchOnce,
            sleep,
            now,
            signal: controller.signal,
            onProgress,
        });

        expect(outcome.kind).toBe('aborted');
        expect(fetchOnce).toHaveBeenCalledTimes(1);
    });

    it('returns aborted immediately when already aborted', async () => {
        const { sleep, now } = fakeClock();
        const controller = new AbortController();
        controller.abort();
        const fetchOnce = vi.fn();

        const outcome = await pollMessageUntilSettled('ai-1', { fetchOnce, sleep, now, signal: controller.signal });

        expect(outcome.kind).toBe('aborted');
        expect(fetchOnce).not.toHaveBeenCalled();
    });
});
