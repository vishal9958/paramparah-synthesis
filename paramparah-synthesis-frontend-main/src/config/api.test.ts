import { describe, expect, it } from 'vitest';
import { normalizeApiBaseUrl } from './api';

describe('normalizeApiBaseUrl', () => {
    it('adds the API prefix to the Render origin', () => {
        expect(normalizeApiBaseUrl('https://paramparah-synthesis.onrender.com'))
            .toBe('https://paramparah-synthesis.onrender.com/api/v1');
    });

    it('removes trailing slashes without duplicating an existing API prefix', () => {
        expect(normalizeApiBaseUrl('https://paramparah-synthesis.onrender.com/api/v1///'))
            .toBe('https://paramparah-synthesis.onrender.com/api/v1');
    });

    it('uses the production backend when no override is provided', () => {
        expect(normalizeApiBaseUrl())
            .toBe('https://paramparah-synthesis.onrender.com/api/v1');
    });
});
