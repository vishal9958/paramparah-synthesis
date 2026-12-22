import type { Citation, MessageError, ResponseFormat, ResponseSource, ResponseView, WhyFinding, WhyPlanStep, WebContentItem } from '../types';

// Payload of the `response_format` event (right after `response_source`). Only `format` is read;
// `default_view` also arrives inside `chart_data`, which is the copy that gets persisted, so that is
// the one the UI uses. The rest are prompt knobs.
export interface ResponseFormatEventData {
    format: ResponseFormat;
    insights?: string;
    followups?: number;
    default_view?: ResponseView | null;
}

export interface ChatStreamMeta {
    conversation_id: string;
    message_id: string;
    human_message_id: string;
    is_new_conversation: boolean;
}

// Terminal failure event. Always followed by exactly one `end`. `partial: true`
// means some answer text had already streamed and is kept.
export interface ChatStreamError extends MessageError {
    message_id: string;
    conversation_id: string;
}

// Discriminated union of every SSE event the /chat/stream endpoint can emit.
// Keeping these typed (instead of ad-hoc `JSON.parse` + `any`) means new/renamed
// backend event shapes surface as compile errors here rather than silent runtime bugs.
export type ChatSSEEvent =
    // Always the first event: the ids needed to recover the answer after a dropped connection.
    | { event: 'meta'; data: { v: ChatStreamMeta } }
    | { event: 'error'; data: { v: ChatStreamError } }
    | { event: 'status' | 'why_status'; data: { v: string } }
    | { event: 'delta'; data: { v: string } }
    | { event: 'generating_chart'; data: unknown }
    | { event: 'generated_chart'; data: unknown }
    | { event: 'chart_data'; data: { v: Record<string, any> } }
    | { event: 'chart_widget_marker'; data: unknown }
    // The inline `context` event was dropped by the backend — full sources context is
    // now fetched lazily via GET /context/messages/{id} only when the user opens the
    // Sources panel. `response_source` remains as the lightweight early signal.
    | { event: 'response_source'; data: { v: ResponseSource } }
    | { event: 'response_format'; data: { v: ResponseFormatEventData } }
    | { event: 'citations'; data: { v: Citation[] } }
    | { event: 'conversation_id'; data: { v: string } }
    | { event: 'message_id'; data: { v: string } }
    | { event: 'citation_context'; data: { v: string } }
    | { event: 'web_content'; data: { v: WebContentItem[] } }
    | { event: 'why_plan_ready'; data: { steps: Omit<WhyPlanStep, 'status'>[] } }
    | { event: 'why_options'; data: WhyPlanStep }
    | { event: 'why_step_done'; data: WhyFinding & { status: WhyPlanStep['status'] } }
    | { event: 'why_chart'; data: { chart_data: Record<string, any> } }
    | { event: 'end'; data: unknown };

export type ChatSSEEventName = ChatSSEEvent['event'];

// Raw envelope yielded by the SSE parser before it's cast to ChatSSEEvent at the dispatch site.
export interface RawSSEEnvelope {
    event: string;
    data: unknown;
}
