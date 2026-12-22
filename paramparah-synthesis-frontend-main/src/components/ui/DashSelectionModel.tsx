// src/components/ui/DashSelectionModel.tsx
//
// "Pin to a dashboard": choose where an answer goes (or make a dashboard for it). It loads the user's dashboards itself,
// says how full each is, and tells the truth about the outcome: pinned, already there, or why not.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Check, Loader2, Plus, X } from 'lucide-react';
import { useToast } from './ToastProvider';
import { useDashboardStore } from '../../store/dashboardStore';
import { DashboardApiError } from '../../types/dashboard';
import type { PeriodMode, TimePeriodView } from '../../types/period';
import { periodLine } from '../../utils/period';

const LAST_DASHBOARD_KEY = 'cogitx-last-dashboard';
const readLast = (): string | null => { try { return localStorage.getItem(LAST_DASHBOARD_KEY); } catch { return null; } };

interface DashSelectionModelProps {
    isOpen: boolean;
    onClose: () => void;
    // The answer to pin and the title its tile starts with.
    messageId: string;
    title: string;
    // The period the answer is for, when it has one: the tile can keep moving with the date or stay on these dates.
    period?: TimePeriodView;
}

/** What a pinned tile does with the answer's period. Only a period that moves with the date has a choice to make. */
function PinPeriod({ period, mode, onMode, disabled }: { period: TimePeriodView; mode: PeriodMode; onMode: (mode: PeriodMode) => void; disabled: boolean }) {
    const movable = period.status === 'bound' && period.periods.some((p) => p.can_roll);
    return (
        <div className="mb-4 rounded-lg border border-default bg-secondary p-3 text-sm">
            <p className="text-xs font-medium text-secondary">Period of this answer</p>
            <p className="mt-0.5 font-medium text-primary">{periodLine(period)}</p>
            {movable ? (
                <div role="radiogroup" aria-label="What the tile does with this period" className="mt-2 space-y-1.5">
                    {([
                        ['rolling', 'Keep it moving', "The tile uses today's date every time it refreshes."],
                        ['fixed', 'Fix these dates', 'The tile always shows exactly these dates.'],
                    ] as const).map(([value, label, hint]) => (
                        <label key={value} className="flex cursor-pointer items-start gap-2">
                            <input type="radio" name="pin-period-mode" value={value} checked={mode === value} disabled={disabled} onChange={() => onMode(value)} className="mt-1" />
                            <span><span className="block text-primary">{label}</span><span className="block text-xs text-secondary">{hint}</span></span>
                        </label>
                    ))}
                </div>
            ) : (
                <p className="mt-1 text-xs text-secondary">
                    {period.status === 'bound'
                        ? 'These are fixed dates, so the tile always shows them.'
                        : "The dates are written into this answer's query, so the tile cannot move them forward: it keeps showing these dates."}
                </p>
            )}
        </div>
    );
}

