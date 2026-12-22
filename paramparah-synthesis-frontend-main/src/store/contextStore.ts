import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { fetchDocuments as fetchDocumentsRequest } from '../services/documentService';
import { fetchSearchableDimensions, fetchDimensionValues as fetchDimensionValuesRequest } from '../services/contextService';
import type { ContextOption, DocumentInfo, SearchableDimension } from '../types';

// Interface for the data our components will use

interface ContextState {
    // @mention entity picker — driven entirely by the workspace's searchable
    // dimensions (GET /context/dimensions), not a hardcoded Campaign/Product pair.
    dimensions: SearchableDimension[];
    dimensionsLoaded: boolean; // session-cache guard — fetchDimensions() no-ops once true
    fetchingDimensions: boolean;
    fetchDimensions: () => Promise<void>;

    valuesByDimension: Record<string, ContextOption[]>; // latest fetched values per key
    fetchingValuesByDimension: Record<string, boolean>;
    fetchDimensionValues: (key: string, searchTerm?: string) => Promise<void>;

    allDocuments: DocumentInfo[];
    fetchingDocuments?: boolean;
    fetchDocuments: (query?: string) => Promise<void>;
}

const useContextStore = create<ContextState>()(
    devtools((set, get) => ({
        dimensions: [],
        dimensionsLoaded: false,
        fetchingDimensions: false,

        valuesByDimension: {},
        fetchingValuesByDimension: {},

        allDocuments: [],
        fetchingDocuments: false,

        fetchDimensions: async () => {
            if (get().dimensionsLoaded || get().fetchingDimensions) return;
            try {
                set({ fetchingDimensions: true });
                const dimensions = await fetchSearchableDimensions();
                set({ dimensions, dimensionsLoaded: true });
            } catch (error) {
                console.error("Failed to fetch searchable dimensions:", error);
                // Don't set dimensionsLoaded — leave the door open for a retry.
            } finally {
                set({ fetchingDimensions: false });
            }
        },

        fetchDimensionValues: async (key, searchTerm) => {
            try {
                set((state) => ({ fetchingValuesByDimension: { ...state.fetchingValuesByDimension, [key]: true } }));
                const values = await fetchDimensionValuesRequest(key, searchTerm);
                const options: ContextOption[] = values.map((v) => ({ id: v, name: v }));
                set((state) => ({ valuesByDimension: { ...state.valuesByDimension, [key]: options } }));
            } catch (error) {
                console.error(`Failed to fetch values for dimension "${key}":`, error);
                set((state) => ({ valuesByDimension: { ...state.valuesByDimension, [key]: [] } }));
            } finally {
                set((state) => ({ fetchingValuesByDimension: { ...state.fetchingValuesByDimension, [key]: false } }));
            }
        },

        fetchDocuments: async (query) => {
            try {
                set({ fetchingDocuments: true });
                const documents = await fetchDocumentsRequest(query);
                set({ allDocuments: documents });
            } catch (error) {
                console.error("Failed to fetch documents:", error);
                set({ allDocuments: [] });
            } finally {
                set({ fetchingDocuments: false });
            }
        },
    }), { name: "ContextStore" })
);

export default useContextStore;
