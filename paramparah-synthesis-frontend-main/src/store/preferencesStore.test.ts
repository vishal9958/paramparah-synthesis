import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/userService', () => ({ updatePreferences: vi.fn() }));

import { updatePreferences } from '../services/userService';
import { getNumberFormat, setNumberFormat } from '../utils/numberFormat';
import { DEFAULT_PREFERENCES, fromAccount, usePreferencesStore } from './preferencesStore';

const save = vi.mocked(updatePreferences);
const store = () => usePreferencesStore.getState();

// A browser's localStorage, for the mirror the store keeps.
function fakeStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        data,
    };
}

let storage: ReturnType<typeof fakeStorage>;

beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    save.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store().reset();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setNumberFormat('indian');
});

describe('fromAccount', () => {
    it('fills in the defaults for what the account does not hold', () => {
        expect(fromAccount(null)).toEqual({ ...DEFAULT_PREFERENCES, theme: undefined });
        expect(fromAccount({ answer_view: 'table' })).toEqual({ answerView: 'table', numberFormat: 'indian', theme: undefined });
    });

    it('reads every key of the account', () => {
        expect(fromAccount({ answer_view: 'table', number_format: 'international', theme: 'dark' }))
            .toEqual({ answerView: 'table', numberFormat: 'international', theme: 'dark' });
    });

    it('treats a null on the account as not chosen', () => {
        expect(fromAccount({ answer_view: null, theme: null, number_format: null })).toEqual({ ...DEFAULT_PREFERENCES, theme: undefined });
    });
});

describe('hydrate', () => {
    it('applies the account preferences, marks the store hydrated and applies the number format', () => {
        store().hydrate({ answer_view: 'table', number_format: 'international', theme: 'system' });
        expect(store().prefs).toEqual({ answerView: 'table', numberFormat: 'international', theme: 'system' });
        expect(store().hydrated).toBe(true);
        expect(getNumberFormat()).toBe('international');
    });

    it('lets the account win over what this device had kept', () => {
        store().hydrate({ answer_view: 'table' });
        store().hydrate({ answer_view: 'visual' });
        expect(store().prefs.answerView).toBe('visual');
    });

    it('an account with no preferences gives the defaults', () => {
        store().hydrate({ answer_view: 'table' });
        store().hydrate(null);
        expect(store().prefs).toEqual({ ...DEFAULT_PREFERENCES, theme: undefined });
        expect(getNumberFormat()).toBe('indian');
    });

    it('keeps a copy for the next load, under the names the backend uses', () => {
        store().hydrate({ answer_view: 'table', theme: 'dark' });
        expect(JSON.parse(storage.data.get('cogitx-preferences')!)).toMatchObject({ answer_view: 'table', theme: 'dark', number_format: 'indian' });
    });
});

describe('setPreference', () => {
    it('applies the change at once and saves only that key, under its backend name', async () => {
        save.mockResolvedValue({} as never);
        let during: string | undefined;
        save.mockImplementationOnce(async () => {
            during = store().prefs.answerView;
            return {} as never;
        });

        expect(await store().setPreference('answerView', 'table')).toBe(true);

        expect(during).toBe('table');                      // already on screen while the request was in flight
        expect(save).toHaveBeenCalledWith({ answer_view: 'table' });
        expect(store().prefs.answerView).toBe('table');
    });

    it('maps each key to its backend name', async () => {
        save.mockResolvedValue({} as never);
        await store().setPreference('numberFormat', 'international');
        await store().setPreference('theme', 'dark');
        expect(save.mock.calls.map((c) => c[0])).toEqual([{ number_format: 'international' }, { theme: 'dark' }]);
        expect(getNumberFormat()).toBe('international');
    });

    it('puts the old value back, and says so, when saving fails', async () => {
        save.mockRejectedValue(new Error('offline'));
        store().hydrate({ answer_view: 'visual' });

        expect(await store().setPreference('answerView', 'table')).toBe(false);

        expect(store().prefs.answerView).toBe('visual');
        expect(JSON.parse(storage.data.get('cogitx-preferences')!).answer_view).toBe('visual');
    });

    it('a failed save puts back the number format the formatter uses too', async () => {
        save.mockRejectedValue(new Error('offline'));
        await store().setPreference('numberFormat', 'international');
        expect(getNumberFormat()).toBe('indian');
    });

    it('rolls back only the key that failed, not a change made meanwhile', async () => {
        let rejectFirst!: (e: Error) => void;
        save.mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }));
        save.mockResolvedValueOnce({} as never);

        const first = store().setPreference('answerView', 'table');
        await store().setPreference('numberFormat', 'international');
        rejectFirst(new Error('offline'));

        expect(await first).toBe(false);
        expect(store().prefs).toMatchObject({ answerView: 'visual', numberFormat: 'international' });
    });

    it('does not call the backend for a value that is already set', async () => {
        store().hydrate({ answer_view: 'table' });
        expect(await store().setPreference('answerView', 'table')).toBe(true);
        expect(save).not.toHaveBeenCalled();
    });
});

describe('reset', () => {
    it('forgets the previous user: defaults, not hydrated, no stored copy, default number format', () => {
        store().hydrate({ answer_view: 'table', number_format: 'international', theme: 'dark' });
        store().reset();
        expect(store().prefs).toEqual(DEFAULT_PREFERENCES);
        expect(store().hydrated).toBe(false);
        expect(storage.data.has('cogitx-preferences')).toBe(false);
        expect(getNumberFormat()).toBe('indian');
    });
});

describe('without storage', () => {
    it('still works when localStorage throws (private mode)', async () => {
        vi.stubGlobal('localStorage', {
            getItem: () => { throw new Error('blocked'); },
            setItem: () => { throw new Error('blocked'); },
            removeItem: () => { throw new Error('blocked'); },
        });
        save.mockResolvedValue({} as never);
        store().hydrate({ answer_view: 'table' });
        expect(await store().setPreference('numberFormat', 'international')).toBe(true);
        expect(store().prefs).toMatchObject({ answerView: 'table', numberFormat: 'international' });
    });
});
