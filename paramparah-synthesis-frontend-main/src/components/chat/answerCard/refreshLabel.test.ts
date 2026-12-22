import { describe, expect, it } from 'vitest';
import { refreshedLabel } from './refreshLabel';

const now = new Date('2026-10-14T12:00:00');

describe('refreshedLabel', () => {
    it('says nothing for an answer still showing its original data', () => {
        expect(refreshedLabel({ chart_type: 'bar' }, now)).toBeUndefined();
        expect(refreshedLabel(null, now)).toBeUndefined();
        expect(refreshedLabel({ refreshed_at: 'not a date' }, now)).toBeUndefined();
    });

    it('says when the data was refreshed today', () => {
        const label = refreshedLabel({ refreshed_at: '2026-10-14T09:05:00' }, now);
        expect(label).toMatch(/^Data refreshed /);
        expect(label).not.toContain('Oct');
    });

    it('adds the date when it was another day', () => {
        const label = refreshedLabel({ refreshed_at: '2026-10-10T09:05:00' }, now);
        expect(label).toMatch(/^Data refreshed .*10/);
    });
});
