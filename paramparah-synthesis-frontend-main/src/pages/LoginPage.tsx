// src/pages/LoginPage.tsx
//
// Two ways in: Microsoft (the organisation's own accounts) and email + password (guests a superadmin added). There is no
// sign-up and no forgot-password: access is given, and a new password is set, by an administrator.
import { useEffect, useState } from 'react';
import { useMsal } from '@azure/msal-react';
import { useAuthStore } from '../store/authStore';
import { AzureAuthService } from '../services/azureAuth';
import useNavigateWithRedirect from '../hooks/useNavigationWithRedirect';
import AuthShell from '../components/auth/AuthShell';
import SignInCard from '../components/auth/SignInCard';
import { describeMicrosoftClientError } from '../components/auth/signInMessages';

const LoginPage = () => {
    const [passwordBusy, setPasswordBusy] = useState(false);
    const [microsoftBusy, setMicrosoftBusy] = useState(false);
    const { instance: msalInstance } = useMsal();
    const { login, azureLogin, error, setError } = useAuthStore();
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
    const navigate = useNavigateWithRedirect();

    useEffect(() => {
        if (isAuthenticated) {
            navigate('/');
        }
    }, [isAuthenticated, navigate]);

    // The store puts the reason in words for the user in `error` (see components/auth/signInMessages.ts).
    const handlePassword = async (email: string, password: string) => {
        setError('');
        setPasswordBusy(true);
        try {
            if (await login(email, password)) navigate('/');
        } finally {
            setPasswordBusy(false);
        }
    };

    const handleMicrosoft = async () => {
        setMicrosoftBusy(true);
        setError('');

        try {
            const azureAuth = new AzureAuthService(msalInstance);

            const account = await azureAuth.signIn();
            if (!account) {
                setError('Microsoft sign-in did not finish. Please try again.');
                return;
            }

            // A failure is reported by the store (azureLogin sets `error`); a success makes isAuthenticated true.
            await azureLogin(account.token);
        } catch (failure: unknown) {
            // On mobile the browser leaves for Microsoft and comes back: nothing went wrong.
            if (failure instanceof Error && failure.message === 'Redirect in progress') return;
            // A closed window is not an error worth showing.
            setError(describeMicrosoftClientError(failure) ?? '');
        } finally {
            setMicrosoftBusy(false);
        }
    };

    return (
        <AuthShell>
            <SignInCard
                error={error || null}
                onDismissError={() => setError('')}
                microsoftBusy={microsoftBusy}
                passwordBusy={passwordBusy}
                onMicrosoft={handleMicrosoft}
                onPassword={handlePassword}
            />
        </AuthShell>
    );
};

export default LoginPage;
