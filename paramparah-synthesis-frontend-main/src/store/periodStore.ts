// src/store/periodStore.ts
//
// The choices the period picker offers (GET /periods/options): quick picks, weeks, months, fiscal quarters and years, with
// the dates each one is today, worked out by the backend from the organisation's calendar. They depend on today's date, so
// a copy is trusted for a few minutes and then loaded again; the picker paints the old copy at once while that happens.
import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { fetchPeriodOptions } from '../services/periodService';
import type { PeriodOptions } from '../types/period';

const TRUST_MS = 10 * 60 * 1000;

interface PeriodOptionsState {
    options: PeriodOptions | null;
    status: 'idle' | 'loading' | 'ready' | 'error';
    error: string | null;
    fetchedAt: number;
    // Loads the options unless a recent copy is held (`force` loads anyway). Several callers share one request.
    load: (force?: boolean) => Promise<void>;
    reset: () => void;
}

let inFlight: Promise<void> | null = null;

export const usePeriodStore = create<PeriodOptionsState>()(
    devtools(
        (set, get) => ({
            options: null,
            status: 'idle',
            error: null,
            fetchedAt: 0,

            load: async (force = false) => {
                const { options, fetchedAt } = get();
                if (!force && options && Date.now() - fetchedAt < TRUST_MS) return;
                if (inFlight) return inFlight;
                // With a copy in hand the picker keeps showing it; only the first load shows a spinner.
                if (!options) set({ status: 'loading', error: null }, false, 'periods/loading');
                inFlight = (async () => {
                    try {
                        const loaded = await fetchPeriodOptions();
                        set({ options: loaded, status: 'ready', error: null, fetchedAt: Date.now() }, false, 'periods/loaded');
                    } catch (error) {
                        const message = error instanceof Error && error.message ? error.message : "Couldn't load the period choices.";
                        // An older copy is still usable; the error only matters when there is nothing to show.
                        set((state) => (state.options ? state : { status: 'error', error: message }), false, 'periods/failed');
                    } finally {
                        inFlight = null;
                    }
                })();
                return inFlight;
            },

            reset: () => {
                inFlight = null;
                set({ options: null, status: 'idle', error: null, fetchedAt: 0 }, false, 'periods/reset');
            },
        }),
        { name: 'PeriodOptionsStore' },
    ),
);
