import { describe, expect, it } from 'vitest';
import { labelledIndexes, tickLabel } from './trendLabels';

const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);

describe('labelledIndexes', () => {
    it('labels every point when they fit: up to 6 anywhere', () => {
        expect(sorted(labelledIndexes(6, 2, 0, true))).toEqual([0, 1, 2, 3, 4, 5]);
        expect(sorted(labelledIndexes(3, 1, 0, false))).toEqual([0, 1, 2]);
    });

    it('labels up to 12 on a wide screen', () => {
        expect(labelledIndexes(12, 5, 0, false).size).toBe(12);
    });

    it('on a phone with more than 6 points: first, last, peak and low only', () => {
        expect(sorted(labelledIndexes(7, 4, 0, true))).toEqual([0, 4, 6]);
        expect(sorted(labelledIndexes(12, 8, 3, true))).toEqual([0, 3, 8, 11]);
    });

    it('beyond 12 points even a wide screen keeps to those four', () => {
        expect(sorted(labelledIndexes(20, 7, 15, false))).toEqual([0, 7, 15, 19]);
    });

    it('ignores a missing peak or low (-1) and out-of-range indexes', () => {
        expect(sorted(labelledIndexes(9, -1, -1, true))).toEqual([0, 8]);
        expect(sorted(labelledIndexes(9, 99, 4, true))).toEqual([0, 4, 8]);
    });
});

describe('tickLabel', () => {
    it('shortens month names on a long axis only', () => {
        expect(tickLabel('September', true)).toBe('Sep');
        expect(tickLabel('September', false)).toBe('September');
    });
    it('leaves dates and multi-word labels whole', () => {
        expect(tickLabel('2026-10-01', true)).toBe('2026-10-01');
        expect(tickLabel('2026 Dec', true)).toBe('2026 Dec');
    });
});
