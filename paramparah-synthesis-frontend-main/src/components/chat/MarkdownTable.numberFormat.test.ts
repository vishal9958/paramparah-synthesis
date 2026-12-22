import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { formatIndianNumber } from '../../utils';
import { DEFAULT_NUMBER_FORMAT, setNumberFormat } from '../../utils/numberFormat';
import { renderInlineMarkdown } from './MarkdownTable';

// The numbers an answer's text puts in backticks (Key Insights and the like) are shown in the user's number format.
const insight = (text: string) => renderToStaticMarkup(createElement('div', null, renderInlineMarkdown(text)));

afterEach(() => setNumberFormat(DEFAULT_NUMBER_FORMAT));

describe('formatIndianNumber', () => {
    it('follows the chosen format when the caller does not say', () => {
        setNumberFormat('indian');
        expect(formatIndianNumber(1110000)).toBe('11.10L');
        expect(formatIndianNumber(30268175156)).toBe('3026.82Cr');
        setNumberFormat('international');
        expect(formatIndianNumber(1110000)).toBe('1.11M');
        expect(formatIndianNumber(30268175156)).toBe('30.27B');
    });

    it('still honours a caller that asks for one format', () => {
        setNumberFormat('indian');
        expect(formatIndianNumber(1110000, { useIndianFormat: false })).toBe('1.11M');
        setNumberFormat('international');
        expect(formatIndianNumber(1110000, { useIndianFormat: true })).toBe('11.10L');
    });
});

describe('numbers in an answer\'s text', () => {
    const text = 'September recorded sales of `₹1110000`, and October so far `₹1268000`.';

    it('are written in lakh / crore for the Indian format', () => {
        setNumberFormat('indian');
        const html = insight(text);
        expect(html).toContain('₹ 11.10L');
        expect(html).toContain('₹ 12.68L');
    });

    it('are written in K / M / B for the international format', () => {
        setNumberFormat('international');
        const html = insight(text);
        expect(html).toContain('₹ 1.11M');
        expect(html).toContain('₹ 1.27M');
        expect(html).not.toContain('L</code>');
    });

    it('group the hover value to match', () => {
        setNumberFormat('indian');
        expect(insight('`₹1110000`')).toContain('11,10,000');
        setNumberFormat('international');
        expect(insight('`₹1110000`')).toContain('1,110,000');
    });

    it('leave a four-digit number as written: a year is not 2.03K', () => {
        setNumberFormat('indian');
        const html = insight('September `2026` recorded sales of `₹1110000`, from `1500` orders in `2026`.');
        expect(html).toContain('>2026<');
        expect(html).toContain('>1500<');
        expect(html).not.toContain('2.03K');
        expect(html).not.toContain('1.50K');
        expect(html).toContain('₹ 11.10L');
        expect(insight('`2026 (Count)`')).toContain('>2026<');
    });

    it('still abbreviate from five digits, and four-digit amounts that carry a currency or a percent', () => {
        setNumberFormat('indian');
        expect(insight('`12345`')).toContain('12.35K');
        expect(insight('`₹4500`')).toContain('₹ 4.50K');
        expect(insight('`4500 (INR)`')).toContain('₹ 4.50K');
        expect(insight('a rate of `1234 (%)`')).toContain('1234.00%');
    });

    it('leave identifiers and percentages as they are', () => {
        setNumberFormat('international');
        expect(insight('PIN `560001` and a rate of `4.2 (%)`')).toContain('560001');
        expect(insight('a rate of `4.2 (%)`')).toContain('4.20%');
    });
});
