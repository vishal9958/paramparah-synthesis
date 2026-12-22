import { describe, expect, it } from 'vitest';
import { factsOf, resolveAnswer, resolveStoredAnswer, usesCard } from './answerKind';
import { inChartData, RANKING_FACTS } from '../formats/fixtures';
import { snapshot, tableOnlySnapshot } from './snapshotFixtures';

// One decision tells the three generations of stored answers apart; each keeps rendering the way it always did.
describe('the answer generations', () => {
    it('a version 2 snapshot is drawn by the card, with its facts', () => {
        const a = resolveAnswer(snapshot(), 'ranking');
        expect(a.kind).toBe('snapshot');
        expect(usesCard(a)).toBe(true);
        expect(factsOf(a)?.format).toBe('ranking');
    });

    it('a snapshot does not depend on the response format (the visual comes from the answer itself)', () => {
        expect(resolveAnswer(snapshot(), null).kind).toBe('snapshot');
        expect(resolveAnswer(snapshot(), 'legacy').kind).toBe('snapshot');
        expect(factsOf(resolveAnswer(snapshot(), 'legacy'))?.format).toBe('ranking');
    });

    it('a snapshot with no visual is still the card: its table alone', () => {
        const a = resolveAnswer(tableOnlySnapshot(), 'listing');
        expect(a.kind).toBe('snapshot');
        expect(usesCard(a)).toBe(true);
        expect(factsOf(a)).toBeUndefined();
    });

    it('a snapshot whose facts are not valid is its table too, never a broken visual', () => {
        const a = resolveAnswer(snapshot({ facts: { version: 2, format: 'ranking', items: [] } }), 'ranking');
        expect(a.kind).toBe('snapshot');
        expect(factsOf(a)).toBeUndefined();
    });

    it('an earlier formatted answer (facts v1 beside the chart series) keeps its card', () => {
        const a = resolveAnswer(inChartData(RANKING_FACTS), 'ranking');
        expect(a.kind).toBe('facts');
        expect(factsOf(a)?.format).toBe('ranking');
    });

    it('an answer stored with the fixed layout keeps the generic widget even if facts are present', () => {
        expect(resolveAnswer(inChartData(RANKING_FACTS), 'legacy').kind).toBe('legacy');
        expect(resolveAnswer(inChartData(RANKING_FACTS), undefined).kind).toBe('legacy');
    });

    it('anything older, empty or from a version this UI does not know is the generic widget', () => {
        for (const old of [{ chart_type: 'bar', table_data: [] }, undefined, null, 'x', { version: 3, table: { rows: [] }, facts: null }]) {
            const a = resolveAnswer(old, 'ranking');
            expect(a.kind).toBe('legacy');
            expect(usesCard(a)).toBe(false);
            expect(factsOf(a)).toBeUndefined();
        }
    });

    it('a pinned or saved visual has no response format: valid facts are what make it a card', () => {
        expect(resolveStoredAnswer(inChartData(RANKING_FACTS)).kind).toBe('facts');
        expect(resolveStoredAnswer(snapshot()).kind).toBe('snapshot');
        expect(resolveStoredAnswer({ chart_type: 'bar', table_data: [] }).kind).toBe('legacy');
    });
});
