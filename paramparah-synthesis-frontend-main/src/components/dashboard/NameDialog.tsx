// Asks for a name (a new dashboard, a renamed one). The modal convention of the app: portalled to <body>, a backdrop that
// closes it, Escape closes, and the form only exists while it is open so it always starts fresh.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';

interface NameDialogProps {
    open: boolean;
    title: string;
    label: string;
    initial?: string;
    confirmText: string;
    // Resolves when it worked (the dialog closes); a rejection shows its message and keeps the dialog open.
    onSubmit: (name: string) => Promise<void>;
    onClose: () => void;
}

function NameForm({ title, label, initial = '', confirmText, onSubmit, onClose }: Omit<NameDialogProps, 'open'>) {
    const [value, setValue] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { inputRef.current?.select(); }, []);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [busy, onClose]);

    const name = value.trim();
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!name || busy) return;
        setBusy(true);
        setError(null);
        try {
            await onSubmit(name);
            onClose();
        } catch (e) {
            setError(e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');
            setBusy(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
            <form
                role="dialog"
                aria-modal="true"
                aria-labelledby="name-dialog-title"
                onSubmit={submit}
                className="relative w-full max-w-md rounded-2xl border border-default bg-card p-6 shadow-xl"
            >
                <div className="mb-4 flex items-start justify-between gap-3">
                    <h2 id="name-dialog-title" className="text-base font-semibold text-primary">{title}</h2>
                    <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="cursor-pointer rounded-md p-1 text-secondary hover:bg-hover hover:text-fg-primary">
                        <X size={16} />
                    </button>
                </div>
                <label htmlFor="name-dialog-input" className="mb-1.5 block text-sm text-secondary">{label}</label>
                <input
                    id="name-dialog-input"
                    ref={inputRef}
                    value={value}
                    maxLength={255}
                    onChange={(e) => setValue(e.target.value)}
                    disabled={busy}
                    className="w-full rounded-lg border border-default bg-input px-3 py-2 text-sm text-primary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                />
                {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
                <div className="mt-5 flex justify-end gap-2">
                    <button type="button" onClick={onClose} disabled={busy} className="cursor-pointer rounded-lg border border-default px-4 py-2 text-sm text-primary hover:bg-hover">Cancel</button>
                    <button
                        type="submit"
                        disabled={!name || busy}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-4 py-2 text-sm font-medium text-white hover:bg-btn-black-hover disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                        {confirmText}
                    </button>
                </div>
            </form>
        </div>
    );
}

export default function NameDialog({ open, ...rest }: NameDialogProps) {
    return open ? createPortal(<NameForm {...rest} />, document.body) : null;
}
