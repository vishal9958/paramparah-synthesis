import { afterEach, describe, expect, it } from 'vitest';
import { abbreviateNumber, autoFormatValue } from '../components/charts/chart.utils';
import { DEFAULT_NUMBER_FORMAT, getNumberFormat, isIndianFormat, numberLocale, setNumberFormat } from './numberFormat';

afterEach(() => setNumberFormat(DEFAULT_NUMBER_FORMAT));

describe('the number format setting', () => {
    it('is Indian until the user chooses otherwise', () => {
        expect(getNumberFormat()).toBe('indian');
        expect(isIndianFormat()).toBe(true);
        expect(numberLocale()).toBe('en-IN');
    });

    it('switches the locale and the flag together', () => {
        setNumberFormat('international');
        expect(getNumberFormat()).toBe('international');
        expect(isIndianFormat()).toBe(false);
        expect(numberLocale()).toBe('en-US');
    });
});

describe('autoFormatValue follows the format', () => {
    it('abbreviates in lakh and crore for the Indian format', () => {
        expect(autoFormatValue(30268175156, 'Revenue', 'currency')).toBe('₹3026.82 Cr');
        expect(autoFormatValue(250000, 'Leads', 'number')).toBe('2.50 L');
        expect(autoFormatValue(4200, 'Leads', 'number')).toBe('4.2 K');
    });

    it('abbreviates in K, M and B for the international format', () => {
        setNumberFormat('international');
        expect(autoFormatValue(30268175156, 'Revenue', 'currency')).toBe('₹30.27 B');
        expect(autoFormatValue(250000, 'Leads', 'number')).toBe('250.0 K');
        expect(autoFormatValue(4200000, 'Leads', 'number')).toBe('4.20 M');
        expect(autoFormatValue(4200, 'Leads', 'number')).toBe('4.2 K');
    });

    it('groups the full numbers the way the format does', () => {
        expect(autoFormatValue(1234567.891, 'Revenue', 'number', false)).toBe('12,34,567.89');
        setNumberFormat('international');
        expect(autoFormatValue(1234567.891, 'Revenue', 'number', false)).toBe('1,234,567.89');
        expect(autoFormatValue(1234567.5, 'Revenue', 'currency', false)).toBe('₹1,234,567.50');
    });

    it('leaves percentages, small numbers and calendar-like keys alone in both formats', () => {
        for (const format of ['indian', 'international'] as const) {
            setNumberFormat(format);
            expect(autoFormatValue(26.9, 'Conversion', 'percentage')).toBe('26.9%');
            expect(autoFormatValue(950, 'Leads', 'number')).toBe('950');
            expect(autoFormatValue(2026, 'year', 'number')).toBe('2026');
        }
    });

    it('an explicit choice for one call wins over the setting (the Settings preview)', () => {
        expect(abbreviateNumber(30268175156, '₹', '', false)).toBe('₹30.27 B');
        setNumberFormat('international');
        expect(abbreviateNumber(30268175156, '₹', '', true)).toBe('₹3026.82 Cr');
    });
});
