// src/store/authStore.ts
import { create } from 'zustand';
import apiClient from '../api/axios';
import { devtools } from 'zustand/middleware'
import type { User } from '../types';
import type { IPublicClientApplication } from '@azure/msal-browser';
import { AzureAuthService } from '../services/azureAuth';
import { describeSignInError } from '../components/auth/signInMessages';

interface AuthState {
    user: User | null;
    accessToken: string | null;
    isAuthenticated: boolean;
    isLoading: boolean; // represents the initial app load
    loginType?: 'standard' | 'azure';
    error?: string;
    setError: (error: string) => void;
    login: (email: string, password: string) => Promise<boolean>;
    azureLogin: (accessToken: string) => Promise<boolean>;
    attemptSSOLogin: (msalInstance: IPublicClientApplication) => Promise<boolean>;
    logout: () => Promise<boolean>;
    setAccessToken: (token: string) => void;
    initializeApp: (msalInstance: IPublicClientApplication) => Promise<void>;
}

export const fetchUserWithToken = async (token: string): Promise<User> => {
    try {
        const response = await apiClient.get<User>('/users/me', {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
        return response.data;
    } catch (error) {
        console.error('Failed to fetch user with token:', error);
        throw error;
    }
};


export const useAuthStore = create<AuthState>()(
    devtools((set, get) => ({
        user: null,
        accessToken: null,
        isAuthenticated: false,
        isLoading: true,

        login: async (email, password) => {
            try {
                const formData = new URLSearchParams();
                formData.append('username', email);
                formData.append('password', password);

                const response = await apiClient.post('/users/login', formData, {
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                });

                const { access_token } = response.data;

                if (access_token) {
                    const userData = await fetchUserWithToken(access_token);

                    set(
                        {
                            accessToken: access_token,
                            user: userData,
                            isAuthenticated: true,
                            isLoading: false,
                            loginType: 'standard',
                        },
                        false,
                        "auth/loginSuccess"
                    );
                }
                return true;
            } catch (error) {
                console.error('Login failed:', error);
                set(
                    {
                        isAuthenticated: false,
                        isLoading: false,
                        // What the login page shows: the reason, in words for the user (see signInMessages.ts).
                        error: describeSignInError('password', error),
                    },
                    false,
                    "auth/loginFailed"
                );
                return false;
            }
        },

        azureLogin: async (accessToken: string): Promise<boolean> => {
            try {
                const response = await apiClient.post('/users/azure-login', {
                    access_token: accessToken,
                });

                const { access_token } = response.data;
                const userData = await fetchUserWithToken(access_token);

                set(
                    {
                        accessToken: access_token,
                        user: userData,
                        isAuthenticated: true,
                        isLoading: false,
                        loginType: 'azure',
                    },
                    false,
                    "auth/azureLoginSuccess"
                );
                return true;
            } catch (error: any) {
                console.error('Azure login failed:', error);
                set(
                    {
                        isAuthenticated: false,
                        isLoading: false,
                        error: describeSignInError('microsoft', error),
                    },
                    false,
                    "auth/azureLoginFailed"
                );
                return false
            }
        },

        logout: async () => {
            try {
                await apiClient.post('/users/logout');
                set(
                    {
                        user: null,
                        accessToken: null,
                        isAuthenticated: false,
                        isLoading: false,
                        error: undefined,
                    },
                    false,
                    "auth/logoutSuccess"
                );
                // window.location.reload();
                delete apiClient.defaults.headers.common["Authorization"];
                return true
            } catch (error) {
                console.error('Logout failed:', error);
                set(
                    {
                        user: null,
                        accessToken: null,
                        isAuthenticated: false,
                        isLoading: false,
                    },
                    false,
                    "auth/logoutFailed"
                );
                return false
            }
        },

        setAccessToken: (token) => {
            set({ accessToken: token }, false, "auth/setAccessToken");
        },

        attemptSSOLogin: async (msalInstance: IPublicClientApplication): Promise<boolean> => {
            try {
                const azureAuth = new AzureAuthService(msalInstance);

                // Try to get account from existing Azure AD session
                const account = await azureAuth.attemptSilentSSO();

                if (!account) {
                    return false;
                }

                // We have an Azure AD session, now authenticate with backend
                const loginSuccess = await get().azureLogin(account.token);

                if (loginSuccess) {
                    return true;
                }

                return false;
            } catch (error) {
                console.error('SSO silent login failed:', error);
                return false;
            }
        },

        // UPDATED: Modified initializeApp to try SSO first
        initializeApp: async (msalInstance: IPublicClientApplication) => {
            try {
                // First, try to authenticate using existing backend session (cookies)
                const response = await apiClient.post('/users/refresh');
                const { access_token } = response.data;

                if (access_token) {
                    const userData = await fetchUserWithToken(access_token);

                    set(
                        {
                            accessToken: access_token,
                            user: userData,
                            isAuthenticated: true,
                        },
                        false,
                        "auth/initSuccess"
                    );
                    return; // Successfully authenticated with backend session
                }
            } catch (error) {

                // Backend session doesn't exist, try SSO silent authentication
                try {
                    const ssoSuccess = await get().attemptSSOLogin(msalInstance);

                    if (ssoSuccess) {
                        return; // Successfully authenticated via SSO
                    }
                } catch (ssoError) {
                }
            } finally {
                // If both methods fail, user needs to login manually
                set({ isLoading: false }, false, "auth/initComplete");
            }
        },
        setError: (error: string) => set({ error }),
    }), { name: "AuthStore" })
);
