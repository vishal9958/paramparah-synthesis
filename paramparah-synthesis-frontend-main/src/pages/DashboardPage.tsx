// src/pages/DashboardPage.tsx
//
// A dashboard: the pinned answers of one dashboard as tiles on a board. The open dashboard is the route
// (/dashboard/:dashboardId); the boards and their re-runs live in store/dashboardStore.ts.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import ChatLayout, { type WithChatLayoutProps } from '../components/layout/ChatLayout';
import PageHeader from '../components/layout/PageHeader';
import ConfirmationModal from '../components/ui/ConfirmationModal';
import { useToast } from '../components/ui/ToastProvider';
import DashboardGrid from '../components/dashboard/DashboardGrid';
import { BoardError, MissingDashboard, NoDashboards, NoTiles } from '../components/dashboard/DashboardStates';
import { DashboardActions, DashboardSwitcher } from '../components/dashboard/DashboardToolbar';
import NameDialog from '../components/dashboard/NameDialog';
import TileDialog from '../components/dashboard/TileDialog';
import { boardAge } from '../components/dashboard/freshness';
import { useNow } from '../components/dashboard/hooks';
import { useDashboardStore } from '../store/dashboardStore';
import { useVisualChartCache } from '../store/Visualchartcache';
import type { Tile, TileSize } from '../types/dashboard';
import type { PeriodEditRequest, PeriodEditResult } from '../types/period';
import type { ChartData } from '../types';
import { carryView } from '../utils/responseFormat';

// The dashboard opened last, so /dashboard goes back to it.
const LAST_DASHBOARD_KEY = 'cogitx-last-dashboard';
const readLast = (): string | null => { try { return localStorage.getItem(LAST_DASHBOARD_KEY); } catch { return null; } };
const writeLast = (id: string) => { try { localStorage.setItem(LAST_DASHBOARD_KEY, id); } catch { /* storage blocked: it just starts at the first dashboard */ } };

const messageOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

function BoardSkeleton() {
    return (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-37 animate-pulse rounded-xl border border-default bg-hover" />)}
        </div>
    );
}

type Dialog = 'create' | 'rename' | 'delete' | null;

