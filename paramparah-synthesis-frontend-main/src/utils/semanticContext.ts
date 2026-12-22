import type { MessageContext, StructuredContextPayload, UnstructuredContextPayload } from '../types';

export function isStructuredContext(ctx: MessageContext): ctx is MessageContext & { structured_context: StructuredContextPayload } {
    return ctx.structured_context != null;
}

export function isUnstructuredContext(ctx: MessageContext): ctx is MessageContext & { unstructured_context: UnstructuredContextPayload } {
    return ctx.unstructured_context != null;
}
