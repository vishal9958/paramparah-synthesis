import { describe, expect, it } from 'vitest';
import { BELOW_FOLD_SLACK, MESSAGE_SCROLL_MARGIN, isContentBelowFold, tailSpacerHeight } from './chatScroll';

describe('tailSpacerHeight', () => {
    it('leaves the room the short answer does not fill, after the margin above the question', () => {
        // A 600px view; the question and its short answer take 180px.
        expect(tailSpacerHeight(600, 180)).toBe(600 - MESSAGE_SCROLL_MARGIN - 180);
    });

    it('is gone once the question and its answer fill the view', () => {
        expect(tailSpacerHeight(600, 600 - MESSAGE_SCROLL_MARGIN)).toBe(0);
        expect(tailSpacerHeight(600, 2400)).toBe(0);
    });

    it('is never negative and is a whole number of pixels', () => {
        expect(tailSpacerHeight(100, 5000)).toBe(0);
        expect(Number.isInteger(tailSpacerHeight(601.4, 180.2))).toBe(true);
    });
});

describe('isContentBelowFold', () => {
    it('is true when the content runs past the fold by more than the slack', () => {
        expect(isContentBelowFold(1000 + BELOW_FOLD_SLACK + 1, 1000)).toBe(true);
        expect(isContentBelowFold(5000, 1000)).toBe(true);
    });

    it('is false when the content ends inside the view or only just under the edge', () => {
        expect(isContentBelowFold(900, 1000)).toBe(false);
        expect(isContentBelowFold(1000, 1000)).toBe(false);
        expect(isContentBelowFold(1000 + BELOW_FOLD_SLACK, 1000)).toBe(false);
    });
});
