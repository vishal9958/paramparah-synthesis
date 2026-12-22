import type { HighlightTone } from './facts';

// PORT: every colour decision of the facts visuals is in this file. To fit another brand, edit it and
// nothing else: the accent classes (Tailwind classes your theme defines, or any classes you like) and
// the colours used inside the SVG charts. Everything else the visuals use are the neutral surface
// classes listed in README.md (bg-card, text-primary, border-default, ...).
//
// In this application the accent is the brand slate of src/index.css: the --viz-* variables (and the
// neutral --black-* scale) switch with the light / dark theme, so nothing here is a hard-coded brand hex.

// Shared by the highlight chips and the delta pills. Colour is never the only signal: both
// always carry an arrow/icon and the number as text.
export const TONE_CLASSES: Record<HighlightTone, string> = {
    up: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800',
    down: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-800',
    info: 'bg-hover text-primary border-default',
    neutral: 'bg-secondary text-secondary border-default',
};

// The brand accent in the HTML parts (bars, badges, links).
export const ACCENT = {
    bar: 'bg-[var(--viz-accent)]',                           // the emphasised bar (newest period, the leader)
    barSoft: 'bg-black-20',                                  // the de-emphasised bar of a comparison
    barMuted: 'bg-black-30',                                 // the other bars of a leaderboard
    rankFirst: 'bg-[var(--viz-accent)] text-[var(--bg-card)]', // the first-place badge: the card colour reads on the accent in both themes
    linkHover: 'hover:text-fg-muted',
} as const;

// The brand accent and the series palette inside the SVG charts. The accent is a theme variable; the
// other hues are mid-tones that stay visible on both the light and the dark card background.
export const ACCENT_HEX = 'var(--viz-accent)';
export const SERIES_COLORS = ['var(--viz-accent)', '#0F766E', '#B91C1C', '#6D28D9', '#D97706', '#64748B', '#E11D48'] as const;
export const OTHER_COLOR = '#9CA3AF';

// Periods read as a progression: light for the oldest, deep for the newest (grouped bars).
export const TIME_RAMP = ['var(--viz-ramp-1)', 'var(--viz-ramp-2)', 'var(--viz-ramp-3)', 'var(--viz-ramp-4)'] as const;

// Lines for the earlier periods of a trend over periods, oldest lightest; the newest period uses ACCENT_HEX.
export const EARLIER_PERIOD_COLORS: ReadonlyArray<readonly string[]> = [['#94A3B8'], ['#CBD5E1', '#64748B'], ['#CBD5E1', '#94A3B8', '#64748B']];

// A trend's low marker, and the ring around its markers.
export const LOW_MARKER = '#64748B';
export const MARKER_RING = '#ffffff';
