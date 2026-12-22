/**
 * Which points of a trend line get their value written on them. Every point when they fit
 * (up to 6 anywhere, up to 12 on a wide screen); otherwise the first, the last, the peak and the
 * low, so a dense or narrow line stays readable.
 */
export function labelledIndexes(count: number, peakIndex: number, lowIndex: number, narrow: boolean): Set<number> {
    const shown = new Set<number>();
    if (count <= 6 || (!narrow && count <= 12)) {
        for (let i = 0; i < count; i++) shown.add(i);
        return shown;
    }
    for (const i of [0, count - 1, peakIndex, lowIndex]) {
        if (i >= 0 && i < count) shown.add(i);
    }
    return shown;
}

/** An axis tick for a period label: three letters for month names on a long axis, else the label. */
export function tickLabel(label: string, manyPoints: boolean): string {
    return manyPoints && /^[A-Za-z]+$/.test(label) ? label.slice(0, 3) : label;
}
