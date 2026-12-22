import { describe, expect, it } from 'vitest';
import { isSnapshot, isTablePage, mergeSnapshotPage, refreshedAt, tableInLegacyShape } from './snapshot';
import { SNAPSHOT_TABLE, snapshot, tableOnlySnapshot } from '../components/chat/answerCard/snapshotFixtures';

const page = (rows: unknown[], over: Record<string, unknown> = {}) => ({ version: 2, table: { ...SNAPSHOT_TABLE, rows, ...over } });

describe('telling the shapes apart', () => {
    it('a whole snapshot has the table and the facts key (null when it has no visual)', () => {
        expect(isSnapshot(snapshot())).toBe(true);
        expect(isSnapshot(tableOnlySnapshot())).toBe(true);
        expect(isTablePage(snapshot())).toBe(false);
    });

    it('a table page has the table and no facts key', () => {
        expect(isTablePage(page([{ a: 1 }]))).toBe(true);
        expect(isSnapshot(page([{ a: 1 }]))).toBe(false);
    });

    it('answers stored in the earlier shapes are neither', () => {
        for (const old of [{ chart_type: 'bar', table_data: [] }, { chart_type: 'bar', table_data: [], facts: { version: 1 } }, null, undefined, 'x', [], { version: 3, table: { rows: [] } }, { version: 2 }, { version: 2, table: { rows: 'x' } }]) {
            expect(isSnapshot(old)).toBe(false);
            expect(isTablePage(old)).toBe(false);
        }
    });
});

describe('mergeSnapshotPage', () => {
    const prev = snapshot();

    it('leaves the earlier shapes to the caller', () => {
        expect(mergeSnapshotPage(prev, { chart_type: 'bar', table_data: [{ a: 1 }] }, false)).toBeUndefined();
        expect(mergeSnapshotPage({ chart_type: 'bar' }, { chart_type: 'bar', table_data: [] }, true)).toBeUndefined();
    });

    it('a whole snapshot replaces what was there', () => {
        const next = snapshot({ title: 'Newer' });
        expect(mergeSnapshotPage(prev, next, false)).toBe(next);
    });

    it('a table page replaces the table (a search, a sort) and keeps the facts and the rest', () => {
        const out = mergeSnapshotPage(prev, page([{ name: 'X', leads: 1 }]), false) as ReturnType<typeof snapshot>;
        expect(out.table.rows).toEqual([{ name: 'X', leads: 1 }]);
        expect(out.facts).toBe(prev.facts);
        expect(out.title).toBe('Top Campaigns by Leads');
        expect(out.as_of).toBe(prev.as_of);
    });

    it('a table page appends its rows when scrolling, and takes the new pagination', () => {
        const next = page([{ name: 'Z', leads: 3 }], { pagination: { current_page: 2, page_size: 50, total_rows: 3, total_pages: 2 } });
        const out = mergeSnapshotPage(prev, next, true) as ReturnType<typeof snapshot>;
        expect(out.table.rows).toHaveLength(3);
        expect(out.table.rows[2]).toEqual({ name: 'Z', leads: 3 });
        expect(out.table.pagination.current_page).toBe(2);
        expect(out.facts).toBe(prev.facts);
    });

    it('a table page keeps the period of the answer: the dates belong to the whole result, not to the page', () => {
        const withPeriod = snapshot({ time_period: { v: 1, status: 'bound', periods: [{ id: 'p1' }] } });
        const out = mergeSnapshotPage(withPeriod, page([{ name: 'X', leads: 1 }]), false) as Record<string, unknown>;
        expect(out.time_period).toBe((withPeriod as Record<string, unknown>).time_period);
        const appended = mergeSnapshotPage(withPeriod, page([{ name: 'Z', leads: 3 }]), true) as Record<string, unknown>;
        expect(appended.time_period).toBe((withPeriod as Record<string, unknown>).time_period);
    });

    it('keeps an answer with no visual without one', () => {
        const out = mergeSnapshotPage(tableOnlySnapshot(), page([{ name: 'X', leads: 1 }]), false) as ReturnType<typeof snapshot>;
        expect(out.facts).toBeNull();
    });

    it('a page with nothing on screen yet is a table-only snapshot', () => {
        const out = mergeSnapshotPage(undefined, page([{ a: 1 }]), false) as ReturnType<typeof snapshot>;
        expect(isSnapshot(out)).toBe(true);
        expect(out.facts).toBeNull();
    });

    it('does not change what it was given', () => {
        const before = JSON.stringify(prev);
        mergeSnapshotPage(prev, page([{ a: 1 }]), true);
        expect(JSON.stringify(prev)).toBe(before);
    });
});

describe('the table for the table component', () => {
    it('is handed over in the shape it already reads', () => {
        const legacy = tableInLegacyShape(snapshot() as never);
        expect(legacy.table_data).toBe(SNAPSHOT_TABLE.rows);
        expect(legacy.table_schema).toBe(SNAPSHOT_TABLE.schema);
        expect(legacy.pagination).toBe(SNAPSHOT_TABLE.pagination);
        expect(legacy.title).toBe('Top Campaigns by Leads');
    });
});

describe('refreshedAt', () => {
    it('is the refresh stamp of any stored shape, and undefined without one', () => {
        expect(refreshedAt({ refreshed_at: '2026-10-14T13:00:00+05:30' })).toBe('2026-10-14T13:00:00+05:30');
        expect(refreshedAt(snapshot({ refreshed_at: 'x' }))).toBe('x');
        expect(refreshedAt(snapshot())).toBeUndefined();
        expect(refreshedAt({ refreshed_at: 5 })).toBeUndefined();
        expect(refreshedAt(null)).toBeUndefined();
    });
});
