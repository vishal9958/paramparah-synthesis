

// Default categorical palette — a neutral black/gray ramp matching the app's
// design system (see src/index.css --black-10..90), mirroring how the
// reference design's own charts use a monochrome scale rather than a brand
// accent color. Alternate named palettes below stay colorful as optional
// picks for users who want more contrast between series.
export const COLOR_PALETTES = {
    default: {
        name: 'Neutral',
        primary: '#333347',
        colors: [
            '#333347', // black-70 — primary anchor
            '#9B9DAA', // black-30 — lighter contrast
            '#14141C', // black-90 — deep accent
            '#D5D6DC', // black-10 — soft highlight
            '#616278', // black-50 — secondary anchor
            '#262631', // black-80 — darkest contrast
            '#B8BAC3', // black-20 — pale highlight
        ]
    },
    indigo: {
        name: 'Deep Indigo',
        primary: '#4C1D95',
        colors: [
            '#4C1D95', // Deep indigo       — anchor
            '#6D28D9', // Violet            — mid-dark
            '#7C3AED', // Bright violet     — vivid mid
            '#312E81', // Midnight indigo   — darkest
            '#818CF8', // Periwinkle        — light contrast
            '#A78BFA', // Soft violet       — pale mid
            '#1E1B4B', // Near-black indigo — deepest
        ]
    },
    lavender: {
        name: 'Lavender Mist',
        primary: '#8B5CF6',
        colors: [
            '#8B5CF6', // Violet            — anchor
            '#C4B5FD', // Light lavender    — soft mid
            '#A78BFA', // Lavender          — mid tone
            '#DDD6FE', // Pale lavender     — lightest
            '#7C3AED', // Bright violet     — deeper contrast
            '#EDE9FE', // Near-white lilac  — palest highlight
            '#6D28D9', // Deep violet       — darkest
        ]
    },
    slate: {
        name: 'Plum & Slate',
        primary: '#6526D9',
        colors: [
            '#6526D9', // Brand purple      — anchor
            '#64748B', // Slate             — neutral contrast
            '#9B6BFF', // Medium purple     — light accent
            '#94A3B8', // Light slate       — soft neutral
            '#471A98', // Dark purple       — deep accent
            '#CBD5E1', // Pale slate        — lightest neutral
            '#3A1577', // Deepest purple    — darkest
        ]
    },
    amethyst: {
        name: 'Amethyst Rose',
        primary: '#7B2D8B',
        colors: [
            '#7B2D8B', // Amethyst          — anchor
            '#C026D3', // Magenta           — vivid accent
            '#A21CAF', // Deep fuchsia      — mid-dark
            '#E879F9', // Light orchid      — soft highlight
            '#581C87', // Dark plum         — deepest
            '#D946EF', // Bright fuchsia    — vivid mid
            '#3B0764', // Near-black plum   — darkest
        ]
    }
};

export type PaletteKey = keyof typeof COLOR_PALETTES;

export const getPalette = (key: PaletteKey = 'default') => COLOR_PALETTES[key];

export const getGradientId = (color: string) => `grad-${color.replace('#', '')}`;
