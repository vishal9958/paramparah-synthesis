// Helpers for the stat tiles: split a formatted figure into its number and its unit, and estimate how
// wide it is, so the text can be sized to the tile instead of wrapping.

const WITH_UNIT = /^(.*\d)\s*([A-Za-z]{1,3})$/;

/** "$3026.82 M" -> { figure: "$3026.82", unit: "M" }; "26.9%" and "$293" have no unit. */
export function splitUnit(text: string): { figure: string; unit: string } {
    const m = WITH_UNIT.exec(text.trim());
    return m ? { figure: m[1], unit: m[2] } : { figure: text.trim(), unit: '' };
}

// Rough glyph widths in em for a proportional sans-serif with tabular digits.
function glyphEm(ch: string): number {
    if (/\d/.test(ch)) return 0.6;
    if (ch === '.' || ch === ',' || ch === ' ') return 0.3;
    if (ch === '-' || ch === '−') return 0.4;
    if (ch === '%') return 0.9;
    return 0.65;                                        // a currency symbol, a letter
}

/**
 * The width of a figure (and its unit, drawn at half the size) in em, with a little safety. A tile divides
 * its own width by this to get the largest font size that still fits on one line.
 */
export function widthEm(figure: string, unit: string): number {
    const number = [...figure].reduce((sum, ch) => sum + glyphEm(ch), 0);
    const suffix = unit ? (unit.length * 0.65 + 0.4) * 0.5 : 0;
    return (number + suffix) * 1.08;
}
