// "Continue with Microsoft": the way in for the organisation's own accounts.
import { Loader2 } from 'lucide-react';

interface MicrosoftButtonProps {
    busy: boolean;
    // Another sign-in is in progress.
    disabled: boolean;
    onClick: () => void;
}

export default function MicrosoftButton({ busy, disabled, onClick }: MicrosoftButtonProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={busy || disabled}
            className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-default bg-card px-4 py-2.5 text-sm font-semibold text-primary shadow-sm transition-all duration-200 hover:bg-hover hover:shadow-md focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500 focus:ring-offset-2 focus:ring-offset-primary active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
        >
            {busy ? (
                <>
                    <Loader2 className="h-4 w-4 animate-spin text-secondary" aria-hidden="true" />
                    <span>Waiting for Microsoft...</span>
                </>
            ) : (
                <>
                    <svg viewBox="0 0 23 23" className="h-4 w-4" aria-hidden="true">
                        <rect x="1" y="1" width="10" height="10" fill="#f25022" rx="0.5" />
                        <rect x="12" y="1" width="10" height="10" fill="#00a4ef" rx="0.5" />
                        <rect x="1" y="12" width="10" height="10" fill="#ffb900" rx="0.5" />
                        <rect x="12" y="12" width="10" height="10" fill="#7fba00" rx="0.5" />
                    </svg>
                    <span>Continue with Microsoft</span>
                </>
            )}
        </button>
    );
}
