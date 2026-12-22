import { afterEach, describe, expect, it, vi } from 'vitest';

// chatService pulls in the axios client and fetchWithAuth, which drag in auth/maintenance
// stores — none of that is under test here, so stub both modules out.
vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../api/fetchWithAuth', () => ({ default: vi.fn() }));

import apiClient from '../api/axios';
import fetchWithAuth from '../api/fetchWithAuth';
import { sendMessageStream, stopMessage, streamChatEvents } from './chatService';
import { ChatStreamHttpError } from '../utils/chatErrors';
import type { RawSSEEnvelope } from '../types/sse';

const encoder = new TextEncoder();

function sseResponse(chunks: string[]): Response {
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            chunks.forEach((c) => controller.enqueue(encoder.encode(c)));
            controller.close();
        },
    });
    return new Response(stream);
}

async function collect(response: Response): Promise<RawSSEEnvelope[]> {
    const out: RawSSEEnvelope[] = [];
    for await (const envelope of streamChatEvents(response)) out.push(envelope);
    return out;
}

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

afterEach(() => {
    vi.restoreAllMocks();
});

describe('streamChatEvents', () => {
    it('yields events in order, ending with `end`', async () => {
        const response = sseResponse([
            frame('meta', { v: { message_id: 'ai-1' } }),
            frame('delta', { v: 'Hello' }),
            frame('error', { v: { code: 'llm_unavailable' } }),
            frame('end', {}),
        ]);

        const events = await collect(response);

        expect(events.map((e) => e.event)).toEqual(['meta', 'delta', 'error', 'end']);
        expect(events[1].data).toEqual({ v: 'Hello' });
    });

    it('ignores a standalone `: ping` heartbeat between events', async () => {
        const response = sseResponse([
            frame('delta', { v: 'a' }),
            ': ping\n\n',
            frame('delta', { v: 'b' }),
            frame('end', {}),
        ]);

        const events = await collect(response);

        expect(events.map((e) => e.event)).toEqual(['delta', 'delta', 'end']);
    });

    it('ignores a heartbeat comment line merged into a real block', async () => {
        const response = sseResponse([
            `: ping\nevent: delta\ndata: ${JSON.stringify({ v: 'x' })}\n\n`,
            frame('end', {}),
        ]);

        const events = await collect(response);

        expect(events).toEqual([
            { event: 'delta', data: { v: 'x' } },
            { event: 'end', data: {} },
        ]);
    });

    it('handles CRLF line endings', async () => {
        const response = sseResponse([
            `event: delta\r\ndata: ${JSON.stringify({ v: 'crlf' })}\r\n\r\n`,
            `event: end\r\ndata: {}\r\n\r\n`,
        ]);

        const events = await collect(response);

        expect(events.map((e) => e.event)).toEqual(['delta', 'end']);
        expect(events[0].data).toEqual({ v: 'crlf' });
    });

    it('reassembles a block split across network chunks', async () => {
        const whole = frame('delta', { v: 'split across chunks' });
        const cut = Math.floor(whole.length / 2);
        const response = sseResponse([whole.slice(0, cut), whole.slice(cut), frame('end', {})]);

        const events = await collect(response);

        expect(events.map((e) => e.event)).toEqual(['delta', 'end']);
        expect(events[0].data).toEqual({ v: 'split across chunks' });
    });

    it('stops after `end` and yields nothing that follows it', async () => {
        const response = sseResponse([frame('delta', { v: 'a' }), frame('end', {}), frame('delta', { v: 'late' })]);

        const events = await collect(response);

        expect(events.map((e) => e.event)).toEqual(['delta', 'end']);
    });

    it('skips a block whose JSON is malformed and keeps going', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const response = sseResponse([
            'event: delta\ndata: {not json\n\n',
            frame('delta', { v: 'ok' }),
            frame('end', {}),
        ]);

        const events = await collect(response);

        expect(events).toEqual([
            { event: 'delta', data: { v: 'ok' } },
            { event: 'end', data: {} },
        ]);
    });

    it('delivers a final complete block when the connection closes without a trailing blank line', async () => {
        const response = sseResponse([frame('delta', { v: 'a' }), `event: delta\ndata: ${JSON.stringify({ v: 'tail' })}`]);

        const events = await collect(response);

        expect(events.map((e) => e.data)).toEqual([{ v: 'a' }, { v: 'tail' }]);
    });

    it('simply finishes (no throw, no `end`) when the stream closes early', async () => {
        const response = sseResponse([frame('delta', { v: 'a' })]);

        const events = await collect(response);

        expect(events.map((e) => e.event)).toEqual(['delta']);
    });
});

describe('sendMessageStream', () => {
    const params = { conversationId: null, question: 'q' };

    it('throws a typed error carrying status, detail and Retry-After for a pre-stream 429', async () => {
        vi.mocked(fetchWithAuth).mockResolvedValue(
            new Response(JSON.stringify({ detail: 'Too many active generations' }), {
                status: 429,
                headers: { 'Retry-After': '5' },
            })
        );

        const error = await sendMessageStream(params).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ChatStreamHttpError);
        expect(error).toMatchObject({ status: 429, detail: 'Too many active generations', retryAfterSeconds: 5 });
    });

    it('still throws a typed error when the error body is not JSON', async () => {
        vi.mocked(fetchWithAuth).mockResolvedValue(new Response('<html>bad gateway</html>', { status: 503 }));

        const error = await sendMessageStream(params).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ChatStreamHttpError);
        expect(error).toMatchObject({ status: 503, detail: null, retryAfterSeconds: null });
    });

    it('forwards the abort signal to the request', async () => {
        vi.mocked(fetchWithAuth).mockResolvedValue(sseResponse([frame('end', {})]));
        const controller = new AbortController();

        await sendMessageStream({ ...params, signal: controller.signal });

        expect(vi.mocked(fetchWithAuth).mock.calls[0][1]).toMatchObject({ method: 'POST', signal: controller.signal });
    });

    it('returns the response untouched on success', async () => {
        const ok = sseResponse([frame('end', {})]);
        vi.mocked(fetchWithAuth).mockResolvedValue(ok);

        await expect(sendMessageStream(params)).resolves.toBe(ok);
    });
});

describe('stopMessage', () => {
    it('POSTs to the stop endpoint and returns the message it answers with', async () => {
        const row = { id: 'ai-1', status: 'failed', error_code: 'stopped_by_user' };
        vi.mocked(apiClient.post).mockResolvedValue({ data: row } as never);

        await expect(stopMessage('ai-1')).resolves.toEqual(row);

        expect(apiClient.post).toHaveBeenCalledWith('/chat/messages/ai-1/stop');
    });
});

describe('sendMessageStream request body', () => {
    const bodyOf = () => JSON.parse(vi.mocked(fetchWithAuth).mock.calls.at(-1)![1]!.body as string);

    it('sends only the conversation and the question when the source is left on auto', async () => {
        vi.mocked(fetchWithAuth).mockResolvedValue(sseResponse([frame('end', {})]));

        await sendMessageStream({ conversationId: 'c-1', question: 'q', sourceType: 'auto', documentName: null });

        expect(bodyOf()).toEqual({ conversation_id: 'c-1', question: 'q' });
    });

    it('adds the source scope when one is chosen', async () => {
        vi.mocked(fetchWithAuth).mockResolvedValue(sseResponse([frame('end', {})]));

        await sendMessageStream({ conversationId: null, question: 'q', sourceType: 'unstructured', documentName: 'Policy.pdf' });

        expect(bodyOf()).toEqual({ conversation_id: null, question: 'q', source_type: 'unstructured', document_name: 'Policy.pdf' });
    });
});
