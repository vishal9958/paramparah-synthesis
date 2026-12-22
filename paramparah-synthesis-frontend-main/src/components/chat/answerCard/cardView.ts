import { isExplicitView, readDefaultView } from '../../../utils/responseFormat';
import { isRealMessageId } from '../../../utils/messageId';
import type { Facts } from '../formats/facts';

export type CardView = 'visual' | 'table';

/**
 * Which side the card opens on, in this order:
 *   - no visual to show (a list, or an answer that is only its table): the table;
 *   - a caller that pins the side (`requested`, e.g. a dashboard always opens on the visual): that side;
 *   - the question itself asked for a view ("as a table"): that view;
 *   - the user's preferred view (`preferred`, set in Settings or from the card), when they have one;
 *   - the backend's default for the answer's format: the table when it said so, else the visual.
 */
export function initialCardView(
    facts: Facts | undefined, chartData: unknown, requested?: CardView, preferred?: CardView,
): CardView {
    if (!hasVisualView(facts)) return 'table';
    if (requested) return requested;
    const backend = readDefaultView(chartData) === 'table' ? 'table' : 'visual';
    if (isExplicitView(chartData)) return backend;
    return preferred ?? backend;
}

// A list, or an answer with no visual, is its table: nothing to toggle to.
export function hasVisualView(facts: Facts | undefined): boolean {
    return facts !== undefined && facts.format !== 'listing';
}

/** Pin / Save / Export act on a stored answer, and only where the page allows saving (not shared or log views). */
export function canAct(messageId: string | undefined, shouldSave: boolean): boolean {
    return shouldSave && isRealMessageId(messageId);
}
