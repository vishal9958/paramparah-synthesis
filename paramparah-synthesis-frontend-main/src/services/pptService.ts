// src/services/pptService.ts
import apiClient from '../api/axios';
import type {
    PptEditRequest,
    PptEditResponse,
    PptGenerateRequest,
    PptGenerateResponse,
    PptScopeResponse,
} from '../types/ppt';

export async function generatePpt(params: PptGenerateRequest): Promise<PptGenerateResponse> {
    const response = await apiClient.post<PptGenerateResponse>('/ppt/generate', params);
    return response.data;
}

export async function editPpt(params: PptEditRequest): Promise<PptEditResponse> {
    const response = await apiClient.post<PptEditResponse>('/ppt/edit', params);
    return response.data;
}

export async function fetchPptScope(): Promise<PptScopeResponse> {
    const response = await apiClient.get<PptScopeResponse>('/ppt/scope');
    return response.data;
}
