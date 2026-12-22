// src/store/visualChartCache.ts
//
// A lightweight Zustand store that acts as an in-memory cache for chart data
// fetched inside dashboard visual cards. This prevents re-fetching the same
// chart when a user revisits a tab.

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import apiClient from '../api/axios';
import type { ChartData } from '../types';
import type { FetchRowsParams } from '../components/charts/chart.types';
import { carryDefaultView } from '../utils/responseFormat';
import { mergeSnapshotPage } from '../utils/snapshot';
import { periodKey, readPeriod } from '../utils/period';

interface CachedChart {
  data: ChartData;
  fetchedAt: number; // ms timestamp – useful if you want TTL-based invalidation later
}

interface VisualChartCacheState {
  // Keyed by chart_id
  cache: Record<string, CachedChart>;
  // Track which IDs are currently in-flight so parallel cards don't double-fetch
  loading: Record<string, boolean>;
  errors: Record<string, string>;

  /** Fetch a chart by ID (page 1, 50 rows by default), or a page / search / sort / filter of it. */
  fetchChart: (id: string, params?: FetchRowsParams, append?: boolean) => Promise<ChartData | null>;

  /** Manually inject data (e.g. if you already have it from another store). */
  primeCache: (id: string, data: ChartData) => void;

  /** Remove a single entry – handy when a chart is deleted. */
  evict: (id: string) => void;

  /** Nuke the whole cache (call on logout / store clear). */
  clearCache: () => void;
}

export const useVisualChartCache = create<VisualChartCacheState>()(
  devtools(
    (set, get) => ({
      cache: {},
      loading: {},
      errors: {},

      fetchChart: async (id, params = { page: 1, limit: 50 }, append = false) => {
        const isPlainInitialLoad = !append && params.page === 1 && !params.search && !params.sortBy && !params.columnFilters;

        // Already cached? Return immediately, but only for the plain "just opened this card" case. A page,
        // a search, a sort or a filter must always hit the network.
        const existing = get().cache[id];
        if (isPlainInitialLoad && existing) return existing.data;

        // Already in-flight? Don't start a second request.
        if (get().loading[id]) return null;

        set((s) => ({
          loading: { ...s.loading, [id]: true },
          errors: { ...s.errors, [id]: '' },
        }));

        try {
          const { page = 1, limit = 50, search, sortBy, sortDir, columnFilters } = params;
          const queryParams: Record<string, string | number> = { page, limit };
          if (search) queryParams.search = search;
          if (sortBy) queryParams.sort_by = sortBy;
          if (sortDir) queryParams.sort_dir = sortDir;
          if (columnFilters && Object.keys(columnFilters).length > 0) {
            queryParams.column_filters = JSON.stringify(columnFilters);
          }

          const response = await apiClient.get(`/dashboards/chart/${id}`, {
            params: queryParams,
          });

          let chartData: ChartData = response.data;

          // The period was changed while this page was on its way: it belongs to the old dates, so it is dropped.
          const latest = get().cache[id];
          if (periodKey(readPeriod(latest?.data.chart_data)) !== periodKey(readPeriod(existing?.data.chart_data))) {
            set((s) => ({ loading: { ...s.loading, [id]: false } }));
            return latest?.data ?? null;
          }

          // A version 2 visual: a table page (paging, search, sort) is folded into the snapshot on the card, which
          // keeps its facts (they describe the whole result, not the page).
          const merged = mergeSnapshotPage(existing?.data.chart_data, chartData?.chart_data, append);
          if (merged !== undefined) {
            chartData = { ...chartData, chart_data: merged as ChartData['chart_data'] };
          } else if (existing && chartData?.chart_data) {
            chartData = { ...chartData, chart_data: carryDefaultView(chartData.chart_data, existing.data.chart_data) };
          }

          set((s) => ({
            cache: {
              ...s.cache,
              [id]: { data: chartData, fetchedAt: Date.now() },
            },
            loading: { ...s.loading, [id]: false },
          }));

          return chartData;
        } catch (err: any) {
          const message =
            err.response?.data?.message || `Failed to load chart ${id}`;
          console.error('[VisualChartCache] fetchChart error:', err);

          set((s) => ({
            loading: { ...s.loading, [id]: false },
            errors: { ...s.errors, [id]: message },
          }));

          return null;
        }
      },

      primeCache: (id, data) =>
        set((s) => ({
          cache: { ...s.cache, [id]: { data, fetchedAt: Date.now() } },
        })),

      evict: (id) =>
        set((s) => {
          const { [id]: _c, ...cache } = s.cache;
          const { [id]: _l, ...loading } = s.loading;
          const { [id]: _e, ...errors } = s.errors;
          return { cache, loading, errors };
        }),

      clearCache: () => set({ cache: {}, loading: {}, errors: {} }),
    }),
    { name: 'VisualChartCache' }
  )
);