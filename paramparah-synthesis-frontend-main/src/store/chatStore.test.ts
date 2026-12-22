import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The store only needs its collaborators' *contracts* here: the stream/poll layers are
// replaced with scripted fakes, so every test drives a specific failure or recovery path.
vi.mock('../api/axios', () => ({
    default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('../services/chatService', () => ({
    sendMessageStream: vi.fn(),
    streamChatEvents: vi.fn(),
    getMessageStatus: vi.fn(),
    stopMessage: vi.fn(),
    fetchMessages: vi.fn(),
    fetchMessageContext: vi.fn(),
}));
vi.mock('../services/messagePoller', () => ({ pollMessageUntilSettled: vi.fn() }));

import apiClient from '../api/axios';
import { fetchMessages as fetchMessagesRequest, getMessageStatus, sendMessageStream, stopMessage, streamChatEvents } from '../services/chatService';
import type { PolledMessage } from '../services/chatService';
import { pollMessageUntilSettled, type PollOptions } from '../services/messagePoller';
import { ChatStreamHttpError } from '../utils/chatErrors';
import { getVisibleMessages } from '../utils/visibleMessages';
import type { Message } from '../types';
import { useChatStore } from './chatStore';

// ── Scripted stream helpers ───────────────────────────────────────────────────

interface ScriptedEvent {
    event: string;
    data: unknown;
}

const meta = (over: Record<string, unknown> = {}): ScriptedEvent => ({
    event: 'meta',
    data: {
        v: { conversation_id: 'c-1', message_id: 'ai-1', human_message_id: 'h-1', is_new_conversation: true, ...over },
    },
});

const errorEvent = (over: Record<string, unknown> = {}): ScriptedEvent => ({
    event: 'error',
    data: {
        v: {
            code: 'llm_unavailable',
            message: 'The AI service is temporarily unavailable. Please try again.',
            retryable: true,
            message_id: 'ai-1',
            conversation_id: 'c-1',
            partial: false,
            ...over,
        },
    },
});

const delta = (v: string): ScriptedEvent => ({ event: 'delta', data: { v } });
const end: ScriptedEvent = { event: 'end', data: {} };

function mockStream(events: ScriptedEvent[], opts: { throwAfter?: Error; headers?: Record<string, string> } = {}) {
    vi.mocked(sendMessageStream).mockResolvedValue(new Response(null, { headers: opts.headers ?? {} }));
    vi.mocked(streamChatEvents).mockReturnValue(
        (async function* () {
            for (const e of events) yield e;
            if (opts.throwAfter) throw opts.throwAfter;
        })() as unknown as ReturnType<typeof streamChatEvents>
    );
}

const polledRow = (over: Partial<PolledMessage> = {}): PolledMessage => ({
    id: 'ai-1',
    conversation_id: 'c-1',
    role: 'ai',
    status: 'complete',
    content: 'Full answer',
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
    ...over,
});

const state = () => useChatStore.getState();
const aiMessage = () => state().messages.find((m) => m.role === 'ai');

const human = (over: Partial<Message> = {}): Message => ({
    id: 'h-1',
    client_id: 'h-1',
    role: 'human',
    content: 'question',
    ...over,
});
const generatingAi = (over: Partial<Message> = {}): Message => ({
    id: 'ai-1',
    client_id: 'ai-client',
    role: 'ai',
    content: 'partial',
    status: 'generating',
    toStream: true,
    streamComplete: false,
    ...over,
});

// What POST /stop answers when it did stop the message.
const stoppedRow = (over: Partial<PolledMessage> = {}): PolledMessage =>
    polledRow({
        status: 'failed',
        content: 'Partial',
        error_code: 'stopped_by_user',
        error: { code: 'stopped_by_user', message: 'You stopped this response.', retryable: true },
        ...over,
    });

// A stream that yields `before`, then hangs until the request is aborted — like a real fetch body —
// and rejects with an AbortError, optionally only once `rejectAfter` settles.
function hangingStream(before: ScriptedEvent[], opts: { rejectAfter?: Promise<void> } = {}) {
    vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
    vi.mocked(streamChatEvents).mockReturnValue(
        (async function* () {
            for (const e of before) yield e;
            const signal = vi.mocked(sendMessageStream).mock.calls.at(-1)![0].signal!;
            await new Promise<void>((_, reject) => {
                const fail = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
                if (signal.aborted) return fail();
                signal.addEventListener('abort', () => (opts.rejectAfter ? void opts.rejectAfter.then(fail) : fail()));
            });
        })() as unknown as ReturnType<typeof streamChatEvents>
    );
}

let navigate: ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    // rAF-batched delta flushing is real browser behavior; emulate it asynchronously.
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => clearTimeout(handle));
    vi.mocked(apiClient.get).mockResolvedValue({ data: { conversations: [] } } as never);
    // The store loads a conversation through chatService.fetchMessages, which reads the messages endpoint:
    // keep that path real so the tests below can script the endpoint's answer.
    vi.mocked(fetchMessagesRequest).mockImplementation(async (conversationId: string) => {
        const response = await apiClient.get(`/conversations/${conversationId}/messages`);
        return { messages: response.data.messages || [] };
    });

    navigate = vi.fn();
    useChatStore.setState({
        messages: [],
        conversations: [],
        activeConversationId: null,
        isLoading: false,
        disableInput: false,
        generatingChart: false,
        fetchingMessages: false,
        navigate: navigate as never,
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

// ── sendMessage ──────────────────────────────────────────────────────────────

describe('sendMessage', () => {
    it('streams a normal answer to completion and adopts the new conversation', async () => {
        mockStream([
            meta(),
            { event: 'status', data: { v: 'Generating SQL…' } },
            delta('Hel'),
            delta('lo'),
            { event: 'conversation_id', data: { v: 'c-1' } },
            { event: 'message_id', data: { v: 'ai-1' } },
            end,
        ]);

        await state().sendMessage('hi');

        expect(state().messages).toHaveLength(2);
        expect(state().messages[0]).toMatchObject({ role: 'human', id: 'h-1', content: 'hi' });
        expect(aiMessage()).toMatchObject({
            id: 'ai-1',
            content: 'Hello',
            status: 'complete',
            toStream: false,
            streamComplete: true,
        });
        expect(state().activeConversationId).toBe('c-1');
        expect(navigate).toHaveBeenCalledWith('/chat/c-1');
        expect(state().disableInput).toBe(false);
        expect(apiClient.get).toHaveBeenCalledWith('/conversations', expect.anything());
    });

    it('keeps the partial text and marks the message failed on an `error` event', async () => {
        mockStream([meta(), delta('Partial answer'), errorEvent({ partial: true }), end]);

        await state().sendMessage('show [[Pune|city]] cinemas');

        expect(state().messages[0].content).toBe('show Pune cinemas');
        expect(aiMessage()).toMatchObject({
            id: 'ai-1',
            content: 'Partial answer',
            status: 'failed',
            error_code: 'llm_unavailable',
            error: { code: 'llm_unavailable', retryable: true, partial: true },
            // The raw question keeps its @mention tags so Retry resends exactly what was asked.
            retryQuestion: 'show [[Pune|city]] cinemas',
            toStream: false,
            streamComplete: true,
        });
        expect(aiMessage()?.error).not.toHaveProperty('message_id');
        expect(state().disableInput).toBe(false);
        // The conversation exists server-side, so a failed first question must still land in it.
        expect(state().activeConversationId).toBe('c-1');
        expect(navigate).toHaveBeenCalledWith('/chat/c-1');
    });

    it('renders a failed, empty message when `error` is the first event after `meta`', async () => {
        mockStream([meta(), errorEvent(), end]);

        await state().sendMessage('hi');

        expect(state().messages).toHaveLength(2);
        expect(aiMessage()).toMatchObject({ status: 'failed', content: '', toStream: false });
        expect(state().isLoading).toBe(false);
    });

    it('resets the chart skeleton when the stream fails mid chart generation', async () => {
        mockStream([meta(), { event: 'generating_chart', data: {} }, errorEvent(), end]);

        await state().sendMessage('hi');

        expect(state().generatingChart).toBe(false);
    });

    it('does not finalize a failed answer as complete when `end` follows the error', async () => {
        mockStream([meta(), delta('x'), errorEvent(), end]);

        await state().sendMessage('hi');

        expect(aiMessage()?.status).toBe('failed');
        expect(aiMessage()?.streamComplete).toBe(true);
    });

    it('keeps a non-retryable error non-retryable', async () => {
        mockStream([meta(), errorEvent({ code: 'content_filtered', retryable: false }), end]);

        await state().sendMessage('hi');

        expect(aiMessage()?.error).toMatchObject({ code: 'content_filtered', retryable: false });
    });

    it('recovers a dropped connection by polling for the answer', async () => {
        mockStream([meta(), delta('Par')], { throwAfter: new TypeError('network error') });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({ content: 'Full answer' }),
        });

        await state().sendMessage('hi');

        expect(pollMessageUntilSettled).toHaveBeenCalledWith(
            'ai-1',
            expect.objectContaining({ fetchOnce: getMessageStatus })
        );
        expect(aiMessage()).toMatchObject({
            id: 'ai-1',
            content: 'Full answer',
            status: 'complete',
            toStream: false,
            streamComplete: true,
        });
        expect(state().disableInput).toBe(false);
        expect(navigate).toHaveBeenCalledWith('/chat/c-1');
    });

    it('recovers a connection that closes cleanly without `end`', async () => {
        mockStream([meta(), delta('Par')]);
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({ content: 'Full answer' }),
        });

        await state().sendMessage('hi');

        expect(pollMessageUntilSettled).toHaveBeenCalledTimes(1);
        expect(aiMessage()).toMatchObject({ content: 'Full answer', status: 'complete' });
    });

    it('shows the recovery status while the poll is running', async () => {
        mockStream([meta(), delta('Par')], { throwAfter: new TypeError('network error') });
        let midPoll: Message | undefined;
        vi.mocked(pollMessageUntilSettled).mockImplementation(async () => {
            midPoll = aiMessage();
            return { kind: 'complete', message: polledRow() };
        });

        await state().sendMessage('hi');

        expect(midPoll).toMatchObject({ content: 'Par', statusText: 'Connection lost, recovering your answer…' });
    });

    it('shows a retryable network error when the connection drops before any ids arrive', async () => {
        mockStream([], { throwAfter: new TypeError('Failed to fetch') });

        await state().sendMessage('hi');

        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(aiMessage()).toMatchObject({
            status: 'failed',
            error: { code: 'network_error', retryable: true },
            retryQuestion: 'hi',
        });
        expect(state().disableInput).toBe(false);
    });

    it('falls back to the ids in the response headers when the drop happens before `meta`', async () => {
        mockStream([], {
            throwAfter: new TypeError('network error'),
            headers: { 'X-Message-ID': 'ai-9', 'X-Conversation-ID': 'c-9' },
        });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({ id: 'ai-9', conversation_id: 'c-9' }),
        });

        await state().sendMessage('hi');

        expect(pollMessageUntilSettled).toHaveBeenCalledWith('ai-9', expect.anything());
        expect(state().activeConversationId).toBe('c-9');
    });

    it('shows a pre-stream 429 as a retryable failed message and keeps the question', async () => {
        vi.mocked(sendMessageStream).mockRejectedValue(new ChatStreamHttpError(429, 'Too many', 5));

        await state().sendMessage('hi');

        expect(state().messages).toHaveLength(2);
        expect(state().messages[0]).toMatchObject({ role: 'human', content: 'hi' });
        expect(aiMessage()).toMatchObject({
            status: 'failed',
            error: { code: 'too_many_requests', retryable: true },
        });
        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        expect(state().disableInput).toBe(false);
        expect(state().isLoading).toBe(false);
    });

    it('does not retry-poll a pre-stream HTTP rejection even when ids exist from an earlier turn', async () => {
        vi.mocked(sendMessageStream).mockRejectedValue(new ChatStreamHttpError(503, null, null));

        await state().sendMessage('hi');

        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(aiMessage()?.error?.code).toBe('service_unavailable');
    });

    it('does not navigate again after the user abandoned the recovery', async () => {
        mockStream([meta(), delta('Par')], { throwAfter: new TypeError('network error') });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({ kind: 'aborted' });

        await state().sendMessage('hi');

        // Once, early, from `meta` — not a second time at the end, which would drag the user
        // back to the conversation they just left.
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('moves onto /chat/:id as soon as `meta` arrives, before any answer text', async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                yield meta();
                await gate;
                yield delta('late text');
                yield end;
            })() as unknown as ReturnType<typeof streamChatEvents>
        );

        const pending = state().sendMessage('hi');
        // A refresh at this point must land on a URL that can recover the answer.
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/chat/c-1'));
        expect(state().activeConversationId).toBe('c-1');
        expect(aiMessage()).toBeUndefined();
        // ...and the new conversation must already be listed in the sidebar, not only once the stream ends.
        await vi.waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/conversations', expect.anything()));
        expect(apiClient.get).toHaveBeenCalledTimes(1);

        release();
        await pending;
        expect(navigate).toHaveBeenCalledTimes(1);
        // One more refresh at the end picks up the real title the backend saves before `end`.
        expect(apiClient.get).toHaveBeenCalledTimes(2);
    });

    it('moves onto /chat/:id from the response headers, even before `meta`', async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(sendMessageStream).mockResolvedValue(
            new Response(null, { headers: { 'X-Message-ID': 'ai-1', 'X-Conversation-ID': 'c-1' } })
        );
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                await gate;
                yield meta();
                yield end;
            })() as unknown as ReturnType<typeof streamChatEvents>
        );

        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/chat/c-1'));
        await vi.waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/conversations', expect.anything()));

        release();
        await pending;
        // Headers triggered the early refresh; `meta` (same conversation) must not trigger a second one.
        expect(apiClient.get).toHaveBeenCalledTimes(2); // early (headers) + final
    });

    it('does not refresh the sidebar mid-stream for an existing conversation', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                yield meta({ is_new_conversation: false });
                await gate;
                yield delta('x');
                yield end;
            })() as unknown as ReturnType<typeof streamChatEvents>
        );

        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(state().messages).toHaveLength(1));
        await Promise.resolve();

        expect(apiClient.get).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();

        release();
        await pending;
        expect(apiClient.get).not.toHaveBeenCalled();
    });

    it('does not refetch the conversation list for an existing conversation', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        mockStream([meta({ is_new_conversation: false }), delta('ok'), end]);

        await state().sendMessage('hi');

        expect(apiClient.get).not.toHaveBeenCalledWith('/conversations', expect.anything());
    });
});

