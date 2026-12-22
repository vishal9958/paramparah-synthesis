import { describe, expect, it } from 'vitest';
import { mentionHintText } from './mentionHint';

describe('mentionHintText', () => {
    it('lists the names the way a sentence would', () => {
        expect(mentionHintText(['Cinemas'], 'en-US')).toBe('to mention Cinemas');
        expect(mentionHintText(['Cinemas', 'Movies'], 'en-US')).toBe('to mention Cinemas and Movies');
        expect(mentionHintText(['Cinemas', 'Movies', 'Cities'], 'en-US')).toBe('to mention Cinemas, Movies, and Cities');
    });

    it('is null when there is nothing to mention', () => {
        expect(mentionHintText([])).toBeNull();
        expect(mentionHintText(['', '   '])).toBeNull();
    });

    it('ignores blanks and repeats', () => {
        expect(mentionHintText([' Cinemas ', '', 'Cinemas', 'Movies'], 'en-US')).toBe('to mention Cinemas and Movies');
    });
});
