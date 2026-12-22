import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FormatVisual from './FormatVisual';
import { periodColors } from './overlayHelpers';
import { ACCENT, ACCENT_HEX, EARLIER_PERIOD_COLORS, SERIES_COLORS, TIME_RAMP, TONE_CLASSES } from './theme';
import type { Facts } from './facts';
import { BREAKDOWN_FACTS, COMPARISON_FACTS, COMPARISON_GROUPED_FACTS, RANKING_FACTS, TREND_OVERLAY_FACTS } from './fixtures';

const render = (facts: Facts) => renderToStaticMarkup(createElement(FormatVisual, { facts }));

// theme.ts is the only place a colour is decided: what it holds is what the visuals draw.
describe('the visuals draw with the values in theme.ts', () => {
    it('leaderboard: the first-place badge and the bars', () => {
        const html = render(RANKING_FACTS);
        expect(html).toContain(ACCENT.rankFirst);
        expect(html).toContain(ACCENT.bar);
        expect(html).toContain(ACCENT.barMuted);
    });

    it('delta cards: the emphasised and the soft bar', () => {
        const html = render(COMPARISON_FACTS);
        expect(html).toContain(ACCENT.bar);
        expect(html).toContain(ACCENT.barSoft);
    });

    it('chips: the info tone', () => {
        expect(render(RANKING_FACTS)).toContain(TONE_CLASSES.info);
    });

    it('grouped bars use the time ramp, share bars the series palette', () => {
        const grouped = render(COMPARISON_GROUPED_FACTS);
        expect(grouped).toContain(`background:${TIME_RAMP[2]}`);
        expect(grouped).toContain(`background:${TIME_RAMP[3]}`);
        expect(render(BREAKDOWN_FACTS)).toContain(SERIES_COLORS[0]);
    });

    it('a trend over periods: earlier periods step back, the newest is the accent', () => {
        const html = render(TREND_OVERLAY_FACTS);
        const colors = periodColors(2);
        expect(colors).toEqual([...EARLIER_PERIOD_COLORS[0], ACCENT_HEX]);
        expect(html).toContain(`background:${ACCENT_HEX}`);
        expect(html).toContain(`background:${EARLIER_PERIOD_COLORS[0][0]}`);
    });
});
