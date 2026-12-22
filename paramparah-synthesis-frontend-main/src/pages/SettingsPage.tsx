// src/pages/SettingsPage.tsx
//
// The user's preferences. They are saved to the account as they are chosen (store/preferencesStore.ts), so they
// follow the user to another browser; there is no Save button.

import React from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import ChangePasswordDialog from '../components/auth/ChangePasswordDialog';
import PageHeader from '../components/layout/PageHeader';
import withChatLayout, { type WithChatLayoutProps } from '../components/layout/ChatLayout';
import { useTheme } from '../components/ThemeProvider';
import { useToast } from '../components/ui/ToastProvider';
import { abbreviateNumber } from '../components/charts/chart.utils';
import { useAuthStore } from '../store/authStore';
import { usePreferencesStore, type AnswerView, type ThemeChoice } from '../store/preferencesStore';
import type { NumberFormat } from '../utils/numberFormat';

interface Option<T extends string> {
    value: T;
    label: string;
}

const THEME_OPTIONS: Option<ThemeChoice>[] = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'system', label: 'System' },
];

const VIEW_OPTIONS: Option<AnswerView>[] = [
    { value: 'visual', label: 'Visual' },
    { value: 'table', label: 'Table' },
];

// One number written both ways, so the choice shows what it does.
const EXAMPLE = 30268175156;
const FORMAT_OPTIONS: Option<NumberFormat>[] = [
    { value: 'indian', label: `Indian  ·  ${abbreviateNumber(EXAMPLE, '₹', '', true)}` },
    { value: 'international', label: `International  ·  ${abbreviateNumber(EXAMPLE, '₹', '', false)}` },
];

function Segmented<T extends string>({ label, value, options, onChange }: {
    label: string;
    value: T | undefined;
    options: Option<T>[];
    onChange: (value: T) => void;
}) {
    return (
        <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-lg border border-default bg-secondary p-0.5">
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onChange(option.value)}
                        className={`cursor-pointer whitespace-pre rounded-md px-3 py-1.5 text-sm font-medium transition-all
                            ${selected ? 'bg-card text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

const Row = ({ title, description, children }: { title: string; description: string; children: React.ReactNode }) => (
    // Beside its description when the card is wide enough for both, under it otherwise (a control can be long).
    <div className="flex flex-col gap-3 py-4 @xl:flex-row @xl:items-center @xl:justify-between">
        <div className="min-w-0 @xl:max-w-md">
            <h3 className="text-sm font-semibold text-primary">{title}</h3>
            <p className="mt-0.5 text-xs text-secondary">{description}</p>
        </div>
        <div className="shrink-0">{children}</div>
    </div>
);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="@container rounded-xl border border-default bg-card px-5 py-2">
        <h2 className="pt-3 text-[11px] font-semibold uppercase tracking-wide text-secondary">{title}</h2>
        <div className="divide-y divide-edge-3">{children}</div>
    </section>
);

const SettingsPage: React.FC<WithChatLayoutProps> = ({ onToggleSidebar }) => {
    const user = useAuthStore((s) => s.user);
    const prefs = usePreferencesStore((s) => s.prefs);
    const setPreference = usePreferencesStore((s) => s.setPreference);
    const { theme } = useTheme();
    const { toast } = useToast();
    const [changingPassword, setChangingPassword] = React.useState(false);

    // Applied at once; if the account cannot be reached the old value comes back and the user is told.
    const choose = async <K extends keyof typeof prefs>(key: K, value: (typeof prefs)[K]) => {
        const saved = await setPreference(key, value);
        if (!saved) toast.error("Couldn't save your preference. Please try again.");
    };

    return (
        <main className="flex h-full flex-1 flex-col overflow-hidden bg-primary">
            <PageHeader
                onToggleSidebar={onToggleSidebar}
                leftContent={
                    <h1 className="flex items-center gap-2 text-lg font-bold text-primary md:text-2xl">
                        <SettingsIcon className="h-6 w-6 text-cogitx-purple" />
                        Settings
                    </h1>
                }
            />
            <div className="flex-1 overflow-y-auto p-4 scrollbar-cogitx md:p-6">
                <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
                    <Section title="Appearance">
                        <Row title="Theme" description="Light, dark, or follow your device.">
                            <Segmented label="Theme" value={prefs.theme ?? theme} options={THEME_OPTIONS} onChange={(value) => choose('theme', value)} />
                        </Row>
                    </Section>

                    <Section title="Answers">
                        <Row
                            title="Open answers on"
                            description="Which side a new answer card opens on. You can switch any card with its Visual | Table toggle; a question that asks for a table or a chart is still honoured."
                        >
                            <Segmented label="Open answers on" value={prefs.answerView} options={VIEW_OPTIONS} onChange={(value) => choose('answerView', value)} />
                        </Row>
                        <Row
                            title="Large numbers"
                            description="How charts, tables and cards abbreviate large numbers. Text written by the assistant keeps the units it was written in."
                        >
                            <Segmented label="Large numbers" value={prefs.numberFormat} options={FORMAT_OPTIONS} onChange={(value) => choose('numberFormat', value)} />
                        </Row>
                    </Section>

                    <Section title="Account">
                        <Row title="Name" description="Your name as your organisation has it.">
                            <span className="text-sm text-primary">{user?.name || '—'}</span>
                        </Row>
                        <Row title="Email" description="Used to sign in.">
                            <span className="text-sm text-primary">{user?.email || '—'}</span>
                        </Row>
                        <Row title="Role" description="Set by your organisation.">
                            <span className="text-sm capitalize text-primary">{user?.role || '—'}</span>
                        </Row>
                        {/* Only accounts that sign in with a password have one to change; Microsoft accounts do not. */}
                        {user?.has_password && (
                            <Row title="Password" description="You sign in with your email and this password.">
                                <button
                                    type="button"
                                    onClick={() => setChangingPassword(true)}
                                    className="cursor-pointer rounded-lg border border-default px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-hover"
                                >
                                    Change password
                                </button>
                            </Row>
                        )}
                    </Section>

                    <p className="px-1 text-xs text-secondary">Your preferences are saved to your account and follow you to other browsers.</p>
                </div>
            </div>
            <ChangePasswordDialog open={changingPassword} onClose={() => setChangingPassword(false)} />
        </main>
    );
};

// Named, so fast refresh can see the file's export is a component.
const SettingsPageWithLayout = withChatLayout(SettingsPage);

export default SettingsPageWithLayout;