// ── stopGeneration (the Stop button) ─────────────────────────────────────────

describe('stopGeneration', () => {
    it('does nothing when no answer is being generated', async () => {
        await state().stopGeneration();
        expect(stopMessage).not.toHaveBeenCalled();
    });

    it('stops a live answer: detaches the stream, tells the server, keeps the text and frees the input', async () => {
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow());
        hangingStream([meta(), delta('Partial')]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('Partial'));

        await state().stopGeneration();

        // Aborting the fetch alone would NOT stop the server — it keeps generating after a disconnect —
        // so the explicit stop call is what matters.
        expect(vi.mocked(sendMessageStream).mock.calls[0][0].signal?.aborted).toBe(true);
        expect(stopMessage).toHaveBeenCalledWith('ai-1');
        expect(aiMessage()).toMatchObject({
            status: 'failed',
            content: 'Partial',
            error: { code: 'stopped_by_user', retryable: true },
            retryQuestion: 'hi',
            toStream: false,
            streamComplete: true,
        });
        expect(state().disableInput).toBe(false);
        expect(state().isLoading).toBe(false);

        await pending;
        // The abort surfaces as an AbortError inside sendMessage — it must not trigger recovery
        // polling or overwrite the stopped state with a generic network error.
        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(aiMessage()?.error?.code).toBe('stopped_by_user');
        expect(state().messages).toHaveLength(2);
    });

    it('is idempotent', async () => {
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow());
        hangingStream([meta(), delta('Partial')]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('Partial'));

        await state().stopGeneration();
        await state().stopGeneration();
        await pending;

        expect(stopMessage).toHaveBeenCalledTimes(1);
    });

    it('shows the full answer when the stop lost the race against the last token', async () => {
        vi.mocked(stopMessage).mockResolvedValue(
            polledRow({ status: 'complete', content: 'The complete answer', error: null, error_code: null })
        );
        hangingStream([meta(), delta('The comp')]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('The comp'));

        await state().stopGeneration();
        await vi.waitFor(() => expect(aiMessage()?.status).toBe('complete'));
        await pending;

        expect(aiMessage()).toMatchObject({ content: 'The complete answer', error: null, toStream: false });
    });

    it('shows the real error when the answer had already failed before the stop', async () => {
        const realError = { code: 'llm_unavailable', message: 'The AI service is temporarily unavailable.', retryable: true };
        vi.mocked(stopMessage).mockResolvedValue(
            polledRow({ status: 'failed', content: 'Par', error: realError, error_code: realError.code })
        );
        hangingStream([meta(), delta('Partial')]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('Partial'));

        await state().stopGeneration();
        await vi.waitFor(() => expect(aiMessage()?.error?.code).toBe('llm_unavailable'));
        await pending;

        // The text the user already saw is kept (the server's copy can be ~1s behind).
        expect(aiMessage()).toMatchObject({ status: 'failed', content: 'Partial', error: realError });
    });

    it('keeps the stopped state when the stop request itself fails', async () => {
        vi.mocked(stopMessage).mockRejectedValue(new Error('network down'));
        hangingStream([meta(), delta('Partial')]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('Partial'));

        await state().stopGeneration();
        await pending;

        expect(aiMessage()).toMatchObject({ status: 'failed', error: { code: 'stopped_by_user' } });
        expect(state().disableInput).toBe(false);
    });

    it('ignores stream events that are still in flight after Stop', async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow());
        vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                yield meta();
                yield delta('Partial');
                await gate;
                yield delta(' LATE TEXT');
                yield errorEvent({ code: 'llm_unavailable' });
                yield end;
            })() as unknown as ReturnType<typeof streamChatEvents>
        );
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('Partial'));

        await state().stopGeneration();
        release();
        await pending;

        expect(aiMessage()).toMatchObject({ content: 'Partial', status: 'failed', error: { code: 'stopped_by_user' } });
    });

    it('stops before the response headers arrive: shows stopped at once, tells the server once the id is known', async () => {
        let resolveResponse!: (r: Response) => void;
        vi.mocked(sendMessageStream).mockReturnValue(new Promise<Response>((resolve) => (resolveResponse = resolve)));
        vi.mocked(streamChatEvents).mockReturnValue(
            // eslint-disable-next-line require-yield -- a body that never produces an event, only waits for the abort
            (async function* () {
                const signal = vi.mocked(sendMessageStream).mock.calls[0][0].signal!;
                await new Promise<void>((_, reject) => {
                    const fail = () => reject(new DOMException('aborted', 'AbortError'));
                    // The stop is dispatched as soon as the headers arrive, i.e. before this body is read.
                    if (signal.aborted) fail();
                    else signal.addEventListener('abort', fail);
                });
            })() as unknown as ReturnType<typeof streamChatEvents>
        );
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow({ id: 'ai-7', content: '' }));
        const pending = state().sendMessage('hi');

        await state().stopGeneration();

        // The UI doesn't wait for the network: stopped is shown and the input is free right away.
        expect(aiMessage()).toMatchObject({ status: 'failed', content: '', error: { code: 'stopped_by_user' } });
        expect(state().disableInput).toBe(false);
        expect(stopMessage).not.toHaveBeenCalled();

        resolveResponse(new Response(null, { headers: { 'X-Message-ID': 'ai-7', 'X-Conversation-ID': 'c-7' } }));
        await pending;

        expect(stopMessage).toHaveBeenCalledWith('ai-7');
        expect(vi.mocked(sendMessageStream).mock.calls[0][0].signal?.aborted).toBe(true);
        expect(aiMessage()?.error?.code).toBe('stopped_by_user');
    });

    it('does not let the old stream clobber a newer answer started after Stop', async () => {
        let releaseOld!: () => void;
        const oldGate = new Promise<void>((resolve) => (releaseOld = resolve));
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow());
        hangingStream([meta(), delta('Partial')], { rejectAfter: oldGate });
        const first = state().sendMessage('first');
        await vi.waitFor(() => expect(aiMessage()?.content).toBe('Partial'));
        await state().stopGeneration();
        expect(state().disableInput).toBe(false);

        // The user asks again; this new answer is still generating.
        let releaseNew!: () => void;
        const newGate = new Promise<void>((resolve) => (releaseNew = resolve));
        vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                yield meta({ message_id: 'ai-2', human_message_id: 'h-2' });
                await newGate;
                yield delta('Second');
                yield end;
            })() as unknown as ReturnType<typeof streamChatEvents>
        );
        const second = state().sendMessage('second');
        expect(state().disableInput).toBe(true);

        // Only now does the first (stopped) stream finally wind down.
        releaseOld();
        await first;
        expect(state().disableInput).toBe(true);

        releaseNew();
        await second;
        expect(state().disableInput).toBe(false);
        expect(state().messages.at(-1)).toMatchObject({ role: 'ai', content: 'Second', status: 'complete' });
    });

    it('stops a recovery poll (answer still generating after a reload)', async () => {
        useChatStore.setState({ messages: [human(), generatingAi()] });
        let signal: AbortSignal | undefined;
        vi.mocked(pollMessageUntilSettled).mockImplementation((_id: string, opts: PollOptions) => {
            signal = opts.signal;
            return new Promise(() => {});
        });
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow({ content: 'partial' }));
        void state().trackGeneratingMessage('ai-client', 'ai-1');
        expect(state().disableInput).toBe(true);

        await state().stopGeneration();

        expect(signal?.aborted).toBe(true);
        expect(stopMessage).toHaveBeenCalledWith('ai-1');
        expect(aiMessage()).toMatchObject({
            status: 'failed',
            content: 'partial',
            error: { code: 'stopped_by_user' },
            toStream: false,
        });
        expect(state().disableInput).toBe(false);
    });

    it('cannot stop a poll that was cancelled by switching conversation', async () => {
        useChatStore.setState({ messages: [human(), generatingAi()], activeConversationId: 'c-1' });
        vi.mocked(pollMessageUntilSettled).mockImplementation(() => new Promise(() => {}));
        void state().trackGeneratingMessage('ai-client', 'ai-1');

        state().setActiveConversationId('c-other');
        await state().stopGeneration();

        expect(stopMessage).not.toHaveBeenCalled();
    });
});

