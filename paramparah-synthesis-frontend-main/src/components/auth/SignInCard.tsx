// The sign-in form: Microsoft first (the organisation's own accounts), then email and password (guests). One notice at the
// top for whichever one failed. It only draws what it is given; the page does the signing in.
import AuthNotice from './AuthNotice';
import MicrosoftButton from './MicrosoftButton';
import PasswordForm from './PasswordForm';

interface SignInCardProps {
    // The last failure, in words for the user; null = none.
    error: string | null;
    onDismissError: () => void;
    microsoftBusy: boolean;
    passwordBusy: boolean;
    onMicrosoft: () => void;
    onPassword: (email: string, password: string) => void;
}

export default function SignInCard({ error, onDismissError, microsoftBusy, passwordBusy, onMicrosoft, onPassword }: SignInCardProps) {
    return (
        <div className="w-full">
            <div className="mb-8">
                <h2 className="mb-2 text-2xl font-bold tracking-tight text-primary">Sign in to your account</h2>
                <p className="text-sm text-secondary">Welcome back to Synthesis. Use your Microsoft account, or the email and password you were given.</p>
            </div>

            <div className="space-y-5">
                {error && <AuthNotice message={error} onDismiss={onDismissError} />}

                <MicrosoftButton busy={microsoftBusy} disabled={passwordBusy} onClick={onMicrosoft} />

                <div className="flex items-center gap-3 text-xs text-secondary" role="separator" aria-label="or">
                    <span className="h-px flex-1 bg-edge-3" aria-hidden="true" />
                    <span>or sign in with email</span>
                    <span className="h-px flex-1 bg-edge-3" aria-hidden="true" />
                </div>

                <PasswordForm busy={passwordBusy} disabled={microsoftBusy} onSubmit={onPassword} />
            </div>
        </div>
    );
}
