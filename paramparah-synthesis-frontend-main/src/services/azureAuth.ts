// src/services/azureAuth.ts
import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import { loginRequest, graphConfig } from "../authConfig";
import type { User } from "../types";

interface SignInResponse {
    id: string;
    name: string | null;
    email: string | null;
    token: string;
}

export class AzureAuthService {
    private msalInstance: IPublicClientApplication;

    constructor(msalInstance: IPublicClientApplication) {
        this.msalInstance = msalInstance;
    }

    /**
     * Detect if user is on a mobile device (including iPad)
     */
    private isMobileDevice(): boolean {
        const ua = navigator.userAgent;

        // Check for mobile devices
        const isMobile = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);

        // Safari on iPad (iOS 13+) reports as desktop, so check for touch support
        const isIPad = /iPad/i.test(ua) ||
            (!!navigator.maxTouchPoints && navigator.maxTouchPoints > 2 && /MacIntel/.test(navigator.platform));

        return isMobile || isIPad;
    }

    /**
     * Check if browser is Safari
     */
    private isSafari(): boolean {
        return /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
    }

    /**
     * Get a more reliable storage mechanism for Safari
     */
    private getSSOAttemptFlag(): boolean {
        try {
            // Try sessionStorage first
            const sessionFlag = sessionStorage.getItem('sso_redirect_attempted');
            if (sessionFlag === 'true') return true;

            // Fallback to localStorage for Safari (persists better)
            const localFlag = localStorage.getItem('sso_redirect_attempted');
            const timestamp = localStorage.getItem('sso_redirect_timestamp');

            if (localFlag === 'true' && timestamp) {
                const age = Date.now() - parseInt(timestamp);
                // Clear flag after 30 seconds to prevent blocking legitimate retries
                // This is short because SSO redirect should complete within seconds
                if (age > 30 * 1000) {
                    console.log("SSO attempt flag expired (30s), clearing");
                    this.clearSSOAttemptFlag();
                    return false;
                }
                return true;
            }

            return false;
        } catch (error) {
            console.warn("Storage access error:", error);
            return false;
        }
    }

    private setSSOAttemptFlag(): void {
        try {
            sessionStorage.setItem('sso_redirect_attempted', 'true');
            localStorage.setItem('sso_redirect_attempted', 'true');
            localStorage.setItem('sso_redirect_timestamp', Date.now().toString());
        } catch (error) {
            console.warn("Storage write error:", error);
        }
    }

    private clearSSOAttemptFlag(): void {
        try {
            sessionStorage.removeItem('sso_redirect_attempted');
            localStorage.removeItem('sso_redirect_attempted');
            localStorage.removeItem('sso_redirect_timestamp');
        } catch (error) {
            console.warn("Storage clear error:", error);
        }
    }

    /**
     * Attempt silent SSO authentication
     * Works on most browsers but NOT Safari desktop due to ITP (Intelligent Tracking Prevention)
     */
    async attemptSilentSSO(): Promise<SignInResponse | null> {
        const isMobile = this.isMobileDevice();
        const isSafari = this.isSafari();

        try {
            // First check if we already have accounts in cache
            const accounts = this.msalInstance.getAllAccounts();
            if (accounts.length > 0) {
                console.log("Found cached account, attempting silent token acquisition");

                try {
                    const response = await this.msalInstance.acquireTokenSilent({
                        ...loginRequest,
                        account: accounts[0],
                    });

                    return {
                        id: response.account?.homeAccountId || '',
                        name: response.account?.name || null,
                        email: response.account?.username || null,
                        token: response.accessToken || '',
                    };
                } catch (silentError) {
                    console.log("Silent token acquisition failed:", silentError);
                    // Fall through to ssoSilent attempt
                }
            }

            // Skip ssoSilent on Safari desktop - it doesn't work due to ITP
            if (isSafari && !isMobile) {
                console.log("Safari desktop detected: Skipping ssoSilent (will use redirect instead)");
                return null;
            }

            // Mobile: Skip SSO silent attempt - redirect will be used
            if (isMobile) {
                console.log("Mobile detected: Skipping SSO silent (redirect will be used)");
                return null;
            }

            console.log("Attempting SSO silent on non-Safari desktop...");
            const response = await this.msalInstance.ssoSilent({
                ...loginRequest,
            });

            console.log("SSO silent successful");
            return {
                id: response.account?.homeAccountId || '',
                name: response.account?.name || null,
                email: response.account?.username || null,
                token: response.accessToken || '',
            };
        } catch (error: any) {
            // These errors are expected when user doesn't have an active session
            if (error.errorCode === "no_account_error" ||
                error.errorCode === "interaction_required" ||
                error.errorCode === "login_required" ||
                error.errorCode === "consent_required") {
                console.log("No active Azure AD session found, silent SSO not possible");
                return null;
            }

            console.error("Silent SSO attempt failed:", error);
            return null;
        }
    }

    /**
     * Attempt SSO via redirect
     * Used for: Mobile devices AND Safari desktop (since ssoSilent doesn't work on Safari)
     */
    async attemptSSORedirect(): Promise<boolean> {
        const isMobile = this.isMobileDevice();
        const isSafari = this.isSafari();

        if (!isMobile && !isSafari) return false;

        // Check flag to prevent loops
        if (this.getSSOAttemptFlag()) {
            console.log("SSO already in progress (flag set). Skipping duplicate attempt.");
            return false;
        }

        const accounts = this.msalInstance.getAllAccounts();
        if (accounts.length > 0) return false;

        try {
            console.log("Initiating Silent SSO Check (prompt='none')");

            this.setSSOAttemptFlag(); // Set flag to block App.tsx from retrying

            // This attempts to login without showing ANY UI.
            // If multiple accounts exist, this FAILS and goes to handleRedirectResponse
            await this.msalInstance.loginRedirect({
                ...loginRequest,
                prompt: 'none',
            });

            return true;
        } catch (error) {
            console.log("Synchronous redirect error:", error);
            this.clearSSOAttemptFlag();
            return false;
        }
    }

    /**
     * Handle redirect response after user returns from Microsoft login
     * Call this when your app initializes
     */
    /**
     * Handle redirect response after user returns from Microsoft login
     */
    async handleRedirectResponse(): Promise<SignInResponse | null> {
        try {
            console.log("Checking for redirect response...");
            const response = await this.msalInstance.handleRedirectPromise();

            if (response) {
                console.log("✅ Redirect success");
                // Clear the SSO flag on success
                this.clearSSOAttemptFlag();

                return {
                    id: response.account?.homeAccountId || '',
                    name: response.account?.name || null,
                    email: response.account?.username || null,
                    token: response.accessToken || '',
                };
            }

            console.log("No redirect response found");
            return null;

        } catch (error: any) {
            console.error("Redirect returned error:", error.errorCode, error.message);

            // 1. Check if the user manually cancelled the last attempt
            if (error.errorCode === "user_cancelled" || error.message?.includes("cancelled")) {
                console.log("User cancelled login flow. Stopping auto-login.");
                this.clearSSOAttemptFlag(); // Clear flag so they can try again manually later
                return null;
            }

            // 2. The Fix: Check if failure was due to multiple accounts or interaction required
            // These codes imply Azure knows the user but needs them to pick an account
            if (error.errorCode === "interaction_required" ||
                error.errorCode === "account_selection_required" ||
                error.errorCode === "login_required") {

                console.log("⚠️ Multiple accounts or interaction required. Escalating to account picker...");

                // IMPORTANT: Do NOT clear the sso_redirect_attempted flag here.
                // We want to prevent App.tsx from starting a new "Silent" check while we do this.

                // Trigger the Account Selection window
                await this.msalInstance.loginRedirect({
                    ...loginRequest,
                    prompt: 'select_account', // <--- This forces the "Pick an account" window
                });

                // Throwing an error here stops the AppInitializer from proceeding
                // The page will reload due to the redirect above
                throw new Error("Redirecting to account selection");
            }

            // For other unknown errors, clear flag and fail gracefully
            this.clearSSOAttemptFlag();
            return null;
        }
    }

    async signIn(forceAccountSelection: boolean = true): Promise<SignInResponse> {
        const isMobile = this.isMobileDevice();
        try {
            const loginRequestWithPrompt = {
                ...loginRequest,
                prompt: forceAccountSelection ? 'select_account' : undefined,
            };

            let loginResponse;

            // Use redirect flow for mobile, popup for desktop
            if (isMobile) {
                console.log("Mobile: Using redirect flow for sign in");

                // Store a flag to know we initiated login (optional, for UX)
                sessionStorage.setItem('msal_login_initiated', 'true');

                // This will redirect the user away from the app
                await this.msalInstance.loginRedirect(loginRequestWithPrompt);

                // Code after loginRedirect won't execute as user is redirected
                // The response will be handled by handleRedirectResponse() when they return
                throw new Error("Redirect in progress");
            } else {
                console.log("Desktop: Using popup flow for sign in");
                loginResponse = await this.msalInstance.loginPopup(loginRequestWithPrompt);
            }

            if (!loginResponse) {
                throw new Error("No response received from authentication");
            }

            return {
                id: loginResponse.account?.homeAccountId || '',
                name: loginResponse.account?.name || null,
                email: loginResponse.account?.username || null,
                token: loginResponse.accessToken || '',
            };
        } catch (error: any) {
            console.error("Azure login failed:", {
                errorCode: error.errorCode,
                errorMessage: error.message,
                error: error
            });

            // Handle specific error codes
            if (error.errorCode === "user_cancelled" || error.errorCode === "access_denied") {
                throw new Error("Sign-in was cancelled by user");
            }

            if (error.errorCode === "popup_window_error") {
                throw new Error("Popup was blocked. Please allow popups for this site or try again.");
            }

            if (error.errorCode === "monitor_window_timeout") {
                throw new Error("Login window timed out. Please try again.");
            }

            if (error.message === "Redirect in progress") {
                // This is expected for redirect flow
                throw error;
            }

            // Provide more detailed error message
            const errorMessage = error.message || error.errorCode || "Unknown authentication error";
            throw new Error(`Authentication failed: ${errorMessage}`);
        }
    }

    async signOut(): Promise<boolean> {
        const account = this.msalInstance.getAllAccounts()[0];
        if (!account) {
            return true; // No account to logout
        }

        const isMobile = this.isMobileDevice();

        try {
            // Clear SSO flags on logout
            this.clearSSOAttemptFlag();

            if (isMobile) {
                await this.msalInstance.logoutRedirect({
                    account: account,
                });
                // Code after logoutRedirect won't execute
                return true;
            } else {
                await this.msalInstance.logoutPopup({
                    account: account,
                    mainWindowRedirectUri: window.location.origin,
                });

                // After successful popup logout, clear cache to ensure clean state
                this.msalInstance.clearCache();
                return true;
            }
        } catch (error: any) {
            console.error("Azure logout error:", {
                errorCode: error.errorCode,
                errorMessage: error.message
            });

            // Check if user cancelled the logout popup
            if (error.errorCode === "user_cancelled" ||
                error.errorCode === "access_denied" ||
                error.message?.includes("cancelled")) {
                return false;
            }

            // For other errors, do silent logout as fallback
            this.signOutSilent();
            return true;
        }
    }

    signOutSilent(): void {
        // Clear the MSAL cache - this effectively signs out the user locally
        this.msalInstance.clearCache();
        // Also clear SSO flags
        this.clearSSOAttemptFlag();
    }

    async getAccessToken(): Promise<string> {
        const account = this.msalInstance.getAllAccounts()[0];
        if (!account) {
            throw new Error("No active account");
        }

        try {
            const response = await this.msalInstance.acquireTokenSilent({
                ...loginRequest,
                account: account,
            });
            return response.accessToken;
        } catch (error: any) {
            console.error("Token acquisition failed:", {
                errorCode: error.errorCode,
                errorMessage: error.message
            });

            // If silent token acquisition fails, try interactive
            if (error.errorCode === "interaction_required" ||
                error.errorCode === "consent_required" ||
                error.errorCode === "claims_challenge") {
                try {
                    const isMobile = this.isMobileDevice();

                    if (isMobile) {
                        // Use redirect for mobile
                        await this.msalInstance.acquireTokenRedirect({
                            ...loginRequest,
                            account: account,
                        });
                        throw new Error("Token acquisition redirect in progress");
                    } else {
                        const response = await this.msalInstance.acquireTokenPopup({
                            ...loginRequest,
                            account: account,
                        });
                        return response.accessToken;
                    }
                } catch (interactiveError: any) {
                    console.error("Interactive token acquisition failed:", interactiveError);
                    throw new Error(`Token acquisition failed: ${interactiveError.message}`);
                }
            }
            throw new Error(`Token acquisition failed: ${error.message || error.errorCode}`);
        }
    }

    async getUserInfo(): Promise<User> {
        try {
            const accessToken = await this.getAccessToken();

            const response = await fetch(graphConfig.graphMeEndpoint, {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                },
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Failed to fetch user info: ${response.status} ${errorText}`);
            }

            const userData = await response.json();

            return {
                id: userData.id,
                email: userData.mail || userData.userPrincipalName,
                name: userData.displayName,
                role: 'analyst',
            };
        } catch (error: any) {
            console.error("Failed to get user info:", error);
            throw new Error(`User info retrieval failed: ${error.message}`);
        }
    }

    getCurrentAccount(): AccountInfo | null {
        const accounts = this.msalInstance.getAllAccounts();
        return accounts.length > 0 ? accounts[0] : null;
    }

    isSignedIn(): boolean {
        return this.msalInstance.getAllAccounts().length > 0;
    }

    /**
     * Check if we're returning from a login redirect
     */
    isReturningFromRedirect(): boolean {
        return sessionStorage.getItem('msal_login_initiated') === 'true';
    }

    /**
     * Clear redirect flag after handling
     */
    clearRedirectFlag(): void {
        sessionStorage.removeItem('msal_login_initiated');
    }
}