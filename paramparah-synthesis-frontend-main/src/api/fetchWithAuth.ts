// src/api/fetchWithAuth.ts
import { useAuthStore } from '../store/authStore';
import { refreshAccessToken } from './authRefresh';
import { API_BASE_URL } from '../config/api';

const fetchWithAuth = async (url: string, options: RequestInit = {}): Promise<Response> => {

    // We define an inner function to handle the actual fetching and retrying.
    const attemptFetch = async (isRetry: boolean): Promise<Response> => {
        const token = useAuthStore.getState().accessToken;

        const headers = new Headers(options.headers || {});
        if (token) {
            headers.set('Authorization', `Bearer ${token}`);
        }
        if (options.body && !headers.has('Content-Type')) {
            headers.set('Content-Type', 'application/json');
        }

        const response = await fetch(`${API_BASE_URL}${url}`, {
            ...options,
            credentials: options.credentials ?? 'include',
            headers,
        });

        // --- THE CRITICAL SAFETY CHECK ---
        // Only attempt to refresh if the request fails with a 401 or 403 AND it's the FIRST attempt.
        if ((response.status === 401 || response.status === 403) && !isRetry) {
            try {
                await refreshAccessToken();

                // Retry the request by calling ourself, but flagging it as a retry attempt.
                return attemptFetch(true);

            } catch (refreshError) {
                // refreshAccessToken() already logs the user out on failure
                console.error('Failed to refresh token:', refreshError);
                if (!window.location.pathname.includes('/login')) {
                    window.location.href = '/login';
                }
                // Propagate the error to stop the process.
                // We return the original 401 response so the caller knows the request failed.
                return response;
            }
        }

        // Return the response for all other cases (success, non-401 errors, or a failed retry)
        return response;
    };

    // Start the process with the initial attempt (isRetry = false)
    return attemptFetch(false);
};

export default fetchWithAuth