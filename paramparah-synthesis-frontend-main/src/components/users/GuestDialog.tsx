// Adds a guest, or gives one a new password. The same two steps either way: the form (an email for a new guest, and a
// password, or none to have one generated), then the credentials to share. The modal convention of the app: portalled to
// <body>, Escape and the backdrop close it while it is a form; once the password is on screen only "Done" closes it, so
// the one time it is shown is not lost to a stray click.
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import PasswordField from '../auth/PasswordField';
import { useUserAccessStore } from '../../store/userAccessStore';
import type { Account, GuestCredentials } from '../../types/userAccess';
import { displayName } from './accountView';
import CredentialsPanel from './CredentialsPanel';

export type GuestDialogTarget = { mode: 'add' } | { mode: 'reset'; account: Account };

interface GuestDialogProps {
    // null = closed
    target: GuestDialogTarget | null;
    onClose: () => void;
    // Called once the guest exists / the password changed, before the credentials are shown.
    onDone?: (credentials: GuestCredentials, mode: 'add' | 'reset') => void;
}

function GuestForm({ target, onClose, onDone }: { target: GuestDialogTarget } & Pick<GuestDialogProps, 'onClose' | 'onDone'>) {
    const addGuest = useUserAccessStore((s) => s.addGuest);
    const resetPassword = useUserAccessStore((s) => s.resetPassword);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [credentials, setCredentials] = useState<GuestCredentials | null>(null);

    const closable = !busy && !credentials;
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && closable) onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [closable, onClose]);

    const adding = target.mode === 'add';
    const canSubmit = !busy && (!adding || email.trim().length > 0);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!canSubmit) return;
        setBusy(true);
        setError(null);
        try {
            const result = target.mode === 'add'
                ? await addGuest(email.trim(), password.trim() || undefined)
                : await resetPassword(target.account.id, password.trim() || undefined);
            setCredentials(result);
            onDone?.(result, target.mode);
        } catch (e) {
            setError(e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={closable ? onClose : undefined} />
            <div role="dialog" aria-modal="true" aria-labelledby="guest-dialog-title" className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-default bg-card p-6 shadow-xl">
                {credentials ? (
                    <>
                        <CredentialsPanel
                            email={credentials.account.email}
                            password={credentials.password}
                            origin={window.location.origin}
                            reset={target.mode === 'reset'}
                        />
                        <div className="mt-5 flex justify-end">
                            <button type="button" onClick={onClose} autoFocus className="cursor-pointer rounded-lg bg-btn-black px-5 py-2 text-sm font-medium text-white hover:bg-btn-black-hover">
                                Done
                            </button>
                        </div>
                    </>
                ) : (
                    <form onSubmit={submit}>
                        <div className="mb-4 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h2 id="guest-dialog-title" className="text-base font-semibold text-primary">
                                    {adding ? 'Add a guest' : 'Set a new password'}
                                </h2>
                                <p className="mt-1 text-sm text-secondary">
                                    {adding
                                        ? 'They sign in with this email and the password you share. They can change the password themselves in Settings.'
                                        : `For ${displayName(target.account)}. Their current password stops working and they are signed out.`}
                                </p>
                            </div>
                            <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="cursor-pointer rounded-md p-1 text-secondary hover:bg-hover hover:text-fg-primary">
                                <X size={16} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            {adding && (
                                <div>
                                    <label htmlFor="guest-email" className="mb-1.5 block text-sm font-medium text-secondary">Email address</label>
                                    <input
                                        id="guest-email"
                                        type="email"
                                        value={email}
                                        onChange={(event) => setEmail(event.target.value)}
                                        required
                                        autoFocus
                                        autoComplete="off"
                                        spellCheck={false}
                                        autoCapitalize="none"
                                        disabled={busy}
                                        placeholder="name@company.com"
                                        className="w-full rounded-lg border border-default bg-input px-3 py-2 text-sm text-primary placeholder:text-secondary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500 disabled:opacity-60"
                                    />
                                </div>
                            )}
                            <PasswordField
                                id="guest-password"
                                label="Password (optional)"
                                value={password}
                                onChange={setPassword}
                                autoComplete="new-password"
                                placeholder="Leave empty to generate one"
                                disabled={busy}
                                autoFocus={!adding}
                                hint="At least 8 characters. A generated password is the safer choice."
                            />
                        </div>

                        {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

                        <div className="mt-5 flex justify-end gap-2">
                            <button type="button" onClick={onClose} disabled={busy} className="cursor-pointer rounded-lg border border-default px-4 py-2 text-sm text-primary hover:bg-hover">Cancel</button>
                            <button
                                type="submit"
                                disabled={!canSubmit}
                                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-4 py-2 text-sm font-medium text-white hover:bg-btn-black-hover disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                                {adding ? 'Add guest' : 'Set password'}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}

export default function GuestDialog({ target, ...rest }: GuestDialogProps) {
    // Keyed by what it is for, so each opening starts with an empty form.
    return target ? createPortal(<GuestForm key={target.mode === 'add' ? 'add' : target.account.id} target={target} {...rest} />, document.body) : null;
}
