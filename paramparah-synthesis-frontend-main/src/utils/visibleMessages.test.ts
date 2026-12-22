import { describe, expect, it } from 'vitest';
import { getVisibleMessages } from './visibleMessages';
import type { Message } from '../types';

const human = (id: string): Message => ({ id, client_id: id, role: 'human', content: `q-${id}` });
const ai = (id: string, status?: Message['status']): Message => ({
    id,
    client_id: id,
    role: 'ai',
    content: `a-${id}`,
    status,
});

describe('getVisibleMessages', () => {
    it('returns the same array when nothing failed', () => {
        const messages = [human('h1'), ai('a1'), human('h2'), ai('a2', 'complete')];
        expect(getVisibleMessages(messages)).toBe(messages);
    });

    it('keeps a failed turn while it is the last thing in the chat, so Retry stays reachable', () => {
        const messages = [human('h1'), ai('a1'), human('h2'), ai('a2', 'failed')];
        expect(getVisibleMessages(messages)).toEqual(messages);
    });

    it('hides a failed turn (question and failed reply) once a later message exists', () => {
        const messages = [human('h1'), ai('a1', 'failed'), human('h2'), ai('a2')];
        expect(getVisibleMessages(messages).map((m) => m.id)).toEqual(['h2', 'a2']);
    });

    it('hides a failed turn as soon as the retried question has been appended', () => {
        const messages = [human('h1'), ai('a1', 'failed'), human('h2')];
        expect(getVisibleMessages(messages).map((m) => m.id)).toEqual(['h2']);
    });

    it('hides several earlier failed turns but keeps the last one', () => {
        const messages = [
            human('h1'),
            ai('a1', 'failed'),
            human('h2'),
            ai('a2', 'failed'),
            human('h3'),
            ai('a3', 'failed'),
        ];
        expect(getVisibleMessages(messages).map((m) => m.id)).toEqual(['h3', 'a3']);
    });

    it('leaves earlier successful turns untouched around a hidden failure', () => {
        const messages = [human('h1'), ai('a1'), human('h2'), ai('a2', 'failed'), human('h3'), ai('a3')];
        expect(getVisibleMessages(messages).map((m) => m.id)).toEqual(['h1', 'a1', 'h3', 'a3']);
    });

    it('only hides the failed AI reply when it has no human message right before it', () => {
        const messages = [ai('a0', 'failed'), human('h1'), ai('a1')];
        expect(getVisibleMessages(messages).map((m) => m.id)).toEqual(['h1', 'a1']);
    });

    it('does not hide a generating message', () => {
        const messages = [human('h1'), ai('a1', 'generating'), human('h2')];
        expect(getVisibleMessages(messages)).toEqual(messages);
    });

    it('handles an empty list', () => {
        expect(getVisibleMessages([])).toEqual([]);
    });
});
