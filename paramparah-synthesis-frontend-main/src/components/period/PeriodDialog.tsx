// Changes the period of an answer: a quick pick (this month, last quarter, FY-26 ...) or a custom range, and for a period
// that moves with the date, whether it keeps moving or is fixed to the dates it has now. The dates of every quick pick come
// from the backend (the organisation's calendar); nothing here works out a date. Portalled to <body>, like the app's other
// dialogs, so a tile or a card never clips it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Repeat, RotateCcw, Search, X } from 'lucide-react';
import { usePeriodStore } from '../../store/periodStore';
import type { PeriodEditRequest, PeriodEditResult, PeriodMode, PeriodOptions, TimePeriodView } from '../../types/period';
import { periodLine, primaryPeriod } from '../../utils/period';
import {
    addDays, buildRequest, currentPresetId, filterGroups, initialDraft, pickPreset, pickRange, rangeProblem, resetRequest, rollingChoice,
    type Draft,
} from './periodPicker.model';

type Tab = 'quick' | 'custom';

export interface PeriodDialogBodyProps {
    period: TimePeriodView;
    // What is being changed ("Daily sales"), for the screen reader.
    heading?: string;
    options: PeriodOptions | null;
    optionsStatus: 'idle' | 'loading' | 'ready' | 'error';
    optionsError?: string | null;
    onRetryOptions?: () => void;
    // Resolves ok when it worked (the dialog closes); a refusal carries the sentence to show and keeps the dialog open.
    onApply: (request: PeriodEditRequest) => Promise<PeriodEditResult>;
    onClose: () => void;
}

const TAB_ON = 'bg-card text-primary shadow-sm';
const TAB_OFF = 'text-secondary hover:text-primary';
const INPUT = 'period-date-input w-full rounded-lg border border-default bg-input px-3 py-2 text-sm text-primary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500';

