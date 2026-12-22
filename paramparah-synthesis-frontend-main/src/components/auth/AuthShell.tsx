// The frame of the login page. On a large screen: a dark brand panel on the left (the "CogitX Synthesis" mark, what Synthesis
// does, in three cards) and the sign-in form on the right with the theme switch; on a phone: the mark above the form. The
// panel is dark in both themes, in the slate of the application's own palette. CogitX is the logo, Synthesis the product.
import type { ReactNode } from 'react';
import { BarChart3, LayoutDashboard, MessageSquare, Sparkles, type LucideIcon } from 'lucide-react';
import BrandLogo from '../ui/BrandLogo';
import cogitxLogoLight from '/cogitx-log-dark.svg'; // the light-coloured logo, for the dark panel
import ThemeToggleButton from './ThemeToggleButton';

const POINTS: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: MessageSquare, title: 'Ask in plain English', text: 'Questions about your data, answered in seconds.' },
    { icon: BarChart3, title: 'See it as a chart or a table', text: 'Every answer comes with the numbers behind it.' },
    { icon: LayoutDashboard, title: 'Keep what matters on a dashboard', text: 'Pin an answer and it stays one click away.' },
];

export default function AuthShell({ children }: { children: ReactNode }) {
    return (
        <div className="flex min-h-screen bg-primary text-primary">
            <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#333347] via-[#1E1F29] to-[#14141C] p-12 lg:flex lg:w-1/2">
                {/* soft light behind the copy, as depth */}
                <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
                <div className="pointer-events-none absolute -bottom-32 -right-32 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl" aria-hidden="true" />

                <div className="relative z-10 flex items-center gap-3">
                    <img src={cogitxLogoLight} alt="CogitX" className="h-9 w-auto" />
                    <span className="text-2xl font-bold tracking-tight text-white">Synthesis</span>
                </div>

                <div className="relative z-10 max-w-lg space-y-8">
                    <div className="space-y-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-slate-200">
                            <Sparkles size={13} aria-hidden="true" />
                            Conversational analytics
                        </span>
                        <h1 className="text-3xl font-bold leading-tight text-white">Unlock actionable insights from your data.</h1>
                        <p className="text-sm leading-relaxed text-slate-400">
                            Synthesis answers questions about your business in plain English, with the numbers behind every answer, ready to pin on a dashboard.
                        </p>
                    </div>

                    <ul className="space-y-3 pt-2">
                        {POINTS.map(({ icon: Icon, title, text }) => (
                            <li key={title} className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3 backdrop-blur-sm">
                                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-slate-100">
                                    <Icon size={16} aria-hidden="true" />
                                </span>
                                <div>
                                    <p className="text-xs font-semibold text-white">{title}</p>
                                    <p className="text-[11px] text-slate-400">{text}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>

                <p className="relative z-10 text-xs text-slate-500">&copy; {new Date().getFullYear()} CogitX Inc. All rights reserved.</p>
            </aside>

            <main className="relative flex flex-1 flex-col justify-between overflow-y-auto p-6 sm:p-12">
                <div className="flex items-center justify-end">
                    <ThemeToggleButton />
                </div>

                <div className="mx-auto my-auto w-full max-w-md py-8">
                    {/* the mark, when there is no brand panel */}
                    <div className="mb-6 flex items-center gap-2.5 lg:hidden">
                        <BrandLogo className="h-7 w-auto" />
                        <span className="text-xl font-bold tracking-tight text-primary">Synthesis</span>
                    </div>
                    {children}
                </div>

                <p className="text-center text-xs text-secondary">Protected by enterprise access control</p>
            </main>
        </div>
    );
}