// ── leaving the conversation while an answer is still streaming ──────────────

describe('leaving the conversation mid-stream', () => {
    // A stream that yields `before`, waits at `gate`, then yields `after` and ends.
    const gatedStream = (before: ScriptedEvent[], after: ScriptedEvent[]) => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                for (const e of before) yield e;
                await gate;
                for (const e of after) yield e;
            })() as unknown as ReturnType<typeof streamChatEvents>
        );
        return release;
    };

    const lateEvents: ScriptedEvent[] = [
        { event: 'generating_chart', data: {} },
        delta('late text'),
        { event: 'chart_data', data: { v: { chart_data: [{ a: 1 }] } } },
        { event: 'conversation_id', data: { v: 'c-1' } },
        { event: 'message_id', data: { v: 'ai-1' } },
        end,
    ];

    it('does not drag the user back when the stream ends after they opened a new chat', async () => {
        const release = gatedStream([meta()], lateEvents);
        const pending = state().sendMessage('hi');
        // The stream sent its ids first, so the user was already taken to the conversation page...
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/chat/c-1'));

        // ...then they clicked "New chat" and stayed there.
        state().setActiveConversationId(null);
        expect(state().activeConversationId).toBeNull();
        expect(state().messages).toEqual([]);
        // The new chat is usable straight away instead of staying locked until the old answer ends.
        expect(state().disableInput).toBe(false);

        release();
        await pending;

        // The late `conversation_id` event / end-of-stream cleanup used to navigate them back to a
        // conversation whose messages were never loaded: an empty page. It must not.
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(state().activeConversationId).toBeNull();
        // Nothing leaked into the view they are on now.
        expect(state().messages).toEqual([]);
        expect(state().generatingChart).toBe(false);
        expect(state().disableInput).toBe(false);
        expect(state().isLoading).toBe(false);
    });

    it('still refreshes the sidebar at the end, so the new conversation gets its real title', async () => {
        const release = gatedStream([meta()], [delta('x'), end]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
        state().setActiveConversationId(null);

        release();
        await pending;

        // Once when the conversation first appeared, once at the end for the title.
        const listCalls = vi.mocked(apiClient.get).mock.calls.filter(([url]) => url === '/conversations');
        expect(listCalls).toHaveLength(2);
    });

    it('does not write into another conversation the user opened', async () => {
        vi.mocked(apiClient.get).mockImplementation((async (url: string) =>
            url.includes('/messages')
                ? {
                    data: {
                        messages: [
                            human({ id: 'm2', client_id: 'm2', content: 'a different question' }),
                            { id: 'm3', client_id: 'm3', role: 'ai', content: 'a different answer', status: 'complete' },
                        ],
                    },
                }
                : { data: { conversations: [] } }) as never);
        const release = gatedStream([meta()], lateEvents);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/chat/c-1'));

        state().setActiveConversationId('c-2');
        await vi.waitFor(() => expect(state().messages).toHaveLength(2));
        const before = state().messages;

        release();
        await pending;

        // Same messages, no extra AI placeholder from the old stream, and still on c-2.
        expect(state().messages).toBe(before);
        expect(state().activeConversationId).toBe('c-2');
        expect(state().generatingChart).toBe(false);
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('can no longer be stopped from the view the user moved to', async () => {
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow());
        const release = gatedStream([meta()], [delta('x'), end]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(navigate).toHaveBeenCalled());

        state().setActiveConversationId(null);
        await state().stopGeneration();

        expect(stopMessage).not.toHaveBeenCalled();
        release();
        await pending;
    });

    it('stays quiet when the user leaves before the ids have even arrived', async () => {
        // No headers, and `meta` only comes after the gate — so there is nothing to adopt yet.
        const release = gatedStream([], [meta(), delta('late text'), end]);
        const pending = state().sendMessage('hi');

        state().setActiveConversationId(null);
        expect(state().messages).toEqual([]);

        release();
        await pending;

        expect(navigate).not.toHaveBeenCalled();
        expect(state().activeConversationId).toBeNull();
        expect(state().messages).toEqual([]);
        expect(state().disableInput).toBe(false);
    });

    it('does not mark anything failed or start recovery when the stream breaks after they left', async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(sendMessageStream).mockResolvedValue(new Response(null));
        vi.mocked(streamChatEvents).mockReturnValue(
            (async function* () {
                yield meta();
                await gate;
                throw new TypeError('network error');
            })() as unknown as ReturnType<typeof streamChatEvents>
        );
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
        state().setActiveConversationId(null);

        release();
        await pending;

        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(state().messages).toEqual([]);
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('still completes normally for a user who stayed put (guards against over-detaching)', async () => {
        const release = gatedStream([meta()], [delta('Hello'), { event: 'conversation_id', data: { v: 'c-1' } }, end]);
        const pending = state().sendMessage('hi');
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/chat/c-1'));

        // ChatPage's route effect re-selects the already-active conversation after the early navigation.
        state().setActiveConversationId('c-1');
        release();
        await pending;

        expect(state().messages).toHaveLength(2);
        expect(aiMessage()).toMatchObject({ content: 'Hello', status: 'complete' });
        expect(state().disableInput).toBe(false);
    });
});

// ── retryMessage ─────────────────────────────────────────────────────────────

describe('retryMessage', () => {
    it('resends the raw tagged question as a new turn and hides the failed one', async () => {
        vi.mocked(sendMessageStream).mockRejectedValueOnce(new ChatStreamHttpError(429, null, null));
        await state().sendMessage('show [[Pune|city]] cinemas');

        mockStream([meta({ message_id: 'ai-2', human_message_id: 'h-2' }), delta('Fine'), end]);
        await state().retryMessage(aiMessage()!.client_id);

        expect(vi.mocked(sendMessageStream).mock.calls[1][0]).toMatchObject({
            question: 'show [[Pune|city]] cinemas',
        });
        // Four messages exist in the store (old failed turn + new turn)...
        expect(state().messages).toHaveLength(4);
        // ...but the failed turn is no longer shown.
        const visible = getVisibleMessages(state().messages);
        expect(visible).toHaveLength(2);
        expect(visible[1]).toMatchObject({ role: 'ai', content: 'Fine', status: 'complete' });
    });

    it('is ignored while another answer is being generated', async () => {
        useChatStore.setState({
            messages: [human(), { id: 'a', client_id: 'a', role: 'ai', content: '', status: 'failed', retryQuestion: 'q' }],
            disableInput: true,
        });

        await state().retryMessage('a');

        expect(sendMessageStream).not.toHaveBeenCalled();
    });

    it('falls back to the preceding human message for a failed row loaded from history', async () => {
        useChatStore.setState({
            messages: [
                human({ content: 'old question' }),
                { id: 'a', client_id: 'a', role: 'ai', content: '', status: 'failed' },
            ],
        });
        mockStream([meta(), delta('ok'), end]);

        await state().retryMessage('a');

        expect(vi.mocked(sendMessageStream).mock.calls[0][0]).toMatchObject({ question: 'old question' });
    });

    it('does nothing for an unknown message', async () => {
        await state().retryMessage('nope');
        expect(sendMessageStream).not.toHaveBeenCalled();
    });
});

// ── trackGeneratingMessage ───────────────────────────────────────────────────

describe('trackGeneratingMessage', () => {
    beforeEach(() => {
        useChatStore.setState({ messages: [human(), generatingAi()] });
    });

    it('streams progress into the message and replaces it with the final answer', async () => {
        let midState: Message | undefined;
        vi.mocked(pollMessageUntilSettled).mockImplementation(async (_id: string, opts: PollOptions) => {
            opts.onProgress?.(polledRow({ status: 'generating', content: 'Still writing' }));
            midState = aiMessage();
            return {
                kind: 'complete',
                message: polledRow({ content: 'Final answer', chart_data: { chart_data: [{ a: 1 }] } as never }),
            };
        });

        const kind = await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(kind).toBe('complete');
        expect(midState).toMatchObject({ content: 'Still writing', status: 'generating' });
        expect(aiMessage()).toMatchObject({
            client_id: 'ai-client',
            content: 'Final answer',
            status: 'complete',
            toStream: false,
            streamComplete: true,
            error: null,
        });
        expect(aiMessage()?.chart_data).toEqual({ chart_data: [{ a: 1 }] });
        // The marker-based layout is used for server content, so stale client chart offsets are dropped.
        expect(aiMessage()?.hasChart).toBeUndefined();
        expect(aiMessage()?.chartInsertedAtLength).toBeUndefined();
        expect(state().disableInput).toBe(false);
    });

    it('keeps chart data that already streamed in when the server row has none', async () => {
        useChatStore.setState({
            messages: [human(), generatingAi({ chart_data: { chart_data: [{ b: 2 }] } as never, hasChart: true, chartInsertedAtLength: 10 })],
        });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({ chart_data: null }),
        });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()?.chart_data).toEqual({ chart_data: [{ b: 2 }] });
    });

    it('marks the message failed with the server-reported error', async () => {
        const error = { code: 'generation_interrupted', message: 'The server restarted mid-answer.', retryable: true };
        useChatStore.setState({ generatingChart: true });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'failed',
            message: polledRow({ status: 'failed', content: 'Half an ans', error, error_code: error.code }),
        });

        const kind = await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(kind).toBe('failed');
        expect(aiMessage()).toMatchObject({ status: 'failed', content: 'Half an ans', error, toStream: false });
        expect(state().generatingChart).toBe(false);
        expect(state().disableInput).toBe(false);
    });

    it('builds a generic error when a failed row carries none', async () => {
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'failed',
            message: polledRow({ status: 'failed', error: null, error_code: 'internal_error' }),
        });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()?.error).toMatchObject({ code: 'internal_error', retryable: true });
    });

    it('turns a 404 into a retryable "answer not found" failure', async () => {
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({ kind: 'not_found' });

        const kind = await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(kind).toBe('not_found');
        expect(aiMessage()).toMatchObject({ status: 'failed', error: { code: 'answer_not_found', retryable: true } });
    });

    it('stops polling on timeout, keeps the row generating and frees the input', async () => {
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({ kind: 'timeout' });

        const kind = await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(kind).toBe('timeout');
        expect(aiMessage()).toMatchObject({ status: 'generating', toStream: true });
        expect(aiMessage()?.statusText).toContain('longer than usual');
        expect(state().disableInput).toBe(false);
    });

    it('leaves the message and the input alone when the poll was cancelled', async () => {
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({ kind: 'aborted' });

        const kind = await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(kind).toBe('aborted');
        expect(aiMessage()).toMatchObject({ status: 'generating', content: 'partial' });
        // Whoever cancelled the poll owns releasing the input.
        expect(state().disableInput).toBe(true);
    });

    it('disables the input while polling', async () => {
        let disabledDuringPoll: boolean | undefined;
        vi.mocked(pollMessageUntilSettled).mockImplementation(async () => {
            disabledDuringPoll = state().disableInput;
            return { kind: 'complete', message: polledRow() };
        });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(disabledDuringPoll).toBe(true);
    });
});

