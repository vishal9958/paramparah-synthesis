// "Share these credentials": the email and the password a superadmin just set, each with a Copy button, and one button
// that copies a ready-to-send message. The password is shown once: the backend never returns it again.
import { KeyRound } from 'lucide-react';
import CopyButton from './CopyButton';
import { credentialsMessage } from './accountView';

interface CredentialsPanelProps {
    email: string;
    password: string;
    // Where the guest signs in (the app's own address).
    origin: string;
    // A reset, rather than a new guest.
    reset?: boolean;
}

const Field = ({ label, value, copyLabel, mono }: { label: string; value: string; copyLabel: string; mono?: boolean }) => (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-default bg-secondary px-3 py-2.5">
        <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-secondary">{label}</div>
            <div className={`select-all break-all text-sm text-primary ${mono ? 'font-mono' : ''}`} data-testid={`credential-${label.toLowerCase()}`}>{value}</div>
        </div>
        <CopyButton text={value} label={copyLabel} />
    </div>
);

export default function CredentialsPanel({ email, password, origin, reset }: CredentialsPanelProps) {
    return (
        <div>
            <div className="mb-4 flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hover text-primary"><KeyRound size={18} aria-hidden="true" /></span>
                <div>
                    <h2 id="guest-dialog-title" className="text-base font-semibold text-primary">Share these credentials</h2>
                    <p className="mt-0.5 text-sm text-secondary">
                        {reset ? 'The new password works now; the old one has stopped.' : 'They can sign in with these now.'}{' '}
                        <strong className="font-semibold text-primary">The password is shown only once</strong>, so copy it before you close this.
                    </p>
                </div>
            </div>
            <div className="space-y-2">
                <Field label="Email" value={email} copyLabel="Copy email" />
                <Field label="Password" value={password} copyLabel="Copy password" mono />
            </div>
            <div className="mt-3">
                <CopyButton text={credentialsMessage(email, password, origin)} label="Copy all as a message" idleText="Copy as a message" className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-default px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-hover" />
                <p className="mt-1.5 text-xs text-secondary">The message has the sign-in address, the email and the password.</p>
            </div>
        </div>
    );
}
