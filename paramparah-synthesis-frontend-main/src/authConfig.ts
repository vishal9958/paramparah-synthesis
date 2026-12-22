import { type Configuration } from '@azure/msal-browser';
// Vite environment variables
const clientId = import.meta.env.VITE_AZURE_AD_CLIENT_ID;
const authority = `https://login.microsoftonline.com/${import.meta.env.VITE_AZURE_AD_TENANT_ID}`;
const redirectUri = window.location.origin;
export const msalConfig: Configuration = {
    auth: {
        clientId: clientId,
        authority: authority,
        redirectUri: redirectUri,
        postLogoutRedirectUri: '/',
    },
    cache: {
        cacheLocation: 'localStorage',
        storeAuthStateInCookie: true,
    }
};
// This defines the scope for which we will request an access token.
export const loginRequest = {
    scopes: [`api://${clientId}/access_as_user`]
};

export const graphConfig = {
    graphMeEndpoint: "https://graph.microsoft.com/v1.0/me",
};