const DashboardPage = ({ onToggleSidebar }: WithChatLayoutProps) => {
    const { dashboardId } = useParams<{ dashboardId?: string }>();
    const navigate = useNavigate();
    const { toast } = useToast();
    const now = useNow();

    const dashboards = useDashboardStore((s) => s.dashboards);
    const dashboardsStatus = useDashboardStore((s) => s.dashboardsStatus);
    const dashboardsError = useDashboardStore((s) => s.dashboardsError);
    const board = useDashboardStore((s) => (dashboardId ? s.boards[dashboardId] : undefined));
    const boardStatus = useDashboardStore((s) => (dashboardId ? s.boardStatus[dashboardId] : undefined));
    const boardError = useDashboardStore((s) => (dashboardId ? s.boardErrors[dashboardId] : undefined));
    const tileStatus = useDashboardStore((s) => s.tileStatus);
    const refreshRun = useDashboardStore((s) => s.refreshRun);
    const lastError = useDashboardStore((s) => s.lastError);

    const [editing, setEditing] = useState(false);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [openTileId, setOpenTileId] = useState<string | null>(null);
    const [tileToRemove, setTileToRemove] = useState<Tile | null>(null);
    const [busy, setBusy] = useState(false);

    // ── which dashboard is open ───────────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (useDashboardStore.getState().dashboardsStatus === 'idle') void useDashboardStore.getState().fetchDashboards();
    }, []);

    // /dashboard (no id): go to the one opened last, else the first.
    useEffect(() => {
        if (dashboardId || dashboardsStatus !== 'ready' || dashboards.length === 0) return;
        const last = readLast();
        const target = dashboards.find((d) => d.dashboard_id === last) ?? dashboards[0];
        navigate(`/dashboard/${target.dashboard_id}`, { replace: true });
    }, [dashboardId, dashboardsStatus, dashboards, navigate]);

    useEffect(() => {
        if (!dashboardId) return;
        writeLast(dashboardId);
        void useDashboardStore.getState().openDashboard(dashboardId);
        return () => {
            // An arrangement not yet saved is saved on the way out; the next dashboard opens in view mode.
            void useDashboardStore.getState().flushLayout(dashboardId);
            setEditing(false);
            setOpenTileId(null);
        };
    }, [dashboardId]);

    // `toast` is a new object on every render of the provider, so it must not be a dependency here: showing a toast
    // re-renders the provider, which would run this effect again, for ever.
    const toastRef = useRef(toast);
    useEffect(() => { toastRef.current = toast; });
    useEffect(() => { if (lastError) toastRef.current.error(lastError.message); }, [lastError]);

    const known = !!dashboardId && dashboards.some((d) => d.dashboard_id === dashboardId);
    const missing = !!dashboardId && dashboardsStatus === 'ready' && !known;
    const tiles = board?.tiles ?? [];
    const openTile = tiles.find((t) => t.id === openTileId) ?? null;

    // ── dashboard actions ─────────────────────────────────────────────────────────────────────────────────────
    const go = useCallback((id: string) => navigate(`/dashboard/${id}`), [navigate]);

    const create = async (name: string) => {
        const id = await useDashboardStore.getState().createDashboard(name);
        go(id);
        toast.success(`Created "${name}"`);
    };

    const rename = async (name: string) => {
        if (!dashboardId) return;
        await useDashboardStore.getState().renameDashboard(dashboardId, name);
        toast.success('Dashboard renamed');
    };

    const duplicate = async () => {
        if (!dashboardId) return;
        try {
            const id = await useDashboardStore.getState().duplicateDashboard(dashboardId);
            go(id);
            toast.success('Dashboard duplicated');
        } catch (error) {
            toast.error(messageOf(error, "Couldn't duplicate the dashboard."));
        }
    };

    const remove = async () => {
        if (!dashboardId) return;
        setBusy(true);
        try {
            await useDashboardStore.getState().deleteDashboard(dashboardId);
            setDialog(null);
            const next = useDashboardStore.getState().dashboards[0];
            navigate(next ? `/dashboard/${next.dashboard_id}` : '/dashboard', { replace: true });
            toast.success('Dashboard deleted');
        } catch (error) {
            toast.error(messageOf(error, "Couldn't delete the dashboard."));
        } finally {
            setBusy(false);
        }
    };

    // ── tile actions ──────────────────────────────────────────────────────────────────────────────────────────
    const onRefresh = useCallback((tile: Tile) => { if (dashboardId) void useDashboardStore.getState().refreshTile(dashboardId, tile.id); }, [dashboardId]);
    const onVisible = useCallback((tile: Tile) => { if (dashboardId) void useDashboardStore.getState().refreshStale(dashboardId, [tile.id]); }, [dashboardId]);
    const onReorder = useCallback((activeId: string, overId: string) => { if (dashboardId) useDashboardStore.getState().reorderTiles(dashboardId, activeId, overId); }, [dashboardId]);
    const onResize = useCallback((tile: Tile, size: TileSize) => { if (dashboardId) useDashboardStore.getState().setTileSize(dashboardId, tile.id, size); }, [dashboardId]);
    const onRename = useCallback(async (tile: Tile, title: string) => {
        if (!dashboardId) return;
        try { await useDashboardStore.getState().renameTile(dashboardId, tile.id, title); } catch (error) { toast.error(messageOf(error, "Couldn't rename the tile.")); }
    }, [dashboardId, toast]);
    // The card is cached per tile for the session, and a tile may have been re-run since: each opening loads it again.
    // The cache is cleared here, before the card exists, not by the card, which would race its own first fetch.
    const onOpenTile = useCallback((tile: Tile) => {
        useVisualChartCache.getState().evict(tile.id);
        setOpenTileId(tile.id);
    }, []);
    const onOpenChat = useCallback((tile: Tile) => { if (tile.conversation_id) navigate(`/chat/${tile.conversation_id}`); }, [navigate]);
    const onEditPeriod = useCallback(
        async (tile: Tile, request: PeriodEditRequest): Promise<PeriodEditResult> => {
            if (!dashboardId) return { ok: false, error: 'Open the dashboard first.' };
            const result = await useDashboardStore.getState().editTilePeriod(dashboardId, tile.id, request);
            if (!result.ok) return result;
            // The card of the open dialog shows the first page that came back (if it was never loaded, the next opening loads it).
            const cache = useVisualChartCache.getState();
            const cached = cache.cache[tile.id];
            if (cached && result.chart.chart_data) {
                cache.primeCache(tile.id, { ...cached.data, chart_data: carryView(result.chart.chart_data, cached.data.chart_data) as ChartData['chart_data'] });
            } else {
                cache.evict(tile.id);
            }
            toast.success('Period changed');
            return { ok: true };
        },
        [dashboardId, toast],
    );

    const confirmRemoveTile = async () => {
        if (!dashboardId || !tileToRemove) return;
        const tile = tileToRemove;
        setBusy(true);
        try {
            await useDashboardStore.getState().removeTile(dashboardId, tile.id);
            setTileToRemove(null);
            toast.success('Removed from the dashboard');
        } catch (error) {
            toast.error(messageOf(error, "Couldn't remove the tile."));
        } finally {
            setBusy(false);
        }
    };

    // ── what to draw ──────────────────────────────────────────────────────────────────────────────────────────
    const name = board?.name ?? dashboards.find((d) => d.dashboard_id === dashboardId)?.dashboard_name ?? 'Dashboards';
    const age = board ? boardAge(board.tiles, now) : null;

    let content;
    if (dashboardsStatus === 'error' && dashboards.length === 0) {
        content = <BoardError message={dashboardsError ?? "Couldn't load your dashboards."} onRetry={() => void useDashboardStore.getState().fetchDashboards()} />;
    } else if (dashboardsStatus === 'idle' || (dashboardsStatus === 'loading' && dashboards.length === 0)) {
        content = <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-secondary" aria-label="Loading dashboards" /></div>;
    } else if (dashboards.length === 0) {
        content = <NoDashboards onCreate={() => setDialog('create')} />;
    } else if (missing) {
        content = <MissingDashboard onBack={() => navigate('/dashboard', { replace: true })} />;
    } else if (!dashboardId || (!board && boardStatus !== 'error')) {
        content = <BoardSkeleton />;
    } else if (!board) {
        content = <BoardError message={boardError ?? "Couldn't load this dashboard."} onRetry={() => dashboardId && void useDashboardStore.getState().openDashboard(dashboardId)} />;
    } else if (tiles.length === 0) {
        content = <NoTiles name={name} onChat={() => navigate('/')} />;
    } else {
        content = (
            <DashboardGrid
                tiles={tiles}
                tileStatus={tileStatus}
                editing={editing}
                now={now}
                onOpen={onOpenTile}
                onRefresh={onRefresh}
                onRemove={setTileToRemove}
                onRename={onRename}
                onResize={onResize}
                onOpenChat={onOpenChat}
                onEditPeriod={onEditPeriod}
                onReorder={onReorder}
                onVisible={onVisible}
            />
        );
    }

    const canEdit = !!board && tiles.length > 0;

    return (
        <main className="flex h-full flex-1 flex-col overflow-hidden bg-primary">
            <PageHeader
                onToggleSidebar={onToggleSidebar}
                leftContent={dashboards.length > 0 && dashboardId && !missing ? (
                    <DashboardSwitcher dashboards={dashboards} activeId={dashboardId} name={name} onSelect={go} onCreate={() => setDialog('create')} />
                ) : (
                    <h1 className="text-lg font-bold text-primary md:text-2xl">Dashboards</h1>
                )}
                rightContent={dashboardId && board && !missing ? (
                    <DashboardActions
                        refreshRun={refreshRun?.dashboardId === dashboardId ? refreshRun : null}
                        editing={editing}
                        hasTiles={canEdit}
                        onRefreshAll={() => void useDashboardStore.getState().refreshAll(dashboardId)}
                        onToggleEditing={() => setEditing((value) => !value)}
                        onRename={() => setDialog('rename')}
                        onDuplicate={() => void duplicate()}
                        onDelete={() => setDialog('delete')}
                    />
                ) : undefined}
            />

            <div className="flex-1 overflow-y-auto p-4 scrollbar-cogitx md:p-6">
                <div className="mx-auto w-full max-w-[1600px]">
                    {board && tiles.length > 0 && (
                        <p className="mb-4 flex flex-wrap items-center gap-x-3 text-xs text-secondary" aria-live="polite">
                            <span>{`${tiles.length} of ${board.maxTiles} tiles`}</span>
                            {age && <span>{age}</span>}
                            {editing && <span className="font-medium text-primary">Drag a tile by its handle, or pick a size. Changes save by themselves.</span>}
                        </p>
                    )}
                    {content}
                </div>
            </div>

            <NameDialog open={dialog === 'create'} title="New dashboard" label="Name" confirmText="Create" onSubmit={create} onClose={() => setDialog(null)} />
            <NameDialog open={dialog === 'rename'} title="Rename dashboard" label="Name" initial={name} confirmText="Save" onSubmit={rename} onClose={() => setDialog(null)} />
            <ConfirmationModal
                isOpen={dialog === 'delete'}
                onClose={() => setDialog(null)}
                onConfirm={() => void remove()}
                title="Delete this dashboard?"
                message={`"${name}" and its ${tiles.length} tile${tiles.length === 1 ? '' : 's'} will be removed. The answers in your chats are not affected.`}
                confirmText="Delete dashboard"
                variant="danger"
                isLoading={busy}
            />
            <ConfirmationModal
                isOpen={!!tileToRemove}
                onClose={() => setTileToRemove(null)}
                onConfirm={() => void confirmRemoveTile()}
                title="Remove this tile?"
                message={tileToRemove ? `"${tileToRemove.chart_title}" will be removed from this dashboard. The answer stays in your chat.` : ''}
                confirmText="Remove"
                variant="danger"
                isLoading={busy}
            />
            {openTile && <TileDialog tile={openTile} onClose={() => setOpenTileId(null)} onOpenChat={openTile.conversation_id ? () => onOpenChat(openTile) : undefined} onEditPeriod={(request) => onEditPeriod(openTile, request)} />}
        </main>
    );
};

// Named, so fast refresh can see the file's export is a component.
const DashboardPageWithLayout = ChatLayout(DashboardPage);

export default DashboardPageWithLayout;