// ── fetchMessages (reload mid-generation) ────────────────────────────────────

describe('fetchMessages', () => {
    it('renders a generating row as in-progress, disables the input and polls until it settles', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: {
                messages: [human(), { id: 'ai-1', client_id: 'ai-client', role: 'ai', content: '', status: 'generating' }],
            },
        } as never);
        let resolvePoll: (outcome: Awaited<ReturnType<typeof pollMessageUntilSettled>>) => void = () => {};
        vi.mocked(pollMessageUntilSettled).mockReturnValue(new Promise((resolve) => (resolvePoll = resolve)));

        await state().fetchMessages('c-1');

        expect(state().disableInput).toBe(true);
        expect(aiMessage()).toMatchObject({
            toStream: true,
            streamComplete: false,
            statusText: 'Generating your answer…',
        });
        expect(pollMessageUntilSettled).toHaveBeenCalledWith('ai-1', expect.anything());

        resolvePoll({ kind: 'complete', message: polledRow({ content: 'All done' }) });
        await vi.waitFor(() => expect(state().disableInput).toBe(false));
        expect(aiMessage()).toMatchObject({ content: 'All done', status: 'complete', toStream: false });
    });

    it.each([
        ['omits client_id', undefined, undefined],
        ['repeats the same client_id', 'same', 'same'],
    ])(
        'only updates the AI row when the backend %s on both messages of a generating turn',
        async (_label, humanClientId, aiClientId) => {
            useChatStore.setState({ activeConversationId: 'c-1' });
            vi.mocked(apiClient.get).mockResolvedValueOnce({
                data: {
                    messages: [
                        { id: 'h-1', client_id: humanClientId, role: 'human', content: 'my question' },
                        { id: 'ai-1', client_id: aiClientId, role: 'ai', content: '', status: 'generating' },
                    ],
                },
            } as never);
            let midProgress: Message[] = [];
            vi.mocked(pollMessageUntilSettled).mockImplementation(async (_id: string, opts: PollOptions) => {
                opts.onProgress?.(polledRow({ status: 'generating', content: 'Writing…' }));
                midProgress = state().messages;
                return { kind: 'complete', message: polledRow({ content: 'The final answer' }) };
            });

            await state().fetchMessages('c-1');
            await vi.waitFor(() => expect(state().disableInput).toBe(false));

            const [humanMsg, aiMsg] = state().messages;
            // Unique, non-empty keys — they're the React key and what the poll matches on.
            expect(humanMsg.client_id).toBeTruthy();
            expect(aiMsg.client_id).toBeTruthy();
            expect(humanMsg.client_id).not.toBe(aiMsg.client_id);
            // The human bubble is never touched by the AI's progress or final content.
            expect(midProgress[0]).toMatchObject({ role: 'human', content: 'my question' });
            expect(humanMsg).toMatchObject({ id: 'h-1', content: 'my question' });
            expect(humanMsg.status).toBeUndefined();
            expect(aiMsg).toMatchObject({ id: 'ai-1', content: 'The final answer', status: 'complete' });
        }
    );

    it('keeps client_ids the backend already sent unique as they are', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: {
                messages: [
                    { id: 'h-1', client_id: 'client-h', role: 'human', content: 'q' },
                    { id: 'a-1', client_id: 'client-a', role: 'ai', content: 'a', status: 'complete' },
                ],
            },
        } as never);

        await state().fetchMessages('c-1');

        expect(state().messages.map((m) => m.client_id)).toEqual(['client-h', 'client-a']);
    });

    it('does not poll or lock the input when every row is settled', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: {
                messages: [
                    human(),
                    { id: 'ai-1', client_id: 'ai-client', role: 'ai', content: 'done', status: 'complete' },
                    human({ id: 'h-2', client_id: 'h-2' }),
                    { id: 'ai-2', client_id: 'ai-client-2', role: 'ai', content: '', status: 'failed', error: { code: 'x', message: 'm', retryable: true } },
                ],
            },
        } as never);

        await state().fetchMessages('c-1');

        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(state().disableInput).toBe(false);
        expect(state().messages).toHaveLength(4);
    });

    it('treats rows without a status as complete', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: { messages: [human(), { id: 'a', client_id: 'a', role: 'ai', content: 'old message' }] },
        } as never);

        await state().fetchMessages('c-1');

        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
        expect(aiMessage()?.toStream).toBeUndefined();
    });

    it('drops a stale response after the user switched conversation', async () => {
        useChatStore.setState({ activeConversationId: 'c-2' });
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: { messages: [human(), generatingAi()] },
        } as never);

        await state().fetchMessages('c-1');

        expect(state().messages).toEqual([]);
        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
    });
});

