// A sign-in failure, in words for the user. Announced to screen readers as it appears, and dismissible.
import { AlertCircle, X } from 'lucide-react';

interface AuthNoticeProps {
    message: string;
    onDismiss: () => void;
}

export default function AuthNotice({ message, onDismiss }: AuthNoticeProps) {
    return (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
            <AlertCircle size={16} className="mt-px shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 leading-snug">{message}</p>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss"
                className="-mr-1 shrink-0 cursor-pointer rounded p-0.5 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
                <X size={16} aria-hidden="true" />
            </button>
        </div>
    );
}
