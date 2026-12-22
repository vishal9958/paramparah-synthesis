// src/api/axios.ts
import axios from 'axios';
import { useAuthStore } from '../store/authStore';
import { refreshAccessToken } from './authRefresh';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL

const apiClient = axios.create({
    baseURL: API_BASE_URL,
    withCredentials: true, // Crucial for sending/receiving HttpOnly cookies
});

// Request Interceptor: Attaches the access token to every outgoing request
apiClient.interceptors.request.use(
    (config) => {
        const token = useAuthStore.getState().accessToken;
        if (token) {
            config.headers['Authorization'] = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Response Interceptor: Handles token refresh logic
apiClient.interceptors.response.use(
    (response) => response, // If the response is successful, just pass it through
    async (error) => {
        const originalRequest = error.config;

        // Skip if request is logout or refresh
        if (
            originalRequest.url?.includes('/users/logout') ||
            originalRequest.url?.includes('/users/refresh')
        ) {
            return Promise.reject(error);
        }


        // Check if the error is 401 or 403 and it's not a retry request already
        if ((error.response.status === 401 || error.response.status === 403) && !originalRequest._retry) {
            originalRequest._retry = true; // Mark it as a retry to prevent infinite loops

            try {
                const access_token = await refreshAccessToken();

                // Update the header of the original request and retry it
                apiClient.defaults.headers.common['Authorization'] = `Bearer ${access_token}`;
                originalRequest.headers['Authorization'] = `Bearer ${access_token}`;

                return apiClient(originalRequest);
            } catch (refreshError) {
                // refreshAccessToken() already logs the user out on failure
                return Promise.reject(refreshError);
            }
        }

        return Promise.reject(error);
    }
);

export default apiClient;