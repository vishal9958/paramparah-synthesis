import { refreshedAt } from '../../../utils/snapshot';

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/**
 * "Data refreshed 14:32" (with the date when it was not today) for an answer whose numbers were re-run after
 * it was written; undefined for one still showing its original data. The backend stamps `refreshed_at` on
 * every refresh, whichever shape the answer is stored in. The written text is never refreshed, which the
 * control's tooltip says.
 */
export function refreshedLabel(chartData: unknown, now: Date = new Date()): string | undefined {
    const stamp = refreshedAt(chartData);
    if (!stamp) return undefined;
    const at = new Date(stamp);
    if (Number.isNaN(at.getTime())) return undefined;
    const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return sameDay(at, now) ? `Data refreshed ${time}` : `Data refreshed ${at.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}
