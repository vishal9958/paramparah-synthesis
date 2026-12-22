// A password input with a show / hide button, used by the login page and by every dialog that asks for a password.
import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

interface PasswordFieldProps {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    autoComplete: 'current-password' | 'new-password' | 'off';
    placeholder?: string;
    disabled?: boolean;
    required?: boolean;
    autoFocus?: boolean;
    // Small text under the field.
    hint?: string;
    // The login page's look: a lock inside the field, rounder corners.
    large?: boolean;
}

export default function PasswordField({ id, label, value, onChange, autoComplete, placeholder, disabled, required, autoFocus, hint, large }: PasswordFieldProps) {
    const [shown, setShown] = useState(false);
    const size = large ? 'rounded-xl py-2.5 pl-10 pr-10 text-sm' : 'rounded-lg px-3 py-2 text-sm';
    return (
        <div>
            <label htmlFor={id} className={`mb-1.5 block font-medium text-secondary ${large ? 'text-xs' : 'text-sm'}`}>{label}</label>
            <div className="relative">
                {large && <Lock size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />}
                <input
                    id={id}
                    name={id}
                    type={shown ? 'text' : 'password'}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    autoComplete={autoComplete}
                    placeholder={placeholder}
                    disabled={disabled}
                    required={required}
                    autoFocus={autoFocus}
                    spellCheck={false}
                    autoCapitalize="none"
                    className={`w-full border border-default bg-input text-primary placeholder:text-secondary focus:border-transparent focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500 transition-shadow disabled:opacity-60 ${large ? '' : 'pr-11'} ${size}`}
                />
                <button
                    type="button"
                    onClick={() => setShown((value) => !value)}
                    aria-label={shown ? 'Hide password' : 'Show password'}
                    aria-pressed={shown}
                    disabled={disabled}
                    className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-xl text-secondary hover:text-fg-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-cogitx-purple-500 disabled:cursor-not-allowed"
                >
                    {shown ? <EyeOff size={large ? 15 : 18} aria-hidden="true" /> : <Eye size={large ? 15 : 18} aria-hidden="true" />}
                </button>
            </div>
            {hint && <p className="mt-1.5 text-xs text-secondary">{hint}</p>}
        </div>
    );
}
