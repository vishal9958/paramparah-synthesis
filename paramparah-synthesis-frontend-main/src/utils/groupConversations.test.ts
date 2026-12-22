import { describe, expect, it } from 'vitest';
import type { ConversationInfo } from '../types';
import { parseServerDate, sortConversations, splitPinned } from './groupConversations';

const NOW = new Date(2026, 9, 19, 15, 30, 0);
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3600 * 1000).toISOString();
const convo = (id: string, updatedHoursAgo: number, over: Partial<ConversationInfo> = {}): ConversationInfo => ({
    id, title: id, updated_at: ago(updatedHoursAgo), ...over,
});

describe('parseServerDate', () => {
    it('reads a naive timestamp (what the backend sends) as UTC', () => {
        expect(parseServerDate('2026-10-19T10:00:00')?.toISOString()).toBe('2026-10-19T10:00:00.000Z');
    });

    it('keeps a timestamp that has a zone', () => {
        expect(parseServerDate('2026-10-19T10:00:00Z')?.toISOString()).toBe('2026-10-19T10:00:00.000Z');
        expect(parseServerDate('2026-10-19T15:30:00+05:30')?.toISOString()).toBe('2026-10-19T10:00:00.000Z');
    });

    it('is null for nothing or for text that is not a date', () => {
        expect(parseServerDate(undefined)).toBeNull();
        expect(parseServerDate(null)).toBeNull();
        expect(parseServerDate('')).toBeNull();
        expect(parseServerDate('yesterday')).toBeNull();
    });
});

describe('sortConversations', () => {
    it('lists the most recently active first', () => {
        expect(sortConversations([convo('old', 30), convo('new', 1), convo('mid', 10)]).map((c) => c.id)).toEqual(['new', 'mid', 'old']);
    });

    it('lists pinned ones first, the most recently pinned first, then the rest by activity', () => {
        const list = [
            convo('a', 1),
            convo('pinned-early', 50, { pinned_at: ago(40) }),
            convo('b', 5),
            convo('pinned-late', 90, { pinned_at: ago(2) }),
        ];
        expect(sortConversations(list).map((c) => c.id)).toEqual(['pinned-late', 'pinned-early', 'a', 'b']);
    });

    it('does not change the list it was given', () => {
        const list = [convo('old', 30), convo('new', 1)];
        sortConversations(list);
        expect(list.map((c) => c.id)).toEqual(['old', 'new']);
    });

    it('puts a conversation with no date last', () => {
        expect(sortConversations([convo('none', 0, { updated_at: undefined }), convo('dated', 100)]).map((c) => c.id)).toEqual(['dated', 'none']);
    });
});

describe('splitPinned', () => {
    it('separates the pinned conversations from the others, keeping the order within each', () => {
        const list = sortConversations([
            convo('a', 1), convo('pinned-early', 50, { pinned_at: ago(40) }), convo('b', 5), convo('pinned-late', 90, { pinned_at: ago(2) }),
        ]);
        const { pinned, others } = splitPinned(list);
        expect(pinned.map((c) => c.id)).toEqual(['pinned-late', 'pinned-early']);
        expect(others.map((c) => c.id)).toEqual(['a', 'b']);
    });

    it('has no pinned conversations when none is pinned, and nothing for no conversations', () => {
        expect(splitPinned([convo('a', 1), convo('b', 2)]).pinned).toEqual([]);
        expect(splitPinned([])).toEqual({ pinned: [], others: [] });
    });

    it('treats a missing or null pinned_at as not pinned', () => {
        const { pinned, others } = splitPinned([convo('x', 1, { pinned_at: null }), convo('y', 2)]);
        expect(pinned).toEqual([]);
        expect(others.map((c) => c.id)).toEqual(['x', 'y']);
    });
});
