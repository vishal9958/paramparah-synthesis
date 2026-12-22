import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { editPpt, fetchPptScope, generatePpt } from '../services/pptService';
import type { PptBlobInfo, PptGenerateRequest, PptIR, PptScopeResponse } from '../types/ppt';

interface PptResult {
    slide_count?: number;
    download_url?: string;
    blob?: PptBlobInfo;
    pptx_base64?: string;
}

interface EditLogEntry {
    prompt: string;
    applied: string[];
    warnings: string[];
}

interface PptState {
    ir: PptIR | null;
    lastResult: PptResult | null;
    editLog: EditLogEntry[];
    isGenerating: boolean;
    isEditing: boolean;
    error: string | null;
    scope: PptScopeResponse | null;
    fetchingScope: boolean;

    generate: (params: PptGenerateRequest) => Promise<void>;
    edit: (prompt: string) => Promise<void>;
    fetchScope: () => Promise<void>;
    reset: () => void;
}

const usePptStore = create<PptState>()(
    devtools((set, get) => ({
        ir: null,
        lastResult: null,
        editLog: [],
        isGenerating: false,
        isEditing: false,
        error: null,
        scope: null,
        fetchingScope: false,

        generate: async (params) => {
            set({ isGenerating: true, error: null });
            try {
                const result = await generatePpt(params);
                set({
                    ir: result.ir,
                    lastResult: {
                        slide_count: result.slide_count,
                        download_url: result.download_url,
                        blob: result.blob,
                        pptx_base64: result.pptx_base64,
                    },
                    editLog: [],
                });
            } catch (error: any) {
                console.error('Failed to generate PPT:', error);
                set({ error: error?.response?.data?.detail || 'Failed to generate the deck. Please try again.' });
            } finally {
                set({ isGenerating: false });
            }
        },

        edit: async (prompt) => {
            const { ir } = get();
            if (!ir) return;
            set({ isEditing: true, error: null });
            try {
                const result = await editPpt({ ir, prompt });
                set((state) => ({
                    ir: result.ir,
                    lastResult: {
                        slide_count: state.lastResult?.slide_count,
                        download_url: result.download_url,
                        blob: result.blob,
                        pptx_base64: result.pptx_base64,
                    },
                    editLog: [...state.editLog, { prompt, applied: result.applied, warnings: result.warnings }],
                }));
            } catch (error: any) {
                console.error('Failed to edit PPT:', error);
                set({ error: error?.response?.data?.detail || 'Edit failed. Safe to retry.' });
            } finally {
                set({ isEditing: false });
            }
        },

        fetchScope: async () => {
            if (get().scope || get().fetchingScope) return;
            set({ fetchingScope: true });
            try {
                const scope = await fetchPptScope();
                set({ scope });
            } catch (error) {
                console.error('Failed to fetch PPT scope:', error);
            } finally {
                set({ fetchingScope: false });
            }
        },

        reset: () => {
            set({
                ir: null,
                lastResult: null,
                editLog: [],
                isGenerating: false,
                isEditing: false,
                error: null,
            });
        },
    }), { name: 'PptStore' })
);

export default usePptStore;
