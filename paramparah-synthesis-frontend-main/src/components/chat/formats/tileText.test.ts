import { describe, expect, it } from 'vitest';
import { splitUnit, widthEm } from './tileText';

describe('splitUnit', () => {
    it('splits the unit off a figure, whichever way it is written', () => {
        expect(splitUnit('₹3026.82 Cr')).toEqual({ figure: '₹3026.82', unit: 'Cr' });
        expect(splitUnit('6.68 Cr')).toEqual({ figure: '6.68', unit: 'Cr' });
        expect(splitUnit('2.73 L')).toEqual({ figure: '2.73', unit: 'L' });
        expect(splitUnit('273.02K')).toEqual({ figure: '273.02', unit: 'K' });
        expect(splitUnit('$98.63M')).toEqual({ figure: '$98.63', unit: 'M' });
        expect(splitUnit('₹-83.58 Cr')).toEqual({ figure: '₹-83.58', unit: 'Cr' });
    });

    it('leaves a figure without a unit alone', () => {
        expect(splitUnit('₹293')).toEqual({ figure: '₹293', unit: '' });
        expect(splitUnit('26.9%')).toEqual({ figure: '26.9%', unit: '' });
        expect(splitUnit('1,234')).toEqual({ figure: '1,234', unit: '' });
        expect(splitUnit('–')).toEqual({ figure: '–', unit: '' });
    });
});

describe('widthEm', () => {
    it('grows with the figure and with a unit', () => {
        expect(widthEm('₹3026.82', '')).toBeGreaterThan(widthEm('₹293', ''));
        expect(widthEm('₹3026.82', 'Cr')).toBeGreaterThan(widthEm('₹3026.82', ''));
    });

    it('is such that a long figure still gets a big font in a normal tile', () => {
        // a tile 185px wide: the font is 185 / width, capped at 30px
        const px = 185 / widthEm('₹3026.82', 'Cr');
        expect(px).toBeGreaterThan(26);
        // and a tile 126px wide (a phone, two columns) shrinks it instead of wrapping
        expect(126 / widthEm('₹3026.82', 'Cr')).toBeGreaterThan(16);
    });
});
