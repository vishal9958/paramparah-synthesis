import apiClient from '../api/axios';
import { downloadBlob } from './downloadBlob';
import { isRealMessageId } from './messageId';

export { isRealMessageId };

export interface CsvColumn {
    key: string;
    header: string;
}

function cell(value: unknown): string {
    const s = String(value ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The loaded rows as CSV text, columns in the given order. */
export function rowsToCsv(columns: CsvColumn[], rows: Record<string, unknown>[]): string {
    const header = columns.map((c) => cell(c.header)).join(',');
    const lines = rows.map((row) => columns.map((c) => cell(row[c.key])).join(','));
    return [header, ...lines].join('\n');
}

/** Columns for a table: the backend's schema order when it sent one, else the first row's keys. */
export function csvColumns(schema: { header: string; accessor: string }[], rows: Record<string, unknown>[]): CsvColumn[] {
    if (schema.length > 0) return schema.map((s) => ({ key: s.accessor, header: s.header }));
    return Object.keys(rows[0] ?? {}).map((k) => ({ key: k, header: k }));
}

export interface ExportRequest {
    messageId?: string;
    title?: string;
    columns: CsvColumn[];
    rows: Record<string, unknown>[];
}

/**
 * Downloads the answer as CSV. For a stored message the backend export has every row of the result;
 * if that fails, or the message is not stored yet, the rows already on screen are exported instead.
 * Resolves with where the file came from.
 */
export async function exportAnswerCsv({ messageId, title, columns, rows }: ExportRequest): Promise<'server' | 'client'> {
    const filename = `${title || 'export'}.csv`;
    if (isRealMessageId(messageId)) {
        try {
            const response = await apiClient.get(`/chat/${messageId}/export`, { responseType: 'blob' });
            downloadBlob(new Blob([response.data]), 'text/csv;charset=utf-8;', filename);
            return 'server';
        } catch (error) {
            console.error('Export failed, exporting the loaded rows instead', error);
        }
    }
    downloadBlob(rowsToCsv(columns, rows), 'text/csv;charset=utf-8;', filename);
    return 'client';
}
