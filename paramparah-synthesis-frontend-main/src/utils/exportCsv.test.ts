import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
const downloadBlob = vi.fn();
vi.mock('../api/axios', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('./downloadBlob', () => ({ downloadBlob: (...args: unknown[]) => downloadBlob(...args) }));

import { csvColumns, exportAnswerCsv, isRealMessageId, rowsToCsv } from './exportCsv';

const COLUMNS = [{ key: 'name', header: 'Campaign' }, { key: 'leads', header: 'Leads' }];
const ROWS = [{ name: 'Diwali, Mega', leads: 10 }, { name: 'Holi "Burst"', leads: 7 }, { name: 'Plain', leads: null }];

beforeEach(() => {
    get.mockReset();
    downloadBlob.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('isRealMessageId', () => {
    it('is false for placeholders and optimistic ids', () => {
        expect(isRealMessageId('ai-streaming-1')).toBe(false);
        expect(isRealMessageId('temp-1')).toBe(false);
        expect(isRealMessageId('user-1')).toBe(false);
        expect(isRealMessageId(undefined)).toBe(false);
        expect(isRealMessageId('9b1d-uuid')).toBe(true);
    });
});

describe('rowsToCsv', () => {
    it('writes the header, then a line per row in the column order', () => {
        const csv = rowsToCsv(COLUMNS, [{ leads: 1, name: 'A' }]);
        expect(csv).toBe('Campaign,Leads\nA,1');
    });

    it('quotes commas and quotes, and writes a missing value as empty', () => {
        const lines = rowsToCsv(COLUMNS, ROWS).split('\n');
        expect(lines[1]).toBe('"Diwali, Mega",10');
        expect(lines[2]).toBe('"Holi ""Burst""",7');
        expect(lines[3]).toBe('Plain,');
    });
});

describe('csvColumns', () => {
    it('follows the backend schema order', () => {
        const schema = [{ header: 'Leads', accessor: 'leads' }, { header: 'Campaign', accessor: 'name' }];
        expect(csvColumns(schema, ROWS)).toEqual([{ key: 'leads', header: 'Leads' }, { key: 'name', header: 'Campaign' }]);
    });

    it('falls back to the first row\'s keys, and to nothing for no rows', () => {
        expect(csvColumns([], ROWS).map((c) => c.key)).toEqual(['name', 'leads']);
        expect(csvColumns([], [])).toEqual([]);
    });
});

describe('exportAnswerCsv', () => {
    it('downloads the backend export of a stored answer', async () => {
        get.mockResolvedValue({ data: 'a,b\n1,2' });
        const from = await exportAnswerCsv({ messageId: 'real-id', title: 'Top campaigns', columns: COLUMNS, rows: ROWS });
        expect(from).toBe('server');
        expect(get).toHaveBeenCalledWith('/chat/real-id/export', { responseType: 'blob' });
        expect(downloadBlob).toHaveBeenCalledTimes(1);
        expect(downloadBlob.mock.calls[0][0]).toBeInstanceOf(Blob);
        expect(downloadBlob.mock.calls[0][2]).toBe('Top campaigns.csv');
    });

    it('falls back to the rows on screen when the backend export fails', async () => {
        get.mockRejectedValue(new Error('500'));
        const from = await exportAnswerCsv({ messageId: 'real-id', title: 'Top campaigns', columns: COLUMNS, rows: ROWS });
        expect(from).toBe('client');
        expect(downloadBlob).toHaveBeenCalledTimes(1);
        expect(downloadBlob.mock.calls[0][0]).toBe(rowsToCsv(COLUMNS, ROWS));
        expect(downloadBlob.mock.calls[0][2]).toBe('Top campaigns.csv');
    });

    it('does not call the backend for a message that is not stored', async () => {
        const from = await exportAnswerCsv({ messageId: 'ai-streaming-1', columns: COLUMNS, rows: ROWS });
        expect(from).toBe('client');
        expect(get).not.toHaveBeenCalled();
        expect(downloadBlob.mock.calls[0][2]).toBe('export.csv');
    });
});
