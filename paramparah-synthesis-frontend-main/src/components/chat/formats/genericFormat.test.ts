import { describe, expect, it } from 'vitest';
import { formatKeyLabel, formatNumber } from './genericFormat';

describe('formatNumber', () => {
    it('abbreviates plain numbers, and gives the exact figure on request', () => {
        expect(formatNumber(1234567, 'Units', 'number')).toBe('1.23M');
        expect(formatNumber(2500, 'Units', 'number')).toBe('2.5K');
        expect(formatNumber(999, 'Units', 'number')).toBe('999');
        expect(formatNumber(1234567.891, 'Units', 'number', false)).toBe('1,234,567.89');
    });

    it('puts the currency symbol before the figure, and the minus before the symbol', () => {
        expect(formatNumber(1500000, 'Revenue', 'currency')).toBe('$1.5M');
        expect(formatNumber(-2500, 'Profit', 'currency')).toBe('-$2.5K');
        expect(formatNumber(1500000, 'Revenue', 'currency', false)).toBe('$1,500,000');
    });

    it('percentages are already in percent', () => {
        expect(formatNumber(24.01, 'Rate', 'percentage')).toBe('24.0%');
        expect(formatNumber(24.01, 'Rate', 'percentage', false)).toBe('24.01%');
    });

    it('ratios keep two decimals; a value that is not a number is a dash', () => {
        expect(formatNumber(1.234, 'Ratio', 'ratio')).toBe('1.23');
        expect(formatNumber(Number.NaN, 'x', 'number')).toBe('–');
        expect(formatNumber(Number.POSITIVE_INFINITY, 'x', 'currency')).toBe('–');
    });
});

describe('formatKeyLabel', () => {
    it('splits camelCase and underscores into words', () => {
        expect(formatKeyLabel('TotalSales')).toBe('Total Sales');
        expect(formatKeyLabel('total_sales')).toBe('Total Sales');
        expect(formatKeyLabel('monthlyActiveUsers')).toBe('Monthly Active Users');
    });

    it('leaves an all-caps key and a key with a period as written', () => {
        expect(formatKeyLabel('MRR')).toBe('MRR');
        expect(formatKeyLabel('Sales FY26')).toBe('Sales FY26');
    });
});
