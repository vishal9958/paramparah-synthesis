// src/services/periodService.ts
//
// The time-period endpoints (paramparah-backend app/api/endpoints/period.py and the PUT .../period routes) as plain
// async functions. A refusal becomes a PeriodApiError carrying the backend's code and its sentence ("That range is longer
// than 10 years"), so the picker can show the reason instead of a generic failure.
import apiClient from '../api/axios';
import { PeriodApiError, type PeriodEditRequest, type PeriodErrorCode, type PeriodOptions } from '../types/period';

const CODES: readonly string[] = ['period_not_editable', 'invalid_period', 'cannot_roll', 'query_failed'];

/** What went wrong, from an axios error: the backend's `detail` is {code, message} or a plain sentence. */
export function toPeriodError(error: unknown, fallback = "Couldn't change the period. Please try again."): PeriodApiError {
    const response = (error as { response?: { status?: number; data?: { detail?: unknown } } } | undefined)?.response;
    if (!response) return new PeriodApiError(fallback, 'network');
    const detail = response.data?.detail;
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        const { code, message } = detail as { code?: string; message?: string };
        const known = code && CODES.includes(code) ? (code as PeriodErrorCode) : 'unknown';
        return new PeriodApiError(message || fallback, known, response.status);
    }
    return new PeriodApiError(typeof detail === 'string' && detail ? detail : fallback, 'unknown', response.status);
}

async function run<T>(request: () => Promise<T>): Promise<T> {
    try {
        return await request();
    } catch (error) {
        throw toPeriodError(error);
    }
}

export const fetchPeriodOptions = (): Promise<PeriodOptions> =>
    run(async () => (await apiClient.get<PeriodOptions>('/periods/options')).data);

export interface ChatPeriodResult {
    message_id: string;
    chart_data: Record<string, unknown>;
    refreshed_at: string | null;
}

/** Changes the period of a chat answer in place (no LLM call). The query runs first; nothing is stored if it fails. */
export const editMessagePeriod = (messageId: string, body: PeriodEditRequest): Promise<ChatPeriodResult> =>
    run(async () => (await apiClient.put<ChatPeriodResult>(`/chat/${messageId}/period`, body)).data);