// ── cancelling a poll ────────────────────────────────────────────────────────

describe('setActiveConversationId', () => {
    const startPendingPoll = () => {
        let signal: AbortSignal | undefined;
        vi.mocked(pollMessageUntilSettled).mockImplementation((_id: string, opts: PollOptions) => {
            signal = opts.signal;
            return new Promise(() => {});
        });
        useChatStore.setState({ messages: [human(), generatingAi()], activeConversationId: 'c-1' });
        void state().trackGeneratingMessage('ai-client', 'ai-1');
        return () => signal;
    };

    it('cancels the recovery poll and releases the input when the conversation changes', () => {
        const getSignal = startPendingPoll();
        expect(state().disableInput).toBe(true);

        state().setActiveConversationId('c-other');

        expect(getSignal()?.aborted).toBe(true);
        expect(state().disableInput).toBe(false);
    });

    it('cancels the recovery poll when starting a new chat', () => {
        const getSignal = startPendingPoll();

        state().setActiveConversationId(null);

        expect(getSignal()?.aborted).toBe(true);
        expect(state().disableInput).toBe(false);
    });

    it('leaves the poll running when the already-active conversation is re-selected', () => {
        const getSignal = startPendingPoll();

        state().setActiveConversationId('c-1');

        expect(getSignal()?.aborted).toBe(false);
        expect(state().disableInput).toBe(true);
    });
});

// ── fetchConversations ───────────────────────────────────────────────────────

describe('fetchConversations', () => {
    it('prefers the server copy so a refetch refreshes a conversation title', async () => {
        useChatStore.setState({
            conversations: [{ id: 'c-1', title: 'New Conversation', updated_at: '2026-10-03T10:00:00' }],
        });
        vi.mocked(apiClient.get).mockResolvedValue({
            data: { conversations: [{ id: 'c-1', title: 'Pune cinema revenue', updated_at: '2026-10-03T10:00:09' }] },
        } as never);

        const pageLength = await state().fetchConversations();

        expect(state().conversations).toHaveLength(1);
        expect(state().conversations[0].title).toBe('Pune cinema revenue');
        // The pagination fix depends on the raw page length, not the merged list size.
        expect(pageLength).toBe(1);
    });
});

// ── what is specific to this app ─────────────────────────────────────────────

describe('source scope, citations and chart placement', () => {
    it('sends the chosen source scope and an abort signal with the question', async () => {
        useChatStore.setState({ sourceType: 'unstructured', selectedDocumentName: 'Policy.pdf' });
        mockStream([meta(), end]);

        await state().sendMessage('hi');

        expect(sendMessageStream).toHaveBeenCalledWith(
            expect.objectContaining({ conversationId: null, question: 'hi', sourceType: 'unstructured', documentName: 'Policy.pdf', signal: expect.any(AbortSignal) })
        );
    });

    it('keeps response_source and citations on the AI message through the end of the stream', async () => {
        mockStream([
            meta(),
            { event: 'response_source', data: { v: 'doc' } },
            delta('Answer [C1].'),
            { event: 'citations', data: { v: [{ citation_id: 'C1', document_id: 'd1', filename: 'f.pdf', page: 1, score: 0.9, doc_type: 'pdf' }] } },
            end,
        ]);

        await state().sendMessage('from the docs');

        expect(aiMessage()).toMatchObject({ response_source: 'doc', content: 'Answer [C1].', status: 'complete' });
        expect(aiMessage()?.citations?.[0]).toMatchObject({ citation_id: 'C1' });
    });

    it('places the chart where the text had got to when it arrived, and keeps the text around it', async () => {
        mockStream([
            meta(),
            delta('Opening. '),
            { event: 'generating_chart', data: {} },
            { event: 'chart_data', data: { v: { chart_type: 'bar', table_data: [{ a: 1 }] } } },
            { event: 'chart_widget_marker', data: {} },
            delta('Insight.'),
            end,
        ]);

        await state().sendMessage('hi');

        expect(aiMessage()).toMatchObject({ content: 'Opening. Insight.', hasChart: true, chartInsertedAtLength: 'Opening. '.length });
        expect(aiMessage()?.chart_data).toMatchObject({ chart_type: 'bar' });
        expect(state().generatingChart).toBe(false);
    });

    it('merges web content into the chart data', async () => {
        mockStream([
            meta(),
            { event: 'chart_data', data: { v: { chart_type: 'bar' } } },
            { event: 'web_content', data: { v: [{ title: 't', url: 'u' }] } },
            end,
        ]);

        await state().sendMessage('hi');

        expect(aiMessage()?.chart_data).toMatchObject({ chart_type: 'bar', web_content: [{ title: 't', url: 'u' }] });
    });
});

describe('a why investigation', () => {
    const planReady = (ids: string[]): ScriptedEvent => ({
        event: 'why_plan_ready',
        data: { steps: ids.map((id) => ({ id, rationale: `check ${id}` })) },
    });
    const stepDone = (id: string, status = 'done'): ScriptedEvent => ({
        event: 'why_step_done',
        data: { id, rationale: `check ${id}`, insight: `found ${id}`, status, sql: 'SELECT 1', rows: [] },
    });

    it('builds the plan, ticks the steps off as they finish and streams the synthesis', async () => {
        mockStream([
            meta(),
            { event: 'why_status', data: { v: 'Building investigation plan...', stage: 'planning' } },
            planReady(['s1', 's2']),
            stepDone('s1'),
            stepDone('s2', 'no_data'),
            delta('Because of X.'),
            { event: 'why_chart', data: { chart_data: { chart_type: 'bar' } } },
            end,
        ]);

        await state().sendMessage('why did revenue drop?');

        const ai = aiMessage();
        expect(ai?.why_plan?.map((s) => [s.id, s.status])).toEqual([['s1', 'done'], ['s2', 'no_data']]);
        expect(ai?.why_findings?.map((f) => f.id)).toEqual(['s1', 's2']);
        expect(ai).toMatchObject({ content: 'Because of X.', status: 'complete', why_summary_chart: { chart_type: 'bar' } });
    });

    it('shows the clarification question with its options and waits for the answer', async () => {
        mockStream([
            meta(),
            delta('Compared to what?'),
            { event: 'why_options', data: { id: 'reframe', status: 'pending', rationale: '', follow_up_options: ['vs last month', 'vs last year'] } },
            end,
        ]);

        await state().sendMessage('why did revenue drop?');

        expect(aiMessage()).toMatchObject({ why_stage: 'reframe_pending', content: 'Compared to what?' });
        expect(aiMessage()?.why_plan?.[0].follow_up_options).toEqual(['vs last month', 'vs last year']);
    });

    it('keeps the plan and the findings so far when the investigation fails part-way', async () => {
        mockStream([meta(), planReady(['s1', 's2']), stepDone('s1'), errorEvent({ code: 'llm_unavailable' }), end]);

        await state().sendMessage('why?');

        expect(aiMessage()).toMatchObject({ status: 'failed', error_code: 'llm_unavailable' });
        expect(aiMessage()?.why_plan).toHaveLength(2);
        expect(aiMessage()?.why_findings).toHaveLength(1);
    });

    it('keeps the plan and the findings so far when the user stops it', async () => {
        vi.mocked(stopMessage).mockResolvedValue(stoppedRow({ content: '' }));
        hangingStream([meta(), planReady(['s1', 's2']), stepDone('s1')]);
        const pending = state().sendMessage('why?');
        await vi.waitFor(() => expect(aiMessage()?.why_findings).toHaveLength(1));

        await state().stopGeneration();
        await pending;

        expect(aiMessage()).toMatchObject({ status: 'failed', error: { code: 'stopped_by_user' } });
        expect(aiMessage()?.why_plan).toHaveLength(2);
        expect(aiMessage()?.why_findings).toHaveLength(1);
    });

    it('does not finalize a recovered investigation as streaming: the polled row brings plan, findings and synthesis', async () => {
        useChatStore.setState({ messages: [human(), generatingAi({ why_plan: [{ id: 's1', status: 'pending', rationale: 'r' }] })] });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({
                content: 'Because of X.',
                why_stage: 'complete',
                why_plan: [{ id: 's1', status: 'done', rationale: 'r' }],
                why_findings: [{ id: 's1', status: 'done', rationale: 'r', insight: 'i' }],
                why_synthesis: 'Because of X.',
                why_summary_chart: { chart_type: 'bar' },
            }),
        });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()).toMatchObject({
            status: 'complete',
            toStream: false,
            why_stage: 'complete',
            why_synthesis: 'Because of X.',
            why_summary_chart: { chart_type: 'bar' },
        });
        expect(aiMessage()?.why_plan?.[0].status).toBe('done');
        expect(aiMessage()?.why_findings).toHaveLength(1);
    });
});

