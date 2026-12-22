import { describe, expect, it } from 'vitest';
import { canAct, hasVisualView, initialCardView } from './cardView';
import { ALL_FACTS, LISTING_FACTS, RANKING_FACTS } from '../formats/fixtures';

describe('initialCardView', () => {
    it('opens on the visual unless the backend asked for the table', () => {
        expect(initialCardView(RANKING_FACTS, {})).toBe('visual');
        expect(initialCardView(RANKING_FACTS, { default_view: 'chart' })).toBe('visual');
        expect(initialCardView(RANKING_FACTS, { default_view: 'table' })).toBe('table');
    });

    it('ignores a default_view it does not know, and chart data that is not an object', () => {
        expect(initialCardView(RANKING_FACTS, { default_view: 'pie' })).toBe('visual');
        expect(initialCardView(RANKING_FACTS, null)).toBe('visual');
        expect(initialCardView(RANKING_FACTS, undefined)).toBe('visual');
    });

    it('a list is always its table', () => {
        expect(initialCardView(LISTING_FACTS, {})).toBe('table');
        expect(initialCardView(LISTING_FACTS, { default_view: 'chart' })).toBe('table');
    });

    it('a caller can pin the side (a dashboard opens on the visual), but a list still has only its table', () => {
        expect(initialCardView(RANKING_FACTS, { default_view: 'table' }, 'visual')).toBe('visual');
        expect(initialCardView(RANKING_FACTS, {}, 'table')).toBe('table');
        expect(initialCardView(LISTING_FACTS, {}, 'visual')).toBe('table');
    });
});

describe('hasVisualView', () => {
    it('is true for every format except a list', () => {
        expect(ALL_FACTS.filter((f) => !hasVisualView(f)).map((f) => f.format)).toEqual(['listing']);
    });
});

describe('canAct', () => {
    it('needs a stored message and a page that allows saving', () => {
        expect(canAct('3f2a-uuid', true)).toBe(true);
        expect(canAct('3f2a-uuid', false)).toBe(false);
    });

    it('is off for placeholders and optimistic messages that have no stored answer yet', () => {
        expect(canAct('ai-streaming-12', true)).toBe(false);
        expect(canAct('temp-12', true)).toBe(false);
        expect(canAct('user-12', true)).toBe(false);
        expect(canAct(undefined, true)).toBe(false);
        expect(canAct('', true)).toBe(false);
    });
});

describe('initialCardView with a preferred view', () => {
    it('opens on the preferred side when the answer has no explicit ask', () => {
        expect(initialCardView(RANKING_FACTS, {}, undefined, 'table')).toBe('table');
        expect(initialCardView(RANKING_FACTS, { default_view: 'chart' }, undefined, 'table')).toBe('table');   // the format's own default
        expect(initialCardView(RANKING_FACTS, { default_view: 'table' }, undefined, 'visual')).toBe('visual');
    });

    it('without a preference the backend default decides, as before', () => {
        expect(initialCardView(RANKING_FACTS, { default_view: 'table' }, undefined, undefined)).toBe('table');
        expect(initialCardView(RANKING_FACTS, { default_view: 'chart' }, undefined, undefined)).toBe('visual');
    });

    it('a question that asked for a view keeps it, whatever the preference', () => {
        expect(initialCardView(RANKING_FACTS, { default_view: 'chart', default_view_explicit: true }, undefined, 'table')).toBe('visual');
        expect(initialCardView(RANKING_FACTS, { default_view: 'table', default_view_explicit: true }, undefined, 'visual')).toBe('table');
    });

    it('only an explicit flag that is true counts', () => {
        expect(initialCardView(RANKING_FACTS, { default_view: 'chart', default_view_explicit: 'yes' }, undefined, 'table')).toBe('table');
        expect(initialCardView(RANKING_FACTS, { default_view: 'chart', default_view_explicit: false }, undefined, 'table')).toBe('table');
    });

    it('a pinned side beats everything, and a list is still only its table', () => {
        expect(initialCardView(RANKING_FACTS, { default_view: 'table', default_view_explicit: true }, 'visual', 'table')).toBe('visual');
        expect(initialCardView(LISTING_FACTS, {}, undefined, 'visual')).toBe('table');
        expect(initialCardView(undefined, {}, undefined, 'visual')).toBe('table');
    });
});
