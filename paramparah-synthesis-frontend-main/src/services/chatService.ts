// src/services/chatService.ts
import apiClient from '../api/axios';
import fetchWithAuth from '../api/fetchWithAuth';
import type {
    ChartData,
    Message,
    MessageContext,
    MessageError,
    MessageStatus,
    ResponseFormat,
    ResponseSource,
    SourceType,
    WhyFinding,
    WhyPlanStep,
} from '../types';
import type { RawSSEEnvelope } from '../types/sse';
import { ChatStreamHttpError } from '../utils/chatErrors';

export interface SendMessageStreamParams {
    conversationId: string | null;
    question: string;
    sourceType?: SourceType;
    documentName?: string | null;
    // Aborting only detaches this client — the server keeps generating on purpose (so a dropped
    // connection can recover). To actually stop the work, also call stopMessage().
    signal?: AbortSignal;
}

export async function sendMessageStream(params: SendMessageStreamParams): Promise<Response> {
    const body: Record<string, unknown> = {
        conversation_id: params.conversationId,
        question: params.question,
    };
    // Omit source_type/document_name when unset so the wire payload matches the
    // backend's "optional fields, default auto" contract instead of always sending them.
    if (params.sourceType && params.sourceType !== 'auto') {
        body.source_type = params.sourceType;
    }
    if (params.documentName) {
        body.document_name = params.documentName;
    }

    const response = await fetchWithAuth('/chat/stream', {
        method: 'POST',
        body: JSON.stringify(body),
        signal: params.signal,
    });

    if (!response.ok || !response.body) {
        let detail: string | null = null;
        try {
            const errorBody = await response.json();
            if (typeof errorBody?.detail === 'string') detail = errorBody.detail;
        } catch {
            // Body wasn't JSON (proxy error page, empty body, ...) — status alone is enough.
        }
        const retryAfter = Number(response.headers.get('Retry-After'));
        throw new ChatStreamHttpError(
            response.status,
            detail,
            Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
        );
    }

    return response;
}

function parseSSEBlock(block: string): RawSSEEnvelope | null {
    // Lines starting with ':' are SSE comments (the backend's `: ping` heartbeat) — drop them.
    const lines = block.split('\n').filter((l) => l.length > 0 && !l.startsWith(':'));
    const eventLine = lines.find((l) => l.startsWith('event:'));
    const dataLines = lines.filter((l) => l.startsWith('data:'));
    if (!eventLine || dataLines.length === 0) return null;

    const event = eventLine.slice('event:'.length).trim();
    const dataString = dataLines.map((l) => l.slice('data:'.length)).join('\n').trim();

    try {
        return { event, data: JSON.parse(dataString) };
    } catch (e) {
        console.error(`Error parsing ${event} JSON:`, e, 'Raw data:', dataString);
        return null;
    }
}

// Reads the SSE response body and yields one raw { event, data } envelope per
// parsed block. Owns the ReadableStream/decode/leftover-buffer bookkeeping only —
// it has no knowledge of event names, so new backend event types need no change here.
// It does not report whether `end` was seen; callers track that from the events themselves.
export async function* streamChatEvents(response: Response): AsyncGenerator<RawSSEEnvelope> {
    if (!response.body) return;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let leftover = '';

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                leftover += decoder.decode();
                break;
            }

            // Normalize CRLF so frames split on a blank line regardless of the server's line endings.
            const chunk = (leftover + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
            const eventBlocks = chunk.split('\n\n');
            leftover = eventBlocks.pop() || '';

            for (const block of eventBlocks) {
                if (!block.trim()) continue;
                const envelope = parseSSEBlock(block);
                if (!envelope) continue;

                yield envelope;
                if (envelope.event === 'end') return;
            }
        }

        // The connection closed cleanly mid-frame — still deliver whatever complete block is left.
        const tail = leftover.replace(/\r\n/g, '\n');
        if (tail.trim()) {
            const envelope = parseSSEBlock(tail);
            if (envelope) yield envelope;
        }
    } finally {
        try {
            await reader.cancel();
        } catch {
            // Already closed or errored — nothing left to release.
        }
    }
}

export interface FetchMessagesResult {
    messages: Message[];
}

export async function fetchMessages(conversationId: string): Promise<FetchMessagesResult> {
    const response = await apiClient.get(`/conversations/${conversationId}/messages`);
    return { messages: response.data.messages || [] };
}

// GET /chat/messages/{id} — the recovery endpoint: the answer keeps generating on the
// server after the client disconnects, so a dropped stream can be completed by polling this.
// Same fields as one message of GET /conversations/{id}/messages, so a recovered answer
// renders exactly like a reloaded one (the payload — chart, sources, why — arrives with `complete`).
export interface PolledMessage {
    id: string;
    conversation_id: string;
    role: 'human' | 'ai';
    status: MessageStatus;
    content: string;
    chart_data: ChartData | null;
    response_source: ResponseSource;
    response_format?: ResponseFormat | null;
    sql_query: string | null;
    why_stage: 'complete' | 'reframe_pending' | null;
    why_plan: WhyPlanStep[] | null;
    why_findings: WhyFinding[] | null;
    why_synthesis: string | null;
    why_summary_chart: Message['why_summary_chart'] | null;
    why_summary_sql: string | null;
    why_summary_rows: Message['why_summary_rows'] | null;
    error_code: string | null;
    error: MessageError | null;
    created_at: string;
    updated_at: string;
}

// POST /chat/messages/{id}/stop — closes the row as failed / stopped_by_user (partial text kept)
// and cancels generation server-side. Idempotent and race-safe: if the message already finished,
// the response is that message unchanged (status complete, or failed with its original error).
export async function stopMessage(messageId: string): Promise<PolledMessage> {
    const response = await apiClient.post<PolledMessage>(`/chat/messages/${messageId}/stop`);
    return response.data;
}

export async function getMessageStatus(messageId: string, signal?: AbortSignal): Promise<PolledMessage> {
    const response = await apiClient.get<PolledMessage>(`/chat/messages/${messageId}`, { signal });
    return response.data;
}

export interface MessageContextResult {
    message_id: string;
    response_source: ResponseSource;
    sql_query: string | null;
    context: MessageContext | null;
}

// Full sources context (incl. selected_tables for non-db answers, matched KPIs,
// business rules, document chunks, etc.) is no longer sent inline via SSE or the
// bulk /messages list — fetch it lazily only when the user opens the Sources panel.
export async function fetchMessageContext(messageId: string): Promise<MessageContextResult> {
    const response = await apiClient.get(`/context/messages/${messageId}`);
    return response.data;
}
