// A small dropdown menu: a trigger button and a list of actions. Closes on Escape and on a click anywhere else, and the
// arrow keys move between the items.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, MoreHorizontal } from 'lucide-react';

export interface MenuItem {
    id: string;
    label: string;
    icon?: ReactNode;
    onSelect: () => void;
    danger?: boolean;
    disabled?: boolean;
    // A choice that is on (a size, the open dashboard).
    checked?: boolean;
    // Small text after the label (a count).
    hint?: string;
}

export type MenuEntry = MenuItem | 'separator' | { heading: string };

interface MenuProps {
    label: string;
    entries: MenuEntry[];
    align?: 'left' | 'right';
    // What the trigger shows (default: three dots) and how it looks.
    children?: ReactNode;
    triggerClassName?: string;
    menuClassName?: string;
}

const isItem = (entry: MenuEntry): entry is MenuItem => typeof entry === 'object' && 'onSelect' in entry;

export default function Menu({ label, entries, align = 'right', children, triggerClassName, menuClassName = '' }: MenuProps) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onMouseDown = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
        };
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onMouseDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onMouseDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
        if (items.length === 0) return;
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
        items[next].focus();
    };

    return (
        <div ref={rootRef} className="relative">
            <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={label}
                onClick={() => setOpen((value) => !value)}
                className={triggerClassName ?? 'flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-secondary transition-colors hover:bg-hover hover:text-fg-primary'}
            >
                {children ?? <MoreHorizontal size={16} aria-hidden="true" />}
            </button>

            {open && (
                <div
                    role="menu"
                    aria-label={label}
                    onKeyDown={moveFocus}
                    className={`absolute z-40 mt-1 max-h-80 min-w-52 overflow-y-auto rounded-lg border border-default bg-card p-1 shadow-md ${align === 'right' ? 'right-0' : 'left-0'} ${menuClassName}`}
                >
                    {entries.map((entry, index) => {
                        if (entry === 'separator') return <div key={`sep-${index}`} role="separator" className="my-1 border-t border-default" />;
                        if (!isItem(entry)) {
                            return <div key={`head-${index}`} className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">{entry.heading}</div>;
                        }
                        return (
                            <button
                                key={entry.id}
                                type="button"
                                role={entry.checked === undefined ? 'menuitem' : 'menuitemradio'}
                                aria-checked={entry.checked}
                                disabled={entry.disabled}
                                onClick={() => { setOpen(false); entry.onSelect(); }}
                                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 ${entry.danger ? 'text-red-600 dark:text-red-400' : 'text-primary'}`}
                            >
                                {entry.icon && <span className="shrink-0 text-secondary">{entry.icon}</span>}
                                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                                {entry.hint && <span className="shrink-0 text-xs tabular-nums text-secondary">{entry.hint}</span>}
                                {entry.checked && <Check size={14} className="shrink-0 text-primary" aria-hidden="true" />}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
