const DEFAULT_API_BASE_URL = 'https://paramparah-synthesis.onrender.com';
const DEFAULT_SEMANTIC_LAYER_BASE_URL =
    'https://cogitx-semantic-intelligence-backend.azurewebsites.net';

export function normalizeApiBaseUrl(apiBaseUrl?: string): string {
    const configuredBaseUrl = apiBaseUrl?.trim().replace(/\/+$/, '');
    const baseUrl = configuredBaseUrl || DEFAULT_API_BASE_URL;

    return /\/api\/v1$/i.test(baseUrl) ? baseUrl : `${baseUrl}/api/v1`;
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
export const SEMANTIC_LAYER_BASE_URL = (
    import.meta.env.VITE_SEMANTIC_LAYER_BASE_URL?.trim() || DEFAULT_SEMANTIC_LAYER_BASE_URL
).replace(/\/+$/, '');
export const SEMANTIC_LAYER_ANOMALY_WS_URL =
    import.meta.env.VITE_SEMANTIC_LAYER_ANOMALY_WS_URL?.trim() || '';
export const WORKSPACE_ID = import.meta.env.VITE_WORKSPACE_ID?.trim() || '';
