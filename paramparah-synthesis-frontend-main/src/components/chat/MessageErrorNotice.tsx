import { AlertCircle, RotateCcw, Square } from 'lucide-react';
import type { MessageError } from '../../types';
import { isStoppedByUser } from '../../utils/chatErrors';

interface MessageErrorNoticeProps {
    error: MessageError;
    // Omit to render the notice without a Retry button (read-only views, or pages that can't resend).
    onRetry?: () => void;
    retryDisabled?: boolean;
}

// Rendered under an AI message whose generation failed. `error.message` is a fixed,
// user-safe string from the backend (or utils/chatErrors) — shown as-is, never exception text.
//
// "Stopped by user" is not an error: it's a terminal state the user chose, so it gets a quiet
// neutral label under the partial text instead of the red alert box.
const MessageErrorNotice = ({ error, onRetry, retryDisabled = false }: MessageErrorNoticeProps) => {
    const canRetry = !!onRetry && error.retryable;

    if (isStoppedByUser(error)) {
        return (
            <div role="status" className="mt-3 flex flex-wrap items-center gap-2 animate-in fade-in duration-300">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-default bg-secondary px-2 py-1 text-xs font-medium text-secondary">
                    <Square className="h-3 w-3 fill-current" />
                    Stopped
                </span>
                {canRetry && (
                    <button
                        type="button"
                        onClick={onRetry}
                        disabled={retryDisabled}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-default bg-card px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Regenerate
                    </button>
                )}
            </div>
        );
    }

    return (
        <div
            role="alert"
            className="mt-3 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 animate-in fade-in duration-300 dark:border-red-800 dark:bg-red-900/20"
        >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <div className="min-w-0 flex-1">
                <p className="text-sm text-red-800 wrap-break-word dark:text-red-200">{error.message}</p>
                {error.partial && (
                    <p className="mt-0.5 text-xs text-red-700/80 dark:text-red-300/80">The answer above is incomplete.</p>
                )}
                {canRetry && (
                    <button
                        type="button"
                        onClick={onRetry}
                        disabled={retryDisabled}
                        className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-red-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retry
                    </button>
                )}
            </div>
        </div>
    );
};

export default MessageErrorNotice;