function PinDialog({ onClose, messageId, title, period }: Omit<DashSelectionModelProps, 'isOpen'>) {
    const { toast } = useToast();
    const navigate = useNavigate();
    const dashboards = useDashboardStore((s) => s.dashboards);
    const status = useDashboardStore((s) => s.dashboardsStatus);
    const maxTiles = useDashboardStore((s) => s.maxTiles);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);
    const [newName, setNewName] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // A period that moves with the date keeps moving on the tile unless the user fixes the dates.
    const [periodMode, setPeriodMode] = useState<PeriodMode>('rolling');

    // The list is reloaded each time the dialog opens, so the counts are true (what is cached shows meanwhile).
    useEffect(() => { void useDashboardStore.getState().fetchDashboards(); }, []);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [busy, onClose]);

    // Preselect the dashboard opened last, else the first.
    useEffect(() => {
        if (selectedId || dashboards.length === 0) return;
        setSelectedId((dashboards.find((d) => d.dashboard_id === readLast()) ?? dashboards[0]).dashboard_id);
    }, [dashboards, selectedId]);

    const loading = status === 'idle' || (status === 'loading' && dashboards.length === 0);
    const noDashboards = !loading && dashboards.length === 0;
    const makingNew = creating || noDashboards;

    const pinTo = async (dashboardId: string, name: string) => {
        const mode = period?.status === 'bound' && period.periods.some((p) => p.can_roll) ? periodMode : undefined;
        const { already_pinned } = await useDashboardStore.getState().pinVisual(dashboardId, messageId, title, mode);
        const open = { label: 'View dashboard', onClick: () => navigate(`/dashboard/${dashboardId}`) };
        if (already_pinned) toast.info(`This answer is already on "${name}".`, { action: open });
        else toast.success(`Pinned to "${name}".`, { action: open });
        onClose();
    };

    const fail = (e: unknown) => {
        setError(e instanceof Error && e.message ? e.message : "Couldn't pin this answer. Please try again.");
        // A full dashboard: the counts on screen are old; load them again.
        if (e instanceof DashboardApiError && e.code === 'dashboard_full') void useDashboardStore.getState().fetchDashboards();
    };

    const submit = async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            if (makingNew) {
                const name = newName.trim();
                if (!name) return;
                const id = await useDashboardStore.getState().createDashboard(name);
                setSelectedId(id);
                setCreating(false);
                await pinTo(id, name);
            } else if (selectedId) {
                const name = dashboards.find((d) => d.dashboard_id === selectedId)?.dashboard_name ?? 'the dashboard';
                await pinTo(selectedId, name);
            }
        } catch (e) {
            fail(e);
        } finally {
            setBusy(false);
        }
    };

    const canSubmit = !busy && !loading && (makingNew ? newName.trim().length > 0 : !!selectedId);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
            <div role="dialog" aria-modal="true" aria-labelledby="pin-dialog-title" className="relative flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl border border-default bg-card shadow-xl">
                <div className="flex items-start justify-between gap-3 px-6 pt-6">
                    <div className="min-w-0">
                        <h2 id="pin-dialog-title" className="text-base font-semibold text-primary">Pin to a dashboard</h2>
                        <p className="mt-1 truncate text-sm text-secondary" title={title}>{title}</p>
                    </div>
                    <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="cursor-pointer rounded-md p-1 text-secondary hover:bg-hover hover:text-fg-primary">
                        <X size={16} />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                    {period && <PinPeriod period={period} mode={periodMode} onMode={setPeriodMode} disabled={busy} />}
                    {loading && <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-secondary" aria-label="Loading dashboards" /></div>}

                    {!loading && !makingNew && (
                        <div role="radiogroup" aria-label="Dashboards" className="space-y-2">
                            {dashboards.map((d) => {
                                const selected = d.dashboard_id === selectedId;
                                const full = maxTiles !== null && d.visuals_present >= maxTiles;
                                return (
                                    <button
                                        key={d.dashboard_id}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        onClick={() => { setSelectedId(d.dashboard_id); setError(null); }}
                                        className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${selected ? 'border-cogitx-purple-500 bg-hover' : 'border-default hover:bg-hover'}`}
                                    >
                                        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-cogitx-purple-500 bg-cogitx-purple-500 text-white' : 'border-edge-3'}`}>
                                            {selected && <Check size={10} aria-hidden="true" />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium text-primary">{d.dashboard_name}</span>
                                            <span className="block text-xs text-secondary">
                                                {maxTiles !== null ? `${d.visuals_present} of ${maxTiles} tiles` : `${d.visuals_present} ${d.visuals_present === 1 ? 'tile' : 'tiles'}`}
                                            </span>
                                        </span>
                                        {full && <span className="shrink-0 rounded-full border border-default px-2 py-0.5 text-[11px] font-medium text-secondary">Full</span>}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {!loading && makingNew && (
                        <div>
                            <label htmlFor="pin-new-dashboard" className="mb-1.5 block text-sm text-secondary">
                                {noDashboards ? 'You have no dashboards yet. Name your first one:' : 'Name of the new dashboard'}
                            </label>
                            <input
                                id="pin-new-dashboard"
                                autoFocus
                                value={newName}
                                maxLength={255}
                                disabled={busy}
                                onChange={(e) => setNewName(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter' && canSubmit) void submit(); }}
                                placeholder="e.g. Weekly sales"
                                className="w-full rounded-lg border border-default bg-input px-3 py-2 text-sm text-primary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                            />
                        </div>
                    )}

                    {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-default px-6 py-4">
                    {!loading && !noDashboards ? (
                        <button type="button" onClick={() => { setCreating((v) => !v); setError(null); }} disabled={busy} className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-secondary hover:text-fg-primary">
                            {creating ? 'Back to my dashboards' : <><Plus size={14} aria-hidden="true" /> New dashboard</>}
                        </button>
                    ) : <span />}
                    <div className="flex gap-2">
                        <button type="button" onClick={onClose} disabled={busy} className="cursor-pointer rounded-lg border border-default px-4 py-2 text-sm text-primary hover:bg-hover">Cancel</button>
                        <button
                            type="button"
                            onClick={() => void submit()}
                            disabled={!canSubmit}
                            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-4 py-2 text-sm font-medium text-white hover:bg-btn-black-hover disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                            {makingNew ? 'Create and pin' : 'Pin here'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function DashSelectionModel({ isOpen, ...rest }: DashSelectionModelProps) {
    return isOpen ? createPortal(<PinDialog {...rest} />, document.body) : null;
}
