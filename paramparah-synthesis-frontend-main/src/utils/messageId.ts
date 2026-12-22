// A message id the backend knows. Streaming placeholders ("ai-streaming-…"), optimistic copies
// ("temp-…") and user messages have no stored answer to act on yet. Kept free of imports so UI
// helpers can use it without pulling in the API client.
export function isRealMessageId(id?: string): boolean {
    if (!id) return false;
    return !id.startsWith('ai-streaming-') && !id.startsWith('temp-') && !id.startsWith('user-');
}