function ModeChoice({ mode, onChange, disabled }: { mode: PeriodMode; onChange: (mode: PeriodMode) => void; disabled: boolean }) {
    const choices: Array<{ value: PeriodMode; title: string; hint: string }> = [
        { value: 'rolling', title: 'Keep it moving', hint: 'Each refresh uses today, so the dates stay current.' },
        { value: 'fixed', title: 'Fix these dates', hint: 'Always shows exactly these dates.' },
    ];
    return (
        <fieldset className="mt-4" disabled={disabled}>
            <legend className="mb-1.5 text-xs font-medium text-secondary">When this is refreshed</legend>
            <div className="grid gap-2 sm:grid-cols-2">
                {choices.map((choice) => (
                    <label
                        key={choice.value}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm ${mode === choice.value ? 'border-cogitx-purple-500 bg-secondary' : 'border-default hover:bg-hover'}`}
                    >
                        <input type="radio" name="period-mode" value={choice.value} checked={mode === choice.value} onChange={() => onChange(choice.value)} className="mt-0.5" />
                        <span className="min-w-0">
                            <span className="block font-medium text-primary">{choice.title}</span>
                            <span className="block text-xs text-secondary">{choice.hint}</span>
                        </span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

export function PeriodDialogBody({ period, heading, options, optionsStatus, optionsError, onRetryOptions, onApply, onClose }: PeriodDialogBodyProps) {
    const primary = primaryPeriod(period);
    const [tab, setTab] = useState<Tab>('quick');
    const [draft, setDraft] = useState<Draft>(() => initialDraft(primary));
    const [query, setQuery] = useState('');
    const [start, setStart] = useState(primary.start ?? '');
    const [end, setEnd] = useState(primary.end ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const dialogRef = useRef<HTMLDivElement>(null);

    useEffect(() => { dialogRef.current?.focus(); }, []);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [busy, onClose]);

    const groups = useMemo(() => filterGroups(options, query), [options, query]);
    const currentId = useMemo(() => currentPresetId(options, primary), [options, primary]);
    const selectedId = draft.selection.kind === 'preset' ? draft.selection.id : null;
    const problem = tab === 'custom' && (start || end) ? rangeProblem(start, end, options) : null;
    const request = tab === 'custom' && draft.selection.kind !== 'range' ? null : buildRequest(draft, primary, options);
    const showMode = tab === 'quick' && rollingChoice(draft, primary, options);
    const maxEnd = options ? addDays(options.today, options.limits.max_future_days) : undefined;

    const choosePreset = (id: string) => { setDraft(pickPreset(options, id)); setError(null); };
    const changeDates = (nextStart: string, nextEnd: string) => {
        setStart(nextStart);
        setEnd(nextEnd);
        setError(null);
        setDraft(nextStart && nextEnd && !rangeProblem(nextStart, nextEnd, options) ? pickRange(nextStart, nextEnd) : initialDraft(primary));
    };
    const changeTab = (next: Tab) => {
        setTab(next);
        setError(null);
        // Each side has its own pick: going back to the quick picks forgets the dates typed and the other way round. The
        // dates the tab opens with are the current ones, which is nothing to apply until they are changed.
        const changed = start !== (primary.start ?? '') || end !== (primary.end ?? '');
        setDraft(next === 'custom' && changed && start && end && !rangeProblem(start, end, options) ? pickRange(start, end) : initialDraft(primary));
    };

    const submit = async (body: PeriodEditRequest | null) => {
        if (!body || busy) return;
        setBusy(true);
        setError(null);
        const result = await onApply(body);
        if (result.ok) onClose();
        else {
            setError(result.error);
            setBusy(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
            <div
                ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="period-dialog-title"
                className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-2xl border border-default bg-card shadow-xl outline-none sm:rounded-2xl"
            >
                <div className="flex items-start justify-between gap-3 px-5 pt-5">
                    <div className="min-w-0">
                        <h2 id="period-dialog-title" className="text-base font-semibold text-primary">Change period</h2>
                        {heading && <p className="mt-0.5 truncate text-xs text-secondary">{heading}</p>}
                    </div>
                    <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="cursor-pointer rounded-md p-1 text-secondary hover:bg-hover hover:text-fg-primary">
                        <X size={16} />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-3 sm:min-h-[26rem]">
                    <div className="rounded-lg bg-secondary px-3 py-2 text-sm">
                        <span className="text-secondary">Now: </span>
                        <span className="font-medium text-primary">{periodLine(period)}</span>
                        {period.edited && <span className="ml-1.5 text-xs text-secondary">(changed from the question)</span>}
                    </div>

                    <div role="tablist" aria-label="How to choose" className="mt-4 flex w-fit items-center rounded-md border border-default bg-secondary p-0.5">
                        {([['quick', 'Quick pick'], ['custom', 'Custom range']] as const).map(([id, label]) => (
                            <button
                                key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => changeTab(id)}
                                className={`cursor-pointer rounded-sm px-3 py-1 text-xs font-medium transition-all ${tab === id ? TAB_ON : TAB_OFF}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    {tab === 'quick' && (
                        <div className="mt-3">
                            {optionsStatus === 'loading' && !options && (
                                <p className="flex items-center gap-2 py-6 text-sm text-secondary"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading the choices…</p>
                            )}
                            {optionsStatus === 'error' && !options && (
                                <div className="py-4 text-sm" role="alert">
                                    <p className="text-red-600 dark:text-red-400">{optionsError || "Couldn't load the choices."}</p>
                                    {onRetryOptions && <button type="button" onClick={onRetryOptions} className="mt-2 cursor-pointer text-xs font-medium text-primary underline underline-offset-2">Try again</button>}
                                    <p className="mt-2 text-xs text-secondary">You can still pick dates on the Custom range tab.</p>
                                </div>
                            )}
                            {options && (
                                <>
                                    <label className="relative block">
                                        <span className="sr-only">Search the choices</span>
                                        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
                                        <input
                                            value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, e.g. FY-26 or March"
                                            className="w-full rounded-lg border border-default bg-input py-2 pl-8 pr-3 text-sm text-primary focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                                        />
                                    </label>
                                    <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-default p-1">
                                        {groups.length === 0 && <p className="px-2.5 py-3 text-sm text-secondary">Nothing matches &ldquo;{query}&rdquo;.</p>}
                                        {groups.map((group) => (
                                            <div key={group.id} role="group" aria-label={group.label}>
                                                <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">{group.label}</div>
                                                {group.items.map((item) => {
                                                    const picked = selectedId === item.id;
                                                    const isNow = selectedId === null && currentId === item.id;
                                                    return (
                                                        <button
                                                            key={item.id} type="button" aria-pressed={picked} onClick={() => choosePreset(item.id)}
                                                            className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-hover ${picked ? 'bg-secondary' : ''}`}
                                                        >
                                                            <span className="min-w-0 flex-1 text-primary">{item.label}</span>
                                                            {item.rolling && <Repeat size={12} className="shrink-0 text-secondary" aria-label="moves with the date" />}
                                                            <span className="shrink-0 text-xs tabular-nums text-secondary">{item.range_text}</span>
                                                            {(picked || isNow) && <Check size={14} className="shrink-0 text-primary" aria-label={picked ? 'selected' : 'current'} />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {tab === 'custom' && (
                        <div className="mt-3">
                            <div className="grid grid-cols-2 gap-3">
                                <label className="block text-xs font-medium text-secondary">
                                    From
                                    <input type="date" value={start} max={end || maxEnd} onChange={(e) => changeDates(e.target.value, end)} className={`${INPUT} mt-1`} />
                                </label>
                                <label className="block text-xs font-medium text-secondary">
                                    To
                                    <input type="date" value={end} min={start || undefined} max={maxEnd} onChange={(e) => changeDates(start, e.target.value)} className={`${INPUT} mt-1`} />
                                </label>
                            </div>
                            <p className="mt-2 text-xs text-secondary">Both dates are included. A custom range always keeps exactly these dates.</p>
                            {problem && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{problem}</p>}
                        </div>
                    )}

                    {showMode && <ModeChoice mode={draft.mode} onChange={(mode) => setDraft((current) => ({ ...current, mode }))} disabled={busy} />}

                    {period.summary_range && (
                        <p className="mt-4 text-xs text-secondary">
                            The written summary above the chart describes {period.summary_range}. It is not rewritten when the period changes.
                        </p>
                    )}
                    {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-default px-5 py-3">
                    {period.edited ? (
                        <button
                            type="button" disabled={busy} onClick={() => void submit(resetRequest(primary))}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-secondary hover:bg-hover hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <RotateCcw size={14} aria-hidden="true" /> Back to the original
                        </button>
                    ) : <span />}
                    <div className="flex gap-2">
                        <button type="button" onClick={onClose} disabled={busy} className="cursor-pointer rounded-lg border border-default px-4 py-2 text-sm text-primary hover:bg-hover disabled:opacity-50">Cancel</button>
                        <button
                            type="button" onClick={() => void submit(request)} disabled={!request || busy}
                            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-4 py-2 text-sm font-medium text-white hover:bg-btn-black-hover disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                            Apply
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export interface PeriodDialogProps {
    period: TimePeriodView;
    heading?: string;
    open: boolean;
    onApply: PeriodDialogBodyProps['onApply'];
    onClose: () => void;
}

/** The dialog with its choices from the period store. The form only exists while it is open, so it always starts fresh. */
export default function PeriodDialog({ open, ...rest }: PeriodDialogProps) {
    const options = usePeriodStore((s) => s.options);
    const status = usePeriodStore((s) => s.status);
    const error = usePeriodStore((s) => s.error);
    const load = usePeriodStore((s) => s.load);
    useEffect(() => { if (open) void load(); }, [open, load]);
    if (!open) return null;
    return createPortal(
        <PeriodDialogBody {...rest} options={options} optionsStatus={status} optionsError={error} onRetryOptions={() => void load(true)} />,
        document.body,
    );
}
