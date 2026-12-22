// Email and password sign-in: for guests, the people added by a superadmin. There is no sign-up and no forgot-password
// here on purpose: access is given by an administrator, and so is a new password.
import { useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, Mail } from 'lucide-react';
import PasswordField from './PasswordField';

interface PasswordFormProps {
    busy: boolean;
    // Another sign-in is in progress.
    disabled: boolean;
    onSubmit: (email: string, password: string) => void;
}

export default function PasswordForm({ busy, disabled, onSubmit }: PasswordFormProps) {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const locked = busy || disabled;

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (locked || !email.trim() || !password) return;
        onSubmit(email.trim(), password);
    };

    return (
        <form className="space-y-4" onSubmit={submit}>
            <div>
                <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-secondary">Email address</label>
                <div className="relative">
                    <Mail size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
                    <input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        disabled={locked}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="you@company.com"
                        spellCheck={false}
                        autoCapitalize="none"
                        className="w-full rounded-xl border border-default bg-input py-2.5 pl-10 pr-3.5 text-sm text-primary placeholder:text-secondary transition-shadow focus:border-transparent focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500 disabled:opacity-60"
                    />
                </div>
            </div>
            <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" placeholder="Your password" required disabled={locked} large />
            <button
                type="submit"
                disabled={locked}
                className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-btn-black px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-btn-black-hover hover:shadow-md focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500 focus:ring-offset-2 focus:ring-offset-primary active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
                {busy ? (
                    <>
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                        Signing in...
                    </>
                ) : (
                    <>
                        Sign in
                        <ArrowRight size={16} aria-hidden="true" />
                    </>
                )}
            </button>
        </form>
    );
}
