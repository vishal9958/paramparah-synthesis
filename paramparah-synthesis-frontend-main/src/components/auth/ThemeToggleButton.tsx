// Light / dark switch for the pages that have no sidebar (the login page). The choice is kept on this device; once someone
// signs in, the theme saved on their account wins (PreferencesSync).
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../ThemeProvider';

export default function ThemeToggleButton() {
    const { actualTheme, setTheme } = useTheme();
    const dark = actualTheme === 'dark';
    return (
        <button
            type="button"
            onClick={() => setTheme(dark ? 'light' : 'dark')}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-default bg-card text-secondary shadow-sm transition-colors hover:bg-hover hover:text-fg-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-cogitx-purple-500"
        >
            {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
        </button>
    );
}