describe('recovered answers render like reloaded ones', () => {
    beforeEach(() => {
        useChatStore.setState({ messages: [human(), generatingAi()] });
    });

    it('a recovered document answer keeps its source', async () => {
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({ content: 'From the docs [C1].', response_source: 'doc' }),
        });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()).toMatchObject({ response_source: 'doc', content: 'From the docs [C1].' });
    });

    it('a recovered data answer brings its chart, SQL and source', async () => {
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({
            kind: 'complete',
            message: polledRow({
                content: 'Intro\n\n:::CHART_WIDGET:::\n\nInsights',
                chart_data: { chart_data: [{ a: 1 }] } as never,
                sql_query: 'SELECT a FROM t',
                response_source: 'db',
            }),
        });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()).toMatchObject({ response_source: 'db', sql_query: 'SELECT a FROM t', status: 'complete' });
        expect(aiMessage()?.chart_data).toEqual({ chart_data: [{ a: 1 }] });
        expect(aiMessage()?.hasChart).toBeUndefined();
    });

    it('a message loaded from history keeps the fields the list returns (source, SQL, why) next to its status', async () => {
        useChatStore.setState({ activeConversationId: 'c-1' });
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: {
                messages: [
                    human(),
                    { id: 'ai-1', role: 'ai', content: 'Because.', status: 'complete', response_source: 'db', sql_query: 'SELECT 1', why_stage: 'complete', why_plan: [{ id: 's1', status: 'done', rationale: 'r' }] },
                ],
            },
        } as never);

        await state().fetchMessages('c-1');

        expect(aiMessage()).toMatchObject({ client_id: 'ai-1', response_source: 'db', sql_query: 'SELECT 1', why_stage: 'complete' });
        expect(pollMessageUntilSettled).not.toHaveBeenCalled();
    });
});

describe('the other chat view that shares this store', () => {
    it('lets a question go out on the fixed conversation without navigating anywhere', async () => {
        useChatStore.setState({ activeConversationId: 'fixed-conv' });
        mockStream(
            [meta({ conversation_id: 'fixed-conv', is_new_conversation: false }), delta('ok'), end],
            { headers: { 'X-Message-ID': 'ai-1', 'X-Conversation-ID': 'fixed-conv' } }
        );

        await state().sendMessage('hi');

        expect(navigate).not.toHaveBeenCalled();
        expect(aiMessage()).toMatchObject({ content: 'ok', status: 'complete' });
        expect(apiClient.get).not.toHaveBeenCalledWith('/conversations', expect.anything());
    });
});

describe('the response format of a data answer', () => {
    it('keeps the format the backend announced on the AI message', async () => {
        mockStream([
            meta(),
            { event: 'response_source', data: { v: 'db' } },
            { event: 'response_format', data: { v: { format: 'ranking', insights: 'brief', followups: 2, default_view: 'chart' } } },
            delta('Opening.'),
            end,
        ]);

        await state().sendMessage('top campaigns');

        expect(aiMessage()?.response_format).toBe('ranking');
    });

    it('reads a format it does not know as legacy, so the answer renders as it always did', async () => {
        mockStream([meta(), { event: 'response_format', data: { v: { format: 'something_new' } } }, delta('x'), end]);
        await state().sendMessage('q');
        expect(aiMessage()?.response_format).toBe('legacy');
    });

    it('a recovered answer carries the format of the finished row', async () => {
        useChatStore.setState({ messages: [human(), generatingAi({ response_format: 'trend' })] });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({ kind: 'complete', message: polledRow({ response_format: 'comparison' }) });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()?.response_format).toBe('comparison');
    });

    it('a recovered answer keeps the format it already had when the row has none', async () => {
        useChatStore.setState({ messages: [human(), generatingAi({ response_format: 'trend' })] });
        vi.mocked(pollMessageUntilSettled).mockResolvedValue({ kind: 'complete', message: polledRow() });

        await state().trackGeneratingMessage('ai-client', 'ai-1');

        expect(aiMessage()?.response_format).toBe('trend');
    });
});

describe('the table of an answer stored in the older shape', () => {
    const old = (rows: unknown[], over: Record<string, unknown> = {}) => ({ chart_type: 'bar', table_data: rows, default_view: 'table', pagination: { current_page: 1, page_size: 50, total_rows: 9, total_pages: 1 }, ...over });
    const chartDataOf = () => aiMessage()?.chart_data as unknown as Record<string, unknown>;

    beforeEach(() => {
        useChatStore.setState({ messages: [human(), generatingAi({ id: 'ai-1', status: 'complete', toStream: false, chart_data: old([{ r: 1 }]) as never })] });
    });

    it('sends the page, search, sort and column filters to the backend', async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: old([{ r: 2 }]) } as never);

        await state().paginateTable('ai-1', { page: 2, limit: 25, search: 'west', sortBy: 'Revenue', sortDir: 'desc', columnFilters: { Region: 'w' } });

        expect(vi.mocked(apiClient.get)).toHaveBeenCalledWith('/chat/paginate/ai-1', {
            params: { page: 2, limit: 25, search: 'west', sort_by: 'Revenue', sort_dir: 'desc', column_filters: JSON.stringify({ Region: 'w' }) },
        });
        expect(chartDataOf().table_data).toEqual([{ r: 2 }]);
    });

    it('leaves out the params it was not given', async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: old([{ r: 2 }]) } as never);
        await state().paginateTable('ai-1', { page: 1, limit: 50 });
        expect(vi.mocked(apiClient.get)).toHaveBeenCalledWith('/chat/paginate/ai-1', { params: { page: 1, limit: 50 } });
    });

    it('carries the tab the answer opens on over a page that does not repeat it', async () => {
        const withoutView: Record<string, unknown> = old([{ r: 3 }]);
        delete withoutView.default_view;
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: withoutView } as never);
        await state().paginateTable('ai-1', { page: 2, limit: 50 });
        expect(chartDataOf().default_view).toBe('table');
    });

    it('shows the loading overlay while a page is fetched, and clears it after', async () => {
        let during: string | null = null;
        vi.mocked(apiClient.get).mockImplementationOnce(async () => {
            during = state().messageLoadingId;
            return { data: old([{ r: 2 }]) } as never;
        });
        await state().paginateTable('ai-1', { page: 2, limit: 50 });
        expect(during).toBe('ai-1');
        expect(state().messageLoadingId).toBeNull();
    });

    it('a failed fetch leaves the table as it was and says so', async () => {
        vi.mocked(apiClient.get).mockRejectedValueOnce({ response: { data: { message: 'nope' } } });
        await state().paginateTable('ai-1', { page: 2, limit: 50 });
        expect(chartDataOf().table_data).toEqual([{ r: 1 }]);
        expect(state().error).toBe('nope');
        expect(state().messageLoadingId).toBeNull();
    });
});

