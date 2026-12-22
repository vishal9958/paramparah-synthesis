// src/components/ThemeProvider.tsx
import { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'dark' | 'light' | 'system';

type ThemeProviderProps = {
    children: React.ReactNode;
    defaultTheme?: Theme;
    storageKey?: string;
};

type ThemeProviderState = {
    theme: Theme;
    setTheme: (theme: Theme) => void;
    actualTheme: 'dark' | 'light'; // Add this to track the actual applied theme
};

const initialState: ThemeProviderState = {
    theme: 'system',
    setTheme: () => null,
    actualTheme: 'light',
};

const ThemeProviderContext = createContext<ThemeProviderState>(initialState);

// Helper function to get system theme
const getSystemTheme = (): 'dark' | 'light' => {
    if (typeof window === 'undefined') return 'light';

    const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    return isDark ? 'dark' : 'light';
};

// Helper function to get stored theme safely
const getStoredTheme = (storageKey: string, defaultTheme: Theme): Theme => {
    try {
        const stored = localStorage.getItem(storageKey);
        if (stored && ['dark', 'light', 'system'].includes(stored)) {
            return stored as Theme;
        }
    } catch (error) {
        console.warn('Failed to read theme from localStorage:', error);
    }
    return defaultTheme;
};

export function ThemeProvider({
    children,
    defaultTheme = 'system',
    storageKey = 'vite-ui-theme',
    ...props
}: ThemeProviderProps) {
    const [theme, setTheme] = useState<Theme>(() =>
        getStoredTheme(storageKey, defaultTheme)
    );

    const [actualTheme, setActualTheme] = useState<'dark' | 'light'>(() => {
        const storedTheme = getStoredTheme(storageKey, defaultTheme);
        if (storedTheme === 'system') {
            return getSystemTheme();
        }
        return storedTheme as 'dark' | 'light';
    });

    useEffect(() => {

        const root = window.document.documentElement;
        root.classList.remove('light', 'dark');

        let themeToApply: 'dark' | 'light';

        if (theme === 'system') {
            themeToApply = getSystemTheme();
        } else {
            themeToApply = theme;
        }


        root.classList.add(themeToApply);

        setActualTheme(themeToApply);
    }, [theme]);

    // Listen for system theme changes when theme is set to 'system'
    useEffect(() => {
        if (theme !== 'system') return;

        const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

        const handleSystemThemeChange = (e: MediaQueryListEvent) => {
            const newSystemTheme = e.matches ? 'dark' : 'light';

            const root = window.document.documentElement;
            root.classList.remove('light', 'dark');
            root.classList.add(newSystemTheme);
            setActualTheme(newSystemTheme);
        };

        // Modern browsers
        if (mediaQuery.addEventListener) {
            mediaQuery.addEventListener('change', handleSystemThemeChange);
            return () => mediaQuery.removeEventListener('change', handleSystemThemeChange);
        }
        // Fallback for older browsers
        else if (mediaQuery.addListener) {
            mediaQuery.addListener(handleSystemThemeChange);
            return () => mediaQuery.removeListener(handleSystemThemeChange);
        }
    }, [theme]);

    const value = {
        theme,
        actualTheme,
        setTheme: (newTheme: Theme) => {
            try {
                localStorage.setItem(storageKey, newTheme);
            } catch (error) {
                console.warn('Failed to save theme to localStorage:', error);
            }
            setTheme(newTheme);
        },
    };

    return (
        <ThemeProviderContext.Provider {...props} value={value}>
            {children}
        </ThemeProviderContext.Provider>
    );
}

export const useTheme = () => {
    const context = useContext(ThemeProviderContext);
    if (context === undefined)
        throw new Error('useTheme must be used within a ThemeProvider');
    return context;
};