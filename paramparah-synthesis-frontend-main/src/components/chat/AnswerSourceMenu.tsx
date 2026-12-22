import { Check, ChevronDown, Database, FileText, Search, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import useContextStore from '../../store/contextStore';
import { debounce } from '../../utils/debounce';
import type { SourceType } from '../../types';

interface AnswerSourceMenuProps {
    sourceType: SourceType;
    selectedDocument: string | null;
    onSourceTypeChange: (value: SourceType) => void;
    onDocumentChange: (filename: string | null) => void;
    disabled?: boolean;
}

const SOURCE_OPTIONS: {
    value: SourceType;
    label: string;
    description: string;
    icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}[] = [
        { value: 'auto', label: 'Auto', description: 'Let AI pick the best source for your question', icon: Sparkles },
        { value: 'structured', label: 'Data', description: 'Answer from your connected database', icon: Database },
        { value: 'unstructured', label: 'Documents', description: 'Answer from uploaded documents', icon: FileText },
    ];

const AnswerSourceMenu = ({
    sourceType,
    selectedDocument,
    onSourceTypeChange,
    onDocumentChange,
    disabled,
}: AnswerSourceMenuProps) => {
    const { allDocuments, fetchDocuments, fetchingDocuments } = useContextStore();
    const [isOpen, setIsOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const containerRef = useRef<HTMLDivElement>(null);

    const debouncedFetch = useCallback(
        debounce((query: string) => fetchDocuments(query), 300),
        [fetchDocuments]
    );

    useEffect(() => {
        if (isOpen && sourceType === 'unstructured' && !allDocuments.length) {
            fetchDocuments('');
        }
    }, [isOpen, sourceType]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleSearchChange = (value: string) => {
        setSearchTerm(value);
        debouncedFetch(value);
    };

    const activeOption = SOURCE_OPTIONS.find((o) => o.value === sourceType)!;
    const ActiveIcon = activeOption.icon;
    const triggerLabel = sourceType === 'unstructured' && selectedDocument ? selectedDocument : activeOption.label;

    return (
        <div className="relative inline-block" ref={containerRef}>
            <button
                type="button"
                disabled={disabled}
                onClick={() => setIsOpen((prev) => !prev)}
                className={`flex items-center gap-1.5 max-w-55 pl-2.5 pr-2 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border ${isOpen
                        ? 'border-cogitx-purple-400 bg-cogitx-purple-50 dark:bg-cogitx-purple-900/20 text-cogitx-purple-700 dark:text-cogitx-purple-300'
                        : 'border-default/60 bg-secondary/30 text-secondary hover:text-primary hover:bg-hover'
                    }`}
            >
                <ActiveIcon size={13} strokeWidth={2.4} className="shrink-0" />
                <span className="truncate">{triggerLabel}</span>
                <ChevronDown size={12} className={`shrink-0 opacity-50 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div
                    className="absolute bottom-full mb-2 left-0 w-80 bg-card border border-default rounded-lg shadow-lg overflow-hidden z-20 animate-in fade-in slide-in-from-bottom-1 duration-150"
                >
                    <div className="px-3.5 pt-3 pb-1.5 text-[10px] font-semibold tracking-wide text-secondary uppercase">
                        Answer from
                    </div>

                    <div className="px-1.5 pb-1.5 flex flex-col gap-0.5">
                        {SOURCE_OPTIONS.map(({ value, label, description, icon: Icon }) => {
                            const isSelected = sourceType === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => onSourceTypeChange(value)}
                                    className={`flex items-start gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors duration-150 cursor-pointer ${isSelected ? 'bg-cogitx-purple-50 dark:bg-cogitx-purple-900/20' : 'hover:bg-hover'
                                        }`}
                                >
                                    <div
                                        className={`mt-0.5 flex items-center justify-center w-7 h-7 rounded-lg shrink-0 ${isSelected
                                                ? 'bg-cogitx-purple text-white'
                                                : 'bg-secondary/60 text-secondary'
                                            }`}
                                    >
                                        <Icon size={14} strokeWidth={2.3} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className={`text-xs font-semibold ${isSelected ? 'text-cogitx-purple-700 dark:text-cogitx-purple-300' : 'text-primary'}`}>
                                            {label}
                                        </div>
                                        <div className="text-[11px] text-secondary leading-snug mt-0.5">{description}</div>
                                    </div>
                                    {isSelected && (
                                        <Check size={14} className="mt-1 shrink-0 text-cogitx-purple-600 dark:text-cogitx-purple-400" />
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {sourceType === 'unstructured' && (
                        <div className="border-t border-default/40 animate-in fade-in duration-150">
                            <div className="p-2.5">
                                <div className="relative">
                                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-secondary opacity-60" />
                                    <input
                                        value={searchTerm}
                                        onChange={(e) => handleSearchChange(e.target.value)}
                                        placeholder="Search documents..."
                                        className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-secondary/40 border border-transparent focus:outline-none focus:border-cogitx-purple-500 focus:bg-input transition-colors"
                                    />
                                </div>
                            </div>
                            <div className="max-h-44 overflow-y-auto scrollbar-cogitx-thin px-1.5 pb-2">
                                <div
                                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer text-xs transition-colors ${!selectedDocument
                                            ? 'bg-cogitx-purple-50 dark:bg-cogitx-purple-900/20 text-cogitx-purple-700 dark:text-cogitx-purple-300 font-medium'
                                            : 'text-secondary hover:bg-hover'
                                        }`}
                                    onClick={() => onDocumentChange(null)}
                                >
                                    <FileText size={13} className="shrink-0 opacity-70" />
                                    All documents
                                </div>
                                {fetchingDocuments ? (
                                    <div className="px-2.5 py-3 text-xs text-secondary text-center">Loading...</div>
                                ) : allDocuments.length === 0 ? (
                                    <div className="px-2.5 py-3 text-xs text-secondary text-center">No documents found.</div>
                                ) : (
                                    allDocuments.map((doc) => (
                                        <div
                                            key={doc.document_id}
                                            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer text-xs truncate transition-colors ${selectedDocument === doc.filename
                                                    ? 'bg-cogitx-purple-50 dark:bg-cogitx-purple-900/20 text-cogitx-purple-700 dark:text-cogitx-purple-300 font-medium'
                                                    : 'text-primary hover:bg-hover'
                                                }`}
                                            title={doc.filename}
                                            onClick={() => onDocumentChange(doc.filename)}
                                        >
                                            <FileText size={13} className="shrink-0 opacity-50" />
                                            <span className="truncate">{doc.filename}</span>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default AnswerSourceMenu;
