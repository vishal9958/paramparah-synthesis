// src/api/authRefresh.ts
import axios from 'axios';
import { useAuthStore } from '../store/authStore';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

// Shared by both HTTP clients (axios.ts's interceptor and fetchWithAuth.ts) so a
// 401 from one client and a concurrent 401 from the other don't each independently
// POST /users/refresh and race on HttpOnly refresh-token cookie rotation.
let refreshPromise: Promise<string> | null = null;

export async function refreshAccessToken(): Promise<string> {
    if (refreshPromise) return refreshPromise;

    refreshPromise = (async () => {
        try {
            const response = await axios.post(`${API_BASE_URL}/users/refresh`, {}, {
                withCredentials: true,
            });
            const { access_token } = response.data;
            useAuthStore.getState().setAccessToken(access_token);
            return access_token;
        } catch (error) {
            useAuthStore.getState().logout();
            throw error;
        } finally {
            refreshPromise = null;
        }
    })();

    return refreshPromise;
}
