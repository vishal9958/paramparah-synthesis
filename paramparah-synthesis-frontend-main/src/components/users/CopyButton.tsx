// Copies a text to the clipboard and says so for a moment. Falls back to selecting a hidden textarea where the clipboard
// API is not available (an insecure origin, an old browser).
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

async function copyText(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // fall through to the textarea
    }
    try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(area);
        return copied;
    } catch {
        return false;
    }
}

interface CopyButtonProps {
    text: string;
    // The button's accessible name.
    label: string;
    // What it says before it is used (default "Copy"; the buttons beside a value are short, a lone one says more).
    idleText?: string;
    className?: string;
}

export default function CopyButton({ text, label, idleText = 'Copy', className }: CopyButtonProps) {
    const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(timer.current), []);

    const copy = async () => {
        setState((await copyText(text)) ? 'copied' : 'failed');
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setState('idle'), 2000);
    };

    return (
        <button
            type="button"
            onClick={copy}
            aria-label={label}
            className={className ?? 'inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-default px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-hover'}
        >
            {state === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : idleText}</span>
        </button>
    );
}
