// The dashboard's controls: which dashboard is open (and a way to make another), refreshing the numbers, arranging the
// tiles, and what can be done with the dashboard itself.
import { ChevronDown, Copy, LayoutDashboard, Loader2, LayoutGrid, Pencil, Plus, RefreshCw, Trash2, Check } from 'lucide-react';
import type { RefreshRun } from '../../store/dashboardStore';
import type { DashboardSummary } from '../../types/dashboard';
import Menu, { type MenuEntry } from './Menu';

const BUTTON = 'inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-default px-3 text-sm font-medium text-primary transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50';

interface SwitcherProps {
    dashboards: DashboardSummary[];
    activeId: string | null;
    name: string;
    onSelect: (dashboardId: string) => void;
    onCreate: () => void;
}

/** The dashboard's name as the page title; clicking it lists the user's dashboards. */
export function DashboardSwitcher({ dashboards, activeId, name, onSelect, onCreate }: SwitcherProps) {
    const entries: MenuEntry[] = [
        { heading: 'Your dashboards' },
        ...dashboards.map((d) => ({
            id: d.dashboard_id,
            label: d.dashboard_name,
            hint: String(d.visuals_present),
            checked: d.dashboard_id === activeId,
            onSelect: () => onSelect(d.dashboard_id),
        })),
        'separator',
        { id: 'new', label: 'New dashboard', icon: <Plus size={15} />, onSelect: onCreate },
    ];
    return (
        <Menu
            label="Switch dashboard"
            align="left"
            entries={entries}
            menuClassName="min-w-64"
            triggerClassName="flex max-w-[60vw] cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-lg font-bold tracking-tight text-primary transition-colors hover:bg-hover md:text-2xl"
        >
            <LayoutDashboard className="h-5 w-5 shrink-0 text-secondary md:h-6 md:w-6" aria-hidden="true" />
            <span className="truncate">{name}</span>
            <ChevronDown size={18} className="shrink-0 text-secondary" aria-hidden="true" />
        </Menu>
    );
}

interface ActionsProps {
    refreshRun: RefreshRun | null;
    editing: boolean;
    hasTiles: boolean;
    onRefreshAll: () => void;
    onToggleEditing: () => void;
    onRename: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
}

/** Refresh all, Customize, and the dashboard's own menu. */
export function DashboardActions({ refreshRun, editing, hasTiles, onRefreshAll, onToggleEditing, onRename, onDuplicate, onDelete }: ActionsProps) {
    const refreshing = refreshRun !== null;
    return (
        <div className="flex items-center gap-2">
            <button type="button" onClick={onRefreshAll} disabled={!hasTiles || refreshing} className={BUTTON} aria-live="polite">
                {refreshing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
                <span className="hidden sm:inline">{refreshing ? `Refreshing ${Math.min(refreshRun.done + 1, refreshRun.total)} of ${refreshRun.total}` : 'Refresh all'}</span>
                <span className="sr-only sm:hidden">{refreshing ? 'Refreshing' : 'Refresh all'}</span>
            </button>
            <button type="button" onClick={onToggleEditing} disabled={!hasTiles} aria-pressed={editing} className={`${BUTTON} ${editing ? 'bg-hover' : ''}`}>
                {editing ? <Check size={15} aria-hidden="true" /> : <LayoutGrid size={15} aria-hidden="true" />}
                <span className="hidden sm:inline">{editing ? 'Done' : 'Customize'}</span>
                <span className="sr-only sm:hidden">{editing ? 'Done' : 'Customize'}</span>
            </button>
            <Menu
                label="Dashboard options"
                entries={[
                    { id: 'rename', label: 'Rename', icon: <Pencil size={15} />, onSelect: onRename },
                    { id: 'duplicate', label: 'Duplicate', icon: <Copy size={15} />, onSelect: onDuplicate },
                    'separator',
                    { id: 'delete', label: 'Delete dashboard', icon: <Trash2 size={15} />, danger: true, onSelect: onDelete },
                ]}
                triggerClassName={`${BUTTON} w-9 justify-center px-0`}
            />
        </div>
    );
}