describe('a version 2 answer in the store', () => {
    const snap = (over: Record<string, unknown> = {}) => ({
        version: 2, title: 'T', layout: 'ranking', as_of: '2026-10-14T12:00:00+05:30', default_view: 'table', facts: { version: 2, format: 'ranking' },
        table: { layout: 'standard', rows: [{ r: 1 }], schema: [], pagination: { current_page: 1, page_size: 50, total_rows: 3, total_pages: 2 } }, ...over,
    });
    const page = (rows: unknown[]) => ({ version: 2, table: { layout: 'standard', rows, schema: [], pagination: { current_page: 2, page_size: 50, total_rows: 3, total_pages: 2 } } });
    const chartDataOf = () => aiMessage()?.chart_data as unknown as ReturnType<typeof snap>;

    beforeEach(() => {
        useChatStore.setState({ messages: [human(), generatingAi({ id: 'ai-1', status: 'complete', toStream: false, chart_data: snap() as never })] });
    });

    it('a search or sort replaces the table and keeps the facts and the tab', async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: page([{ r: 9 }]) } as never);
        await state().paginateTable('ai-1', { page: 1, limit: 50, search: 'x' }, false);
        expect(chartDataOf().table.rows).toEqual([{ r: 9 }]);
        expect(chartDataOf().facts).toEqual({ version: 2, format: 'ranking' });
        expect(chartDataOf().default_view).toBe('table');
    });

    it('scrolling adds the next rows to the table', async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: page([{ r: 2 }, { r: 3 }]) } as never);
        await state().paginateTable('ai-1', { page: 2, limit: 50 }, true);
        expect(chartDataOf().table.rows).toEqual([{ r: 1 }, { r: 2 }, { r: 3 }]);
        expect(chartDataOf().table.pagination.current_page).toBe(2);
        expect(chartDataOf().facts).toEqual({ version: 2, format: 'ranking' });
    });
});

describe('refreshMessage', () => {
    const before = { version: 2, title: 'T', as_of: '2026-10-14T10:00:00+05:30', facts: { version: 2, format: 'ranking', total: 1 }, table: { layout: 'standard', rows: [{ r: 1 }], schema: [] } };
    const fresh = { version: 2, title: 'T', as_of: '2026-10-14T15:00:00+05:30', refreshed_at: '2026-10-14T15:00:00+05:30', facts: { version: 2, format: 'ranking', total: 9 }, table: { layout: 'standard', rows: [{ r: 7 }], schema: [] } };
    const chartDataOf = () => aiMessage()?.chart_data as unknown as Record<string, unknown>;

    beforeEach(() => {
        vi.mocked(apiClient.post).mockReset();
        useChatStore.setState({ refreshingId: null, messages: [human(), generatingAi({ id: 'ai-1', status: 'complete', toStream: false, content: 'Written summary.', chart_data: { ...before, default_view: 'table' } as never })] });
    });

    it('replaces the answer\'s table and numbers with the fresh ones, and leaves the written text alone', async () => {
        vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: fresh, refreshed_at: fresh.as_of } } as never);

        expect(await state().refreshMessage('ai-1')).toBe(true);

        expect(vi.mocked(apiClient.post).mock.calls[0][0]).toBe('/chat/ai-1/refresh');
        expect((chartDataOf().table as { rows: unknown[] }).rows).toEqual([{ r: 7 }]);
        expect((chartDataOf().facts as { total: number }).total).toBe(9);
        expect(chartDataOf().refreshed_at).toBe(fresh.refreshed_at);
        expect(aiMessage()?.content).toBe('Written summary.');
        expect(state().refreshingId).toBeNull();
    });

    it('keeps the tab the answer opens on when the fresh data does not repeat it', async () => {
        vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: fresh } } as never);
        await state().refreshMessage('ai-1');
        expect(chartDataOf().default_view).toBe('table');
    });

    it('never carries facts from before the refresh next to fresh rows', async () => {
        vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: { ...fresh, facts: null } } } as never);
        await state().refreshMessage('ai-1');
        expect(chartDataOf().facts).toBeNull();
    });

    it('an answer stored in the older shape is refreshed in place, in that shape', async () => {
        const old = { chart_type: 'bar', table_data: [{ r: 1 }], facts: { version: 1, format: 'ranking' }, default_view: 'chart' };
        useChatStore.setState({ messages: [human(), generatingAi({ id: 'ai-1', status: 'complete', toStream: false, chart_data: old as never })] });
        const refreshed = { chart_type: 'bar', table_data: [{ r: 5 }], facts: { version: 1, format: 'ranking', total: 4 }, refreshed_at: '2026-10-14T15:00:00+05:30' };
        vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: refreshed } } as never);

        await state().refreshMessage('ai-1');

        expect(chartDataOf().table_data).toEqual([{ r: 5 }]);
        expect(chartDataOf().version).toBeUndefined();
        expect(chartDataOf().default_view).toBe('chart');
    });

    it('a failed refresh leaves the answer as it was and says so', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('boom'));

        expect(await state().refreshMessage('ai-1')).toBe(false);

        expect((chartDataOf().table as { rows: unknown[] }).rows).toEqual([{ r: 1 }]);
        expect(state().refreshingId).toBeNull();
    });

    it('an empty reply is a failed refresh', async () => {
        vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: null } } as never);
        expect(await state().refreshMessage('ai-1')).toBe(false);
        expect(state().refreshingId).toBeNull();
    });

    it('one refresh at a time', async () => {
        useChatStore.setState({ refreshingId: 'ai-other' });
        expect(await state().refreshMessage('ai-1')).toBe(false);
        expect(vi.mocked(apiClient.post)).not.toHaveBeenCalled();
    });
});

describe('the conversation list', () => {
    const info = (id: string, updated: string, over: Record<string, unknown> = {}) => ({ id, title: id, updated_at: updated, ...over });
    const listed = () => state().conversations.map((c) => c.id);

    beforeEach(() => {
        useChatStore.setState({ conversations: [], conversationsTotal: 0, conversationSearch: '', fetchingConversations: false });
    });

    it("keeps the server's total (not just the pages loaded) and lists pinned conversations first", async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({
            data: {
                total_count: 45,
                conversations: [info('a', '2026-10-19T12:00:00'), info('p', '2026-10-01T12:00:00', { pinned_at: '2026-10-10T12:00:00' }), info('b', '2026-10-18T12:00:00')],
            },
        } as never);

        const total = await state().fetchConversations(0, 20);

        expect(total).toBe(45);
        expect(state().conversationsTotal).toBe(45);
        expect(listed()).toEqual(['p', 'a', 'b']);
    });

    it('adds the next page to the list instead of replacing it', async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { total_count: 3, conversations: [info('a', '2026-10-19T12:00:00')] } } as never);
        await state().fetchConversations(0, 1);
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { total_count: 3, conversations: [info('b', '2026-10-18T12:00:00')] } } as never);
        await state().fetchConversations(1, 1);
        expect(listed()).toEqual(['a', 'b']);
    });

    it('a search sends the term, replaces the list with the matches and counts the matches', async () => {
        useChatStore.setState({ conversations: [info('a', '2026-10-19T12:00:00') as never, info('b', '2026-10-18T12:00:00') as never], conversationsTotal: 2 });
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { total_count: 1, conversations: [info('b', '2026-10-18T12:00:00')] } } as never);

        await state().searchConversations('  rev  ');

        expect(vi.mocked(apiClient.get)).toHaveBeenLastCalledWith('/conversations', { params: { skip: 0, limit: 20, search: 'rev' } });
        expect(listed()).toEqual(['b']);
        expect(state().conversationsTotal).toBe(1);
        expect(state().conversationSearch).toBe('rev');
    });

    it('later pages of a search keep the term', async () => {
        vi.mocked(apiClient.get).mockResolvedValue({ data: { total_count: 0, conversations: [] } } as never);
        await state().searchConversations('rev');
        await state().fetchConversations(20, 20);
        expect(vi.mocked(apiClient.get)).toHaveBeenLastCalledWith('/conversations', { params: { skip: 20, limit: 20, search: 'rev' } });
    });

    it('one character is not searched for (the list stays whole), and clearing the search brings the whole list back', async () => {
        vi.mocked(apiClient.get).mockResolvedValue({ data: { total_count: 1, conversations: [info('a', '2026-10-19T12:00:00')] } } as never);
        await state().searchConversations('r');
        expect(state().conversationSearch).toBe('');
        expect(vi.mocked(apiClient.get)).not.toHaveBeenCalled();

        await state().searchConversations('rev');
        await state().searchConversations('');
        expect(vi.mocked(apiClient.get)).toHaveBeenLastCalledWith('/conversations', { params: { skip: 0, limit: 20 } });
        expect(state().conversationSearch).toBe('');
    });

    it('a page that arrives after the search changed is dropped', async () => {
        let release!: (value: unknown) => void;
        vi.mocked(apiClient.get).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }) as never);
        const stale = state().fetchConversations(20, 20);                    // a scroll page of the unfiltered list, in flight
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { total_count: 1, conversations: [info('match', '2026-10-19T12:00:00')] } } as never);
        await state().searchConversations('rev');

        release({ data: { total_count: 45, conversations: [info('old-page', '2026-09-01T12:00:00')] } });
        await stale;

        expect(listed()).toEqual(['match']);
        expect(state().conversationsTotal).toBe(1);
    });

    describe('pinning', () => {
        beforeEach(() => {
            useChatStore.setState({ conversations: [info('a', '2026-10-19T12:00:00') as never, info('b', '2026-10-18T12:00:00') as never] });
        });

        it('moves the conversation to the top at once and keeps the date the server gives', async () => {
            let during: string[] = [];
            vi.mocked(apiClient.put).mockImplementationOnce(async () => {
                during = listed();
                return { data: { id: 'b', pinned_at: '2026-10-19T13:00:00' } } as never;
            });

            await state().pinConversation('b', true);

            expect(during).toEqual(['b', 'a']);
            expect(vi.mocked(apiClient.put)).toHaveBeenCalledWith('/conversations/b/pin', { pinned: true });
            expect(state().conversations[0]).toMatchObject({ id: 'b', pinned_at: '2026-10-19T13:00:00' });
        });

        it('unpinning puts it back by activity', async () => {
            useChatStore.setState({ conversations: [info('b', '2026-10-18T12:00:00', { pinned_at: '2026-10-19T13:00:00' }) as never, info('a', '2026-10-19T12:00:00') as never] });
            vi.mocked(apiClient.put).mockResolvedValueOnce({ data: { id: 'b', pinned_at: null } } as never);
            await state().pinConversation('b', false);
            expect(listed()).toEqual(['a', 'b']);
            expect(state().conversations[1].pinned_at).toBeNull();
        });

        it('puts it back and says so when the server refuses', async () => {
            vi.mocked(apiClient.put).mockRejectedValueOnce(new Error('offline'));
            await expect(state().pinConversation('b', true)).rejects.toThrow('offline');
            expect(listed()).toEqual(['a', 'b']);
            expect(state().conversations.every((c) => !c.pinned_at)).toBe(true);
        });
    });

    describe('rename and delete', () => {
        beforeEach(() => {
            useChatStore.setState({ conversations: [info('a', '2026-10-19T12:00:00') as never, info('b', '2026-10-18T12:00:00') as never], conversationsTotal: 2 });
        });

        it('delete removes the conversation and lowers the total', async () => {
            vi.mocked(apiClient.delete).mockResolvedValueOnce({} as never);
            await state().deleteConversation('a');
            expect(listed()).toEqual(['b']);
            expect(state().conversationsTotal).toBe(1);
        });

        it('a failed delete throws, so the caller can say so, and leaves the list as it was', async () => {
            vi.mocked(apiClient.delete).mockRejectedValueOnce(new Error('boom'));
            await expect(state().deleteConversation('a')).rejects.toThrow('boom');
            expect(listed()).toEqual(['a', 'b']);
            expect(state().conversationsTotal).toBe(2);
        });

        it('rename changes the title; a failed rename throws and leaves it', async () => {
            vi.mocked(apiClient.patch).mockResolvedValueOnce({} as never);
            await state().renameConversation('a', 'New name');
            expect(state().conversations.find((c) => c.id === 'a')?.title).toBe('New name');

            vi.mocked(apiClient.patch).mockRejectedValueOnce(new Error('boom'));
            await expect(state().renameConversation('b', 'Other')).rejects.toThrow('boom');
            expect(state().conversations.find((c) => c.id === 'b')?.title).toBe('b');
        });
    });
});

