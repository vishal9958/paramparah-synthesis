// What the page shows when there is no board to draw: no dashboards yet, nothing pinned yet, a failed load, a dashboard
// that is gone. Each says what happened and what to do next. The two empty ones are the first thing a new user sees, so
// they show what a board looks like (a faint sketch of one) and the three steps that fill it.
import type { ReactNode } from 'react';
import { AlertCircle, LayoutDashboard, MessageSquare, Pin, Plus, RefreshCw } from 'lucide-react';

const PRIMARY = 'inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-btn-black-hover';
const SECONDARY = 'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-default px-5 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-hover';

// ── a faint sketch of a board ─────────────────────────────────────────────────────────────────────────────────────

function Bar({ className }: { className: string }) {
    return <div className={`rounded-full bg-hover ${className}`} />;
}

function GhostTile({ className = '', dashed, children }: { className?: string; dashed: boolean; children: ReactNode }) {
    return (
        <div className={`rounded-xl border bg-card p-3 ${dashed ? 'border-dashed border-edge-3' : 'border-default'} ${className}`}>{children}</div>
    );
}

/** The shapes of a real board (a figure, a trend, a ranking, a ring), drawn as outlines. It fades out towards the bottom. */
function GhostBoard({ dashed = false }: { dashed?: boolean }) {
    return (
        <div
            aria-hidden="true"
            className="grid w-full max-w-xl grid-cols-4 gap-3"
            style={{ gridAutoRows: '4.25rem', maskImage: 'linear-gradient(to bottom, #000 40%, transparent)', WebkitMaskImage: 'linear-gradient(to bottom, #000 40%, transparent)' }}
        >
            <GhostTile dashed={dashed}>
                <Bar className="h-2 w-10" />
                <Bar className="mt-3 h-5 w-16" />
            </GhostTile>
            <GhostTile dashed={dashed} className="col-span-2 row-span-2">
                <Bar className="h-2 w-16" />
                <svg viewBox="0 0 200 70" className="mt-3 h-[4.5rem] w-full" preserveAspectRatio="none">
                    <polyline points="0,55 30,38 60,42 90,20 120,30 150,12 200,24" fill="none" stroke="var(--border-color)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
                </svg>
            </GhostTile>
            <GhostTile dashed={dashed}>
                <Bar className="h-2 w-12" />
                <Bar className="mt-3 h-5 w-12" />
            </GhostTile>
            <GhostTile dashed={dashed}>
                <div className="flex h-full items-center justify-center">
                    <div className="h-9 w-9 rounded-full border-[6px] border-edge-3" />
                </div>
            </GhostTile>
            <GhostTile dashed={dashed} className="col-span-2">
                <div className="space-y-2.5">
                    <Bar className="h-2 w-4/5" />
                    <Bar className="h-2 w-3/5" />
                    <Bar className="h-2 w-2/5" />
                </div>
            </GhostTile>
        </div>
    );
}

// ── the three steps that fill a board ─────────────────────────────────────────────────────────────────────────────────

const STEPS = [
    { icon: MessageSquare, title: 'Ask in chat', text: 'Ask a question about your data and get an answer.' },
    { icon: Pin, title: 'Pin the answer', text: 'Click the pin icon under it and pick a dashboard.' },
    { icon: RefreshCw, title: 'Keep it fresh', text: 'Refresh a tile, or the whole board, whenever you like.' },
];

function Steps() {
    return (
        <ol className="grid w-full max-w-2xl gap-3 text-left sm:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="flex gap-3 rounded-xl border border-default bg-card p-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-hover text-primary">
                        <Icon size={18} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                        <div className="text-sm font-semibold text-primary"><span className="mr-1.5 text-secondary">{i + 1}.</span>{title}</div>
                        <p className="mt-0.5 text-xs leading-relaxed text-secondary">{text}</p>
                    </div>
                </li>
            ))}
        </ol>
    );
}

function Hero({ title, children, actions, dashed = false }: { title: string; children: ReactNode; actions: ReactNode; dashed?: boolean }) {
    return (
        <div className="mx-auto flex max-w-2xl flex-col items-center px-2 py-8 text-center sm:py-12">
            <GhostBoard dashed={dashed} />
            <div className="-mt-6 flex flex-col items-center">
                <h2 className="text-xl font-semibold tracking-tight text-primary sm:text-2xl">{title}</h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-secondary">{children}</p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{actions}</div>
            </div>
            <div className="mt-10 w-full"><Steps /></div>
        </div>
    );
}

// ── the states ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The user has no dashboard at all. */
export function NoDashboards({ onCreate }: { onCreate: () => void }) {
    return (
        <Hero
            title="Your answers, on one board"
            actions={<button type="button" onClick={onCreate} className={PRIMARY}><Plus size={16} aria-hidden="true" /> Create your first dashboard</button>}
        >
            A dashboard keeps the answers you care about in one place: figures, trends and rankings that you arrange and refresh,
            without asking the question again.
        </Hero>
    );
}

/** The dashboard exists and has nothing pinned to it yet. */
export function NoTiles({ name, onChat }: { name: string; onChat: () => void }) {
    return (
        <Hero
            dashed
            title={`${name} is empty`}
            actions={<button type="button" onClick={onChat} className={PRIMARY}><MessageSquare size={16} aria-hidden="true" /> Ask a question</button>}
        >
            Pin an answer from chat and it appears here as a tile. Figures become big numbers, trends become small charts, and
            you can drag them into the order you want.
        </Hero>
    );
}

function Panel({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
    return (
        <div className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-hover text-secondary">{icon}</div>
            <h2 className="text-lg font-semibold text-primary">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-secondary">{children}</p>
            {action && <div className="mt-6">{action}</div>}
        </div>
    );
}

export function BoardError({ message, onRetry }: { message: string; onRetry: () => void }) {
    return (
        <Panel
            icon={<AlertCircle size={26} className="text-red-500" />}
            title="This dashboard didn't load"
            action={<button type="button" onClick={onRetry} className={PRIMARY}><RefreshCw size={16} aria-hidden="true" /> Try again</button>}
        >
            {message}
        </Panel>
    );
}

export function MissingDashboard({ onBack }: { onBack: () => void }) {
    return (
        <Panel
            icon={<LayoutDashboard size={26} />}
            title="That dashboard isn't here"
            action={<button type="button" onClick={onBack} className={SECONDARY}>Show my dashboards</button>}
        >
            It may have been deleted. Your other dashboards are one click away.
        </Panel>
    );
}
