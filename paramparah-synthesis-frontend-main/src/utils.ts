import { isIndianFormat } from './utils/numberFormat';

export const isNumericColumn = (values: string[]): boolean => {
    // Filter out empty values
    const nonEmpty = values.filter(v => v && v.trim() !== '');
    if (nonEmpty.length === 0) return false;

    // Check if values are numeric (with or without suffixes)
    const numericValues = nonEmpty.filter(v => {
        const cleaned = v.trim().replace(/`+/g, '');

        const simplePattern = /^[₹$€₹¥₩₽CA\$US\$]?\s*[+\-~≈]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%|bn|mn)?$/i;
        const parenthesesPattern = /^[₹$€₹¥₩₽CA\$US\$]?\s*[+\-~≈]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%|bn|mn)?\s*\([^)]*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%|Crore|Lakh|Million|Billion)?\)$/i;
        const wordSuffixPattern = /^[₹$€₹¥₩₽CA\$US\$]?\s*[+\-~≈]?\s*\d+([,.]\d+)*\.?\d*\s*(crores?|lakhs?|thousands?|millions?|billions?|trillions?)$/i;
        const approxPattern = /^(approx\.?|approximately|around|about|~|≈)\s*[₹$€₹¥₩₽CA\$US\$]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%|Crore|Lakh|Million|Billion)?$/i;
        const scientificPattern = /^[+\-]?\d+\.?\d*[eE][+\-]?\d+$/;
        const rangePattern = /^[₹$€₹¥₩₽CA\$US\$]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%)?[\s-]+to[\s-]+[₹$€₹¥₩₽CA\$US\$]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%)?$/i;
        const rangePatternSimple = /^[₹$€₹¥₩₽CA\$US\$]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%)?[-–—]\s*[₹$€₹¥₩₽]?\s*\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T|%)?$/i;
        const trailingPlusPattern = /^\d+([,.]\d+)*\.?\d*\s*(Cr|L|M|K|B|T)?\+$/i;

        return simplePattern.test(cleaned) ||
            parenthesesPattern.test(cleaned) ||
            wordSuffixPattern.test(cleaned) ||
            approxPattern.test(cleaned) ||
            scientificPattern.test(cleaned) ||
            rangePattern.test(cleaned) ||
            rangePatternSimple.test(cleaned) ||
            trailingPlusPattern.test(cleaned);
    });

    return numericValues.length >= nonEmpty.length * 0.8;
};

export const isStrictlyNumeric = (value: string): boolean => {
    if (!value || typeof value !== 'string') return false;
    const cleaned = value.trim().replace(/`+/g, '');

    // This single regex replaces the 10+ patterns you had before.
    // It looks for a string that is essentially just a number.
    const numericPattern = /^[₹$€₹¥₩₽CA\$US\$]?\s*[+\-~≈]?\s*[\d,]+(\.\d+)?\s*%?$/;

    // We add a check to make sure it's not ONLY symbols.
    const hasDigits = /[0-9]/.test(cleaned);

    return numericPattern.test(cleaned) && hasDigits;
};


// --- UPDATED, MORE ROBUST PARSING FUNCTION ---
export const parseIndianNumber = (value: string): number | null => {
    if (!value || typeof value !== 'string') return null;

    const cleanedValue = value.trim()
        .replace(/\s*\([^)]*\)\s*$/, '') // remove (...) like (approx.)
        .replace(/`+/g, '');             // remove backticks

    if (!isStrictlyNumeric(cleanedValue)) {
        return null;
    }

    const cleanedForParsing = cleanedValue.replace(/[^0-9.\-]/g, '');
    if (cleanedForParsing === '') return null;

    const num = parseFloat(cleanedForParsing);
    if (isNaN(num)) return null;

    // ✅ If the numeric value equals its integer form (e.g. 20.00 → 20)
    if (num === Math.trunc(num)) {
        return Math.trunc(num);
    }

    return num;
};


// Helper function to format numbers back to Indian notation
export const formatIndianNumber = (value: number, options?: {
    useIndianFormat?: boolean;
    decimalPlaces?: number;
    showCurrency?: boolean;
    currencySymbol?: string;
}): string => {
    const {
        // Unless the caller says otherwise, the user's choice: Cr / L / K (Indian) or T / B / M / K (international).
        useIndianFormat = isIndianFormat(),
        decimalPlaces = 2,
        showCurrency = false,
        currencySymbol = '₹'
    } = options || {};

    const absValue = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    const currency = showCurrency ? currencySymbol : '';

    // Keep numbers below 1000 as-is
    if (absValue < 1000) {
        if (absValue === Math.trunc(absValue)) {
            return `${sign}${currency}${absValue.toFixed(0)}`;
        }

        return `${sign}${currency}${absValue.toFixed(decimalPlaces)}`;
    }

    if (useIndianFormat) {
        // Indian format: Cr, L, K
        if (absValue >= 10000000) {
            return `${sign}${currency}${(absValue / 10000000).toFixed(decimalPlaces)}Cr`;
        } else if (absValue >= 100000) {
            return `${sign}${currency}${(absValue / 100000).toFixed(decimalPlaces)}L`;
        } else if (absValue >= 1000) {
            return `${sign}${currency}${(absValue / 1000).toFixed(decimalPlaces)}K`;
        }
        return `${sign}${currency}${absValue.toFixed(decimalPlaces)}`;
    } else {
        // International format: T, B, M, K
        if (absValue >= 1000000000000) {
            return `${sign}${currency}${(absValue / 1000000000000).toFixed(decimalPlaces)}T`;
        } else if (absValue >= 1000000000) {
            return `${sign}${currency}${(absValue / 1000000000).toFixed(decimalPlaces)}B`;
        } else if (absValue >= 1000000) {
            return `${sign}${currency}${(absValue / 1000000).toFixed(decimalPlaces)}M`;
        } else if (absValue >= 1000) {
            return `${sign}${currency}${(absValue / 1000).toFixed(decimalPlaces)}K`;
        }
        return `${sign}${currency}${absValue.toFixed(decimalPlaces)}`;
    }
};


export const formatValueForTable = (
    value: any,
    format: string,
    isShortMode: boolean
): string => {
    if (value === null || value === undefined) return '-';

    // Ensure value is a number for numeric formats
    const numValue = Number(value);
    const isNumber = !isNaN(numValue);

    switch (format) {
        case 'currency':
            if (!isNumber) return String(value);
            if (isShortMode) {
                return formatIndianNumber(numValue, { showCurrency: true, currencySymbol: '$' }); // Adjust symbol if needed
            } else {
                return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(numValue);
            }

        case 'number':
            if (!isNumber) return String(value);
            if (isShortMode) {
                return formatIndianNumber(numValue, { showCurrency: false });
            } else {
                return new Intl.NumberFormat('en-US').format(numValue);
            }

        case 'percentage':
            if (!isNumber) return String(value);
            // If backend sends 0.5 for 50%, multiply by 100. If 50, keep as is.
            // Assuming 0-1 based on typical SQL results:
            const percentVal = numValue < 1.0 ? numValue : numValue;
            return `${percentVal.toFixed(1)}%`;

        default:
            return String(value);
    }
};

// src/utils/exportUtils.ts

export const downloadAsCSV = (data: any[], filename: string) => {
    if (!data || !data.length) return;

    // Get headers
    const headers = Object.keys(data[0]);
    const csvContent = [
        headers.join(','), // Header row
        ...data.map(row => headers.map(fieldName => {
            const val = row[fieldName];
            // Escape quotes and wrap in quotes if contains comma
            const stringVal = String(val === null || val === undefined ? '' : val);
            return `"${stringVal.replace(/"/g, '""')}"`;
        }).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    if (link.download !== undefined) {
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', `${filename}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
};

export const copyToClipboardAsTSV = async (data: any[]) => {
    if (!data || !data.length) return false;

    // TSV is better for pasting into Excel/Google Sheets
    const headers = Object.keys(data[0]);
    const tsvContent = [
        headers.join('\t'),
        ...data.map(row => headers.map(fieldName => {
            const val = row[fieldName];
            return String(val === null || val === undefined ? '' : val).replace(/\t/g, ' ');
        }).join('\t'))
    ].join('\n');

    try {
        await navigator.clipboard.writeText(tsvContent);
        return true;
    } catch (err) {
        console.error('Failed to copy: ', err);
        return false;
    }
};