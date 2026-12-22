import type { ResponseFormat } from '../../../types';
import { isSnapshot, type Snapshot } from '../../../utils/snapshot';
import { normalizeResponseFormat } from '../../../utils/responseFormat';
import { readFacts, type Facts } from '../formats/facts';

/**
 * Which generation of answer a stored `chart_data` is, and so how it is drawn. Stored answers are never
 * converted; each kind keeps rendering the way it always has.
 *
 *   snapshot  `chart_data.version === 2`: the table and the facts in one snapshot. One card; with no facts
 *             (the answer has no visual) it is the table alone.
 *   facts     an earlier formatted answer (`chart_data.facts` v1 beside the chart series): the same card.
 *   legacy    anything older, or without valid facts: the generic chart widget, exactly as before.
 */
export type AnswerKind =
    | { kind: 'snapshot'; snapshot: Snapshot; facts: Facts | undefined }
    | { kind: 'facts'; facts: Facts }
    | { kind: 'legacy' };

function classify(chartData: unknown, factsAllowed: boolean): AnswerKind {
    if (isSnapshot(chartData)) return { kind: 'snapshot', snapshot: chartData, facts: readFacts(chartData) };
    const facts = factsAllowed ? readFacts(chartData) : undefined;
    return facts ? { kind: 'facts', facts } : { kind: 'legacy' };
}

/** A chat message: an answer stored with the fixed (pre-format) layout never carried facts the card should draw. */
export function resolveAnswer(chartData: unknown, responseFormat?: ResponseFormat | null): AnswerKind {
    return classify(chartData, normalizeResponseFormat(responseFormat) !== 'legacy');
}

/** A pinned or saved visual, which has no response format of its own: valid facts are what say it is a card. */
export function resolveStoredAnswer(chartData: unknown): AnswerKind {
    return classify(chartData, true);
}

/** Facts to draw in a card, or undefined for a table-only snapshot / the generic widget. */
export function factsOf(answer: AnswerKind): Facts | undefined {
    return answer.kind === 'legacy' ? undefined : answer.facts;
}

/** Whether the card (rather than the generic widget) draws this answer. */
export function usesCard(answer: AnswerKind): boolean {
    return answer.kind !== 'legacy';
}
