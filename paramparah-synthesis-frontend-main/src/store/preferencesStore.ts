// src/store/preferencesStore.ts
//
// The user's UI preferences. They live on the account (users.preferences, delivered with /users/me and saved by
// PATCH /users/me/preferences) so they follow the user to another browser; a copy in localStorage lets the first
// render after a reload use them before /users/me has answered.

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { updatePreferences } from '../services/userService';
import type { UserPreferences } from '../types';
import { DEFAULT_NUMBER_FORMAT, setNumberFormat, type NumberFormat } from '../utils/numberFormat';

export type AnswerView = 'visual' | 'table';
export type ThemeChoice = 'light' | 'dark' | 'system';

export interface Preferences {
    // Which side an answer card opens on (an explicit "as a table" in the question still wins).
    answerView: AnswerView;
    numberFormat: NumberFormat;
    // undefined = never chosen on the account: this device keeps the theme it has.
    theme?: ThemeChoice;
}

export const DEFAULT_PREFERENCES: Preferences = { answerView: 'visual', numberFormat: DEFAULT_NUMBER_FORMAT };

// The names the backend uses for the same keys.
const WIRE_KEY: Record<keyof Preferences, keyof UserPreferences> = {
    answerView: 'answer_view',
    numberFormat: 'number_format',
    theme: 'theme',
};

const STORAGE_KEY = 'cogitx-preferences';

/** What the account holds, with this application's defaults filled in. */
export function fromAccount(stored?: UserPreferences | null): Preferences {
    return {
        answerView: stored?.answer_view ?? DEFAULT_PREFERENCES.answerView,
        numberFormat: stored?.number_format ?? DEFAULT_PREFERENCES.numberFormat,
        theme: stored?.theme ?? undefined,
    };
}

function readMirror(): Preferences {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return fromAccount(JSON.parse(raw) as UserPreferences);
    } catch {
        // no storage, or a copy that is not ours: start from the defaults
    }
    return DEFAULT_PREFERENCES;
}

function writeMirror(prefs: Preferences | null): void {
    try {
        if (prefs === null) localStorage.removeItem(STORAGE_KEY);
        else {
            const wire: UserPreferences = { answer_view: prefs.answerView, number_format: prefs.numberFormat, theme: prefs.theme };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(wire));
        }
    } catch {
        // private mode or a full quota: the account copy is the one that matters
    }
}

interface PreferencesState {
    prefs: Preferences;
    // True once the account's preferences have been applied (the user is known).
    hydrated: boolean;
    // The account's preferences, as /users/me delivered them. The account wins over this device's copy.
    hydrate: (stored?: UserPreferences | null) => void;
    // Applies a change at once and saves it. Resolves false (and puts the old value back) when saving failed.
    setPreference: <K extends keyof Preferences>(key: K, value: Preferences[K]) => Promise<boolean>;
    // Logged out: nothing of the previous user stays.
    reset: () => void;
}

const initial = readMirror();
setNumberFormat(initial.numberFormat);

export const usePreferencesStore = create<PreferencesState>()(
    devtools(
        (set, get) => {
            const apply = (prefs: Preferences, hydrated = get().hydrated) => {
                setNumberFormat(prefs.numberFormat);
                writeMirror(prefs);
                set({ prefs, hydrated }, false, 'preferences/apply');
            };

            return {
                prefs: initial,
                hydrated: false,

                hydrate: (stored) => apply(fromAccount(stored), true),

                setPreference: async (key, value) => {
                    const previous = get().prefs[key];
                    if (previous === value) return true;
                    apply({ ...get().prefs, [key]: value });
                    try {
                        await updatePreferences({ [WIRE_KEY[key]]: value ?? null });
                        return true;
                    } catch (error) {
                        console.error('Saving the preference failed:', error);
                        // Only this key goes back: another change made meanwhile stays.
                        apply({ ...get().prefs, [key]: previous });
                        return false;
                    }
                },

                reset: () => {
                    setNumberFormat(DEFAULT_PREFERENCES.numberFormat);
                    writeMirror(null);
                    set({ prefs: DEFAULT_PREFERENCES, hydrated: false }, false, 'preferences/reset');
                },
            };
        },
        { name: 'PreferencesStore' }
    )
);
