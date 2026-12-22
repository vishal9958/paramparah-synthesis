// src/App.tsx
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useMsal } from '@azure/msal-react';
import ChatPage from './pages/ChatPage';
import LoginPage from './pages/LoginPage';
import ProtectedRoute from './components/ProtectedRoute';
import SharedConversationPage from './pages/SharedConversationPage';
import SharedMessagePage from './pages/SharedMessagePage';
import { useChatStore } from './store/chatStore';
import { useAuthStore } from './store/authStore';
import { AzureAuthService } from './services/azureAuth';
import { loginRequest } from './authConfig';
import { useVersionCheck } from './hooks/useVersionCheck';
import UpdateBanner from './components/ui/UpdateBanner';
import ChatLogsPage from './pages/ChatLogsPage';
import AdminRoute from './components/AdminRoute';
import DashboardPage from './pages/DashboardPage';
import SettingsPage from './pages/SettingsPage';
import UsersPage from './pages/UsersPage';
import PreferencesSync from './components/PreferencesSync';

// # test commit

// Component to handle app initialization with SSO support
function AppInitializer({ children }: { children: React.ReactNode }) {
  const { instance: msalInstance } = useMsal();
  const { initializeApp, azureLogin, isLoading } = useAuthStore();
  const [isHandlingRedirect, setIsHandlingRedirect] = useState(true);


  useEffect(() => {
    const handleAppInitialization = async () => {
      const azureAuth = new AzureAuthService(msalInstance);

      console.log("=== App Initialization Started ===");
      console.log("Browser:", navigator.userAgent);
      console.log("Is Safari:", /^((?!chrome|android).)*safari/i.test(navigator.userAgent));

      try {
        // Step 1: Handle redirect response first
        const redirectResponse = await azureAuth.handleRedirectResponse();

        if (redirectResponse) {
          console.log("✅ Redirect response found, logging in with backend");
          const loginSuccess = await azureLogin(redirectResponse.token);

          if (loginSuccess) {
            console.log("✅ Login via redirect successful");
            setIsHandlingRedirect(false);
            return;
          }
        }

        // Step 2: Check for cached accounts
        const accounts = msalInstance.getAllAccounts();

        if (accounts.length > 0) {
          console.log("✅ Found cached account, attempting silent token acquisition");

          try {
            const response = await msalInstance.acquireTokenSilent({
              ...loginRequest,
              account: accounts[0],
            });

            console.log("✅ Token acquired silently");
            const loginSuccess = await azureLogin(response.accessToken);

            if (loginSuccess) {
              console.log("✅ Login with cached account successful");
              setIsHandlingRedirect(false);
              return;
            }
          } catch (tokenError: any) {
            console.log("❌ Failed to get token from cached account:", tokenError);
            // Clear potentially corrupted cache
            if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) {
              console.log("Safari detected: Clearing cache due to token error");
              msalInstance.clearCache();
            }
          }
        }

        // Step 3: Try SSO - different strategies for Safari vs other browsers
        console.log("No cached account or token acquisition failed, attempting SSO...");

        // Try silent SSO first (works on most browsers except Safari)
        const ssoResponse = await azureAuth.attemptSilentSSO();

        if (ssoResponse) {
          console.log("✅ Silent SSO successful, logging in with backend");
          const loginSuccess = await azureLogin(ssoResponse.token);

          if (loginSuccess) {
            console.log("✅ Login via silent SSO successful");
            setIsHandlingRedirect(false);
            return;
          }
        }

        // Step 4: If silent SSO failed, try redirect (for Safari desktop and mobile)
        console.log("Silent SSO failed or not available, attempting redirect SSO...");
        const redirectInitiated = await azureAuth.attemptSSORedirect();

        if (redirectInitiated) {
          console.log("🔄 SSO redirect initiated, staying on loading screen");
          // DON'T set isHandlingRedirect to false - let redirect complete
          return;
        }

        // Step 5: No SSO available, show login page
        console.log("No SSO available, initializing app normally");
        setIsHandlingRedirect(false);
        await initializeApp(msalInstance);

      } catch (error: any) {
        // Ignore the error if we are just redirecting
        if (error.message === "Redirecting to account selection") {
          console.log("🔄 Redirecting for account selection...");
          return;
        }

        console.error("❌ Error during initialization:", error);
        setIsHandlingRedirect(false);
        await initializeApp(msalInstance);
      }
    };

    handleAppInitialization();
  }, []);

  if (isLoading || isHandlingRedirect) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cogitx-purple-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

function App() {
  const pathname = useLocation().pathname;
  const { setActiveConversationId } = useChatStore();
  const showUpdate = useVersionCheck();


  useEffect(() => {
    const match = pathname.match(/\/chat\/([^/]+)/);
    if (!match) {
      setActiveConversationId(null);
    }
  }, [pathname, setActiveConversationId]);

  return (
    <AppInitializer>
      <PreferencesSync />
      {showUpdate && (
        <UpdateBanner />
      )}
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/shared-conversation/:conversationId" element={<SharedConversationPage />} />
        <Route path="/shared-message/:messageId" element={<SharedMessagePage />} />
        <Route element={<ProtectedRoute />}>

          <Route path="/" element={<ChatPage />} />
          <Route path="/chat/:conversationId" element={<ChatPage />} />
          <Route path="/chat" element={<ChatPage />} />
          {/* Saved Charts were replaced by the dashboard: an old bookmark lands there */}
          <Route path="/saved-chats" element={<Navigate to="/dashboard" replace />} />
          <Route path="/saved-chat/:id" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard/:dashboardId?" element={<DashboardPage />} />
          <Route path="/settings" element={<SettingsPage />} />

          <Route element={<AdminRoute />}>
            <Route path="/chat-logs" element={<ChatLogsPage />} />
            <Route path="/chat-logs/:conversationId" element={<ChatLogsPage />} />
            <Route path="/users" element={<UsersPage />} />
          </Route>
        </Route>
      </Routes>
    </AppInitializer>
  );
}

export default App;