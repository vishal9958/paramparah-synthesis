// How large numbers are abbreviated and grouped: Indian (lakh / crore: 1.50 L, 3026.82 Cr) or international
// (K / M / B: 150.0 K, 30.27 B). One module-level setting, written by the preferences store when the user's
// preference loads or changes, and read by charts/chart.utils (every chart, table and answer card formats through it).
// Kept free of imports so any formatter can use it.

export type NumberFormat = 'indian' | 'international';

export const DEFAULT_NUMBER_FORMAT: NumberFormat = 'indian';

let current: NumberFormat = DEFAULT_NUMBER_FORMAT;

export const getNumberFormat = (): NumberFormat => current;

export const setNumberFormat = (format: NumberFormat): void => {
    current = format;
};

export const isIndianFormat = (): boolean => current === 'indian';

/** The locale whose digit grouping goes with the format (12,34,567 against 1,234,567). */
export const numberLocale = (): string => (current === 'indian' ? 'en-IN' : 'en-US');
