// src/services/documentService.ts
import apiClient from '../api/axios';
import type { DocumentInfo } from '../types';

export async function fetchDocuments(query?: string): Promise<DocumentInfo[]> {
    const response = await apiClient.get<{ results: DocumentInfo[] }>('/context/documents', {
        params: { query: query || undefined },
    });
    return response.data.results;
}
