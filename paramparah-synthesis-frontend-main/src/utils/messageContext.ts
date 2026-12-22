import type { MessageContext } from '../types';

// The `context` SSE event's payload shape has drifted between the original handoff
// doc (a `semantic_context` wrapper key) and the real persisted GET /messages format
// (structured_context/unstructured_context as direct sibling fields on `context`).
// This normalizes either shape into our canonical MessageContext, and splits out
// `sql_query` — which is persisted as a sibling field on the Message, not nested
// inside `context` — regardless of which shape the live event bundled it in.
export function normalizeMessageContextPayload(raw: Record<string, any>): { context: MessageContext; sql_query?: string } {
    const sql_query: string | undefined = raw?.sql_query ?? undefined;

    if (raw?.semantic_context) {
        const sc = raw.semantic_context;
        const isUnstructured = 'unstructured_context' in sc;
        return {
            context: {
                question: raw.question,
                source_used: raw.source_used,
                workspace_id: raw.workspace_id,
                routing_reasoning: raw.routing_reasoning,
                routing_confidence: raw.routing_confidence,
                structured_context: isUnstructured ? null : sc,
                unstructured_context: isUnstructured ? sc.unstructured_context : null,
            },
            sql_query,
        };
    }

    // Already flat — matches the real persisted GET /messages shape.
    const { sql_query: _sq, ...rest } = raw;
    return { context: rest as MessageContext, sql_query };
}
