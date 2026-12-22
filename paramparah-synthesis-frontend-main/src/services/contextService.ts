// src/services/contextService.ts
import apiClient from '../api/axios';
import type { SearchableDimension } from '../types';

// Which entity types are @mention-searchable in this workspace — driven by the
// semantic layer, not a hardcoded Campaign/Product pair. Changes rarely; callers
// should cache the result for the session.
export async function fetchSearchableDimensions(): Promise<SearchableDimension[]> {
    const response = await apiClient.get<{ dimensions: SearchableDimension[] }>('/context/dimensions');
    return response.data.dimensions;
}

// Replaces the old per-dimension /campaigns, /products endpoints with one generic
// lookup, parameterized by whichever key came from fetchSearchableDimensions().
export async function fetchDimensionValues(key: string, search?: string): Promise<string[]> {
    const response = await apiClient.get<{ dimension: string; values: string[] }>(
        `/context/dimensions/${key}/values`,
        { params: { search: search || undefined } }
    );
    return response.data.values;
}
