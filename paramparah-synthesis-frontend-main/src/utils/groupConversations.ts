import type { ConversationInfo } from '../types';

// The chat list: pinned chats first (the most recently pinned first), then the rest by when they were last active.

/** A timestamp from the backend (naive UTC, no zone designator) as a Date; null when it is missing or unreadable. */
export function parseServerDate(value?: string | null): Date | null {
    if (!value) return null;
    const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(value);
    const date = new Date(hasZone ? value : `${value}Z`);
    return Number.isNaN(date.getTime()) ? null : date;
}

const stamp = (value?: string | null): number => parseServerDate(value)?.getTime() ?? 0;

/** Pinned first (the most recently pinned first), then by last activity, newest first. A new array; the input is untouched. */
export function sortConversations(conversations: ConversationInfo[]): ConversationInfo[] {
    return [...conversations].sort((a, b) => {
        const pinnedA = !!a.pinned_at;
        const pinnedB = !!b.pinned_at;
        if (pinnedA !== pinnedB) return pinnedA ? -1 : 1;
        if (pinnedA && pinnedB) {
            const byPin = stamp(b.pinned_at) - stamp(a.pinned_at);
            if (byPin !== 0) return byPin;
        }
        return stamp(b.updated_at) - stamp(a.updated_at);
    });
}

/** The pinned conversations and the others, each keeping the input order (use sortConversations first). */
export function splitPinned(conversations: ConversationInfo[]): { pinned: ConversationInfo[]; others: ConversationInfo[] } {
    const pinned: ConversationInfo[] = [];
    const others: ConversationInfo[] = [];
    for (const conversation of conversations) (conversation.pinned_at ? pinned : others).push(conversation);
    return { pinned, others };
}
