import type { Message } from '../types';

// A failed turn (the human question plus its failed AI reply) is only worth showing while
// it's the last thing in the chat, where it carries the Retry button. Once anything comes
// after it — the user retried, or asked something new — it's hidden. Deciding by position
// (not by remembering a click) is what keeps this consistent after a reload: the backend
// keeps failed turns in the conversation forever.
export function getVisibleMessages(messages: Message[]): Message[] {
    const hidden = new Set<number>();

    for (let i = 0; i < messages.length - 1; i++) {
        const m = messages[i];
        if (m.role === 'ai' && m.status === 'failed') {
            hidden.add(i);
            if (i > 0 && messages[i - 1].role === 'human') hidden.add(i - 1);
        }
    }

    if (hidden.size === 0) return messages;
    return messages.filter((_, i) => !hidden.has(i));
}
