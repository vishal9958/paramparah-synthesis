// A signed-in user with a password (a guest) changing it. The modal convention of the app: portalled to <body>, Escape and
// the backdrop close it, and the form only exists while it is open so it always starts empty.
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import { changeOwnPassword } from '../../services/userAccessService';
import { useToast } from '../ui/ToastProvider';
import PasswordField from './PasswordField';
import { newPasswordProblem } from './passwordRules';

interface ChangePasswordDialogProps {
    open: boolean;
    onClose: () => void;
}

function ChangePasswordForm({ onClose }: Omit<ChangePasswordDialogProps, 'open'>) {
    const { toast } = useToast();
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [busy, onClose]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !current) return;
        const problem = newPasswordProblem(current, next, confirm);
        if (problem) {
            setError(problem);
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await changeOwnPassword(current, next);
            toast.success('Your password has been changed.');
            onClose();
        } catch (e) {
            setError(e instanceof Error && e.message ? e.message : "Couldn't change your password. Please try again.");
            setBusy(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
            <form
                role="dialog"
                aria-modal="true"
                aria-labelledby="change-password-title"
                onSubmit={submit}
                className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-default bg-card p-6 shadow-xl"
            >
                <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                        <h2 id="change-password-title" className="text-base font-semibold text-primary">Change password</h2>
                        <p className="mt-1 text-sm text-secondary">You stay signed in on this device.</p>
                    </div>
                    <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="cursor-pointer rounded-md p-1 text-secondary hover:bg-hover hover:text-fg-primary">
                        <X size={16} />
                    </button>
                </div>

                <div className="space-y-4">
                    <PasswordField id="current-password" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" disabled={busy} required autoFocus />
                    <PasswordField id="new-password" label="New password" value={next} onChange={setNext} autoComplete="new-password" disabled={busy} required hint="At least 8 characters." />
                    <PasswordField id="confirm-password" label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" disabled={busy} required />
                </div>

                {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

                <div className="mt-5 flex justify-end gap-2">
                    <button type="button" onClick={onClose} disabled={busy} className="cursor-pointer rounded-lg border border-default px-4 py-2 text-sm text-primary hover:bg-hover">Cancel</button>
                    <button
                        type="submit"
                        disabled={busy || !current || !next || !confirm}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-4 py-2 text-sm font-medium text-white hover:bg-btn-black-hover disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                        Change password
                    </button>
                </div>
            </form>
        </div>
    );
}

export default function ChangePasswordDialog({ open, ...rest }: ChangePasswordDialogProps) {
    return open ? createPortal(<ChangePasswordForm {...rest} />, document.body) : null;
}
