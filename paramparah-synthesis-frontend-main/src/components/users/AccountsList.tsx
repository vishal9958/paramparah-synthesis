// The accounts of the Users page, one row each: who they are, how they sign in, whether they are blocked, and what the
// superadmin can do with them. Rows stack into small cards on a phone. The list only draws what it is given; the page
// owns loading, searching and the dialogs.
import { Ban, KeyRound, Loader2, RotateCcw, UserPlus } from 'lucide-react';
import type { Account, SignInFilter } from '../../types/userAccess';
import { addedLabel, displayName, emptyState, roleLabel, signInLabel } from './accountView';

interface AccountsListProps {
    accounts: Account[];
    // Rows with a block / unblock in flight.
    busyIds: Record<string, true>;
    filter: SignInFilter;
    search: string;
    onBlock: (account: Account) => void;
    onUnblock: (account: Account) => void;
    onNewPassword: (account: Account) => void;
    onAddGuest: () => void;
}

const chip = 'inline-flex items-center rounded-full border border-default px-2 py-0.5 text-[11px] font-medium text-secondary';

function Badges({ account }: { account: Account }) {
    const label = signInLabel(account);
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className={`${chip} ${label === 'Microsoft' ? '' : 'bg-secondary text-primary'}`}>{label}</span>
            {!account.is_guest && <span className={chip}>{roleLabel(account.role)}</span>}
            {account.is_active ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-secondary"><span className="h-1.5 w-1.5 rounded-full bg-green-500" aria-hidden="true" />Active</span>
            ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400"><span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />Blocked</span>
            )}
        </div>
    );
}

const actionButton = 'inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-default px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50';

function Row({ account, busy, onBlock, onUnblock, onNewPassword }: { account: Account; busy: boolean } & Pick<AccountsListProps, 'onBlock' | 'onUnblock' | 'onNewPassword'>) {
    const name = displayName(account);
    const showEmail = name !== account.email;
    return (
        <li className="flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center md:gap-4">
            <div className="min-w-0 md:flex-1">
                <div className="flex items-center gap-2">
                    <span className={`truncate text-sm font-medium ${account.is_active ? 'text-primary' : 'text-secondary'}`}>{name}</span>
                    {account.is_self && <span className={`${chip} shrink-0`}>You</span>}
                </div>
                {showEmail && <div className="truncate text-xs text-secondary">{account.email}</div>}
            </div>
            <div className="md:w-60"><Badges account={account} /></div>
            <div className="text-xs text-secondary md:w-24">{addedLabel(account.created_at)}</div>
            <div className="flex flex-wrap items-center gap-2 md:w-60 md:justify-end">
                {!account.is_self && (
                    <>
                        {account.is_guest && (
                            <button type="button" onClick={() => onNewPassword(account)} disabled={busy} className={`${actionButton} text-primary`}>
                                <KeyRound size={13} aria-hidden="true" /> New password
                            </button>
                        )}
                        {account.is_active ? (
                            <button type="button" onClick={() => onBlock(account)} disabled={busy} aria-label={`Block ${name}`} className={`${actionButton} text-red-600 dark:text-red-400`}>
                                {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Ban size={13} aria-hidden="true" />} Block
                            </button>
                        ) : (
                            <button type="button" onClick={() => onUnblock(account)} disabled={busy} aria-label={`Unblock ${name}`} className={`${actionButton} text-primary`}>
                                {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={13} aria-hidden="true" />} Unblock
                            </button>
                        )}
                    </>
                )}
            </div>
        </li>
    );
}

export default function AccountsList({ accounts, busyIds, filter, search, onBlock, onUnblock, onNewPassword, onAddGuest }: AccountsListProps) {
    if (accounts.length === 0) {
        const empty = emptyState(filter, search);
        return (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-default px-6 py-14 text-center">
                <p className="text-sm font-semibold text-primary">{empty.title}</p>
                <p className="mt-1 max-w-sm text-sm text-secondary">{empty.hint}</p>
                {empty.offersAddGuest && (
                    <button type="button" onClick={onAddGuest} className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-btn-black px-4 py-2 text-sm font-medium text-white hover:bg-btn-black-hover">
                        <UserPlus size={15} aria-hidden="true" /> Add guest
                    </button>
                )}
            </div>
        );
    }
    return (
        <div className="overflow-hidden rounded-xl border border-default bg-card">
            <div className="hidden items-center gap-4 border-b border-default px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-secondary md:flex" aria-hidden="true">
                <span className="flex-1">User</span>
                <span className="w-60">Sign-in</span>
                <span className="w-24">Added</span>
                <span className="w-60" />
            </div>
            <ul className="divide-y divide-edge-3">
                {accounts.map((account) => (
                    <Row key={account.id} account={account} busy={!!busyIds[account.id]} onBlock={onBlock} onUnblock={onUnblock} onNewPassword={onNewPassword} />
                ))}
            </ul>
        </div>
    );
}
