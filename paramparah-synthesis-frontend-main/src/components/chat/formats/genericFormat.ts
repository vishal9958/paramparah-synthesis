// A ready-made, dependency-free number formatter for the facts visuals, for an application that has
// none of its own. `formatAdapter.ts` is the one file the visuals import: point it at this module (or
// at your own formatter) when porting. Change CURRENCY_SYMBOL / LOCALE for your market.

export type FactKind = 'number' | 'currency' | 'percentage' | 'ratio';

export const LOCALE = 'en-US';
export const CURRENCY_SYMBOL = '$';

const compact = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const full = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });

/**
 * A value as the visuals show it. `abbreviate` is the short form (1.2M, 24.0%); without it the exact
 * form (1,234,567.89, 24.00%). Percentages are already in percent (24.0 means 24.0%), never fractions.
 */
export function formatNumber(value: number, _key: string, kind: FactKind, abbreviate = true): string {
    if (!Number.isFinite(value)) return '–';
    if (kind === 'percentage') return `${value.toFixed(abbreviate ? 1 : 2)}%`;
    if (kind === 'ratio') return value.toFixed(2);
    const sign = value < 0 ? '-' : '';
    const abs = Math.abs(value);
    const body = abbreviate ? compact.format(abs) : full.format(abs);
    return kind === 'currency' ? `${sign}${CURRENCY_SYMBOL}${body}` : `${sign}${body}`;
}

/** 'TotalSales' / 'total_sales' -> 'Total Sales'; an all-caps key stays as it is. */
export function formatKeyLabel(key: string): string {
    return key
        .replace(/_/g, ' ')
        .replace(/(?<=[a-z0-9])(?=[A-Z])/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b([a-z])/g, (c) => c.toUpperCase());
}