describe('changing the period of an answer', () => {
    const period = (end: string) => ({
        v: 1, status: 'bound', editable: true, reason: null, edited: false, text_range: `1 Apr - ${end}`, summary_range: '1 Apr - 18 Oct 2026',
        periods: [{ id: 'p1', role: 'primary', name: 'This financial year to date', label: 'FY-27 to date', range_text: `1 Apr - ${end}`, start: '2026-04-01', end, mode: 'rolling', can_roll: true }],
    });
    const snap = (end: string, rows: unknown[], over: Record<string, unknown> = {}) => ({
        version: 2, title: 'T', layout: 'ranking', as_of: '2026-10-18T12:00:00+05:30', default_view: 'table', facts: { version: 2, format: 'ranking', total: 1 },
        time_period: period(end), table: { layout: 'standard', rows, schema: [], pagination: { current_page: 1, page_size: 50, total_rows: 9, total_pages: 1 } }, ...over,
    });
    const chartDataOf = () => aiMessage()?.chart_data as unknown as ReturnType<typeof snap>;
    const request = { period_id: 'p1', choice: { kind: 'preset' as const, id: 'last_7_days' } };

    beforeEach(() => {
        vi.mocked(apiClient.put).mockReset();
        vi.mocked(apiClient.get).mockReset();
        useChatStore.setState({ refreshingId: null, messageLoadingId: null, messages: [human(), generatingAi({ id: 'ai-1', status: 'complete', toStream: false, content: 'Written summary.', chart_data: snap('2026-10-18', [{ r: 1 }]) as never })] });
    });

    it('sends the choice, then replaces the answer with the one for the new dates, and leaves the written text alone', async () => {
        const fresh = snap('2026-10-17', [{ r: 7 }], { default_view: undefined, facts: { version: 2, format: 'ranking', total: 9 } });
        vi.mocked(apiClient.put).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: fresh, refreshed_at: 'x' } } as never);

        expect(await state().editMessagePeriod('ai-1', request)).toEqual({ ok: true });

        expect(vi.mocked(apiClient.put)).toHaveBeenCalledWith('/chat/ai-1/period', request);
        expect(chartDataOf().table.rows).toEqual([{ r: 7 }]);
        expect(chartDataOf().time_period.text_range).toBe('1 Apr - 2026-10-17');
        expect((chartDataOf().facts as { total: number }).total).toBe(9);          // the new numbers, not the old ones
        expect(chartDataOf().default_view).toBe('table');                          // the tab the answer opens on stays
        expect(aiMessage()?.content).toBe('Written summary.');
        expect(state().refreshingId).toBeNull();
    });

    it('never puts the facts of the old dates beside the rows of the new ones', async () => {
        vi.mocked(apiClient.put).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: snap('2026-10-17', [], { facts: null }) } } as never);
        await state().editMessagePeriod('ai-1', request);
        expect(chartDataOf().facts).toBeNull();
    });

    it("a refusal leaves the answer as it was, and carries the backend's sentence", async () => {
        vi.mocked(apiClient.put).mockRejectedValueOnce({ response: { status: 502, data: { detail: { code: 'query_failed', message: 'The query could not run for those dates.' } } } });

        expect(await state().editMessagePeriod('ai-1', request)).toEqual({ ok: false, error: 'The query could not run for those dates.' });

        expect(chartDataOf().table.rows).toEqual([{ r: 1 }]);
        expect(chartDataOf().time_period.text_range).toBe('1 Apr - 2026-10-18');
        expect(state().refreshingId).toBeNull();
    });

    it('a server that cannot be reached is a failure with a sentence, not a throw', async () => {
        vi.mocked(apiClient.put).mockRejectedValueOnce(new Error('Network Error'));
        const result = await state().editMessagePeriod('ai-1', request);
        expect(result).toEqual({ ok: false, error: expect.stringMatching(/change the period/i) });
        expect(state().refreshingId).toBeNull();
    });

    it('an empty reply is a failure', async () => {
        vi.mocked(apiClient.put).mockResolvedValueOnce({ data: { message_id: 'ai-1', chart_data: null } } as never);
        expect((await state().editMessagePeriod('ai-1', request)).ok).toBe(false);
        expect(chartDataOf().table.rows).toEqual([{ r: 1 }]);
    });

    it('one change or refresh at a time', async () => {
        useChatStore.setState({ refreshingId: 'ai-other' });
        expect((await state().editMessagePeriod('ai-1', request)).ok).toBe(false);
        expect(vi.mocked(apiClient.put)).not.toHaveBeenCalled();
    });

    it('a page of rows asked for the old dates is dropped when it arrives after the dates changed', async () => {
        let release!: (value: unknown) => void;
        vi.mocked(apiClient.get).mockReturnValueOnce(new Promise((resolve) => { release = resolve; }) as never);
        const paging = state().paginateTable('ai-1', { page: 2, limit: 50 }, true);

        // meanwhile the period is changed: the answer now holds the rows of the new dates
        useChatStore.setState({ messages: [human(), generatingAi({ id: 'ai-1', status: 'complete', toStream: false, chart_data: snap('2026-10-17', [{ r: 7 }]) as never })] });
        release({ data: { version: 2, table: { layout: 'standard', rows: [{ r: 'old' }], schema: [], pagination: { current_page: 2, page_size: 50, total_rows: 9, total_pages: 2 } } } });
        await paging;

        expect(chartDataOf().table.rows).toEqual([{ r: 7 }]);
        expect(state().messageLoadingId).toBeNull();
    });

    it('a page asked for the dates still on screen is folded in as always', async () => {
        vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { version: 2, table: { layout: 'standard', rows: [{ r: 2 }], schema: [], pagination: { current_page: 2, page_size: 50, total_rows: 9, total_pages: 2 } } } } as never);
        await state().paginateTable('ai-1', { page: 2, limit: 50 }, true);
        expect(chartDataOf().table.rows).toEqual([{ r: 1 }, { r: 2 }]);
        expect(chartDataOf().time_period.text_range).toBe('1 Apr - 2026-10-18');
    });
});
