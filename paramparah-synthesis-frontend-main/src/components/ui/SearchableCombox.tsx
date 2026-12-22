import { useState, useEffect, useCallback } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronsUpDown, X, Search } from 'lucide-react';
import { useDebounce } from '../../hooks/useDebounce';

export interface ComboboxOption {
    id: string;
    name: string;
}

interface RadixMultiSelectProps {
    options: ComboboxOption[];
    value: ComboboxOption[];
    onChange: (options: ComboboxOption[]) => void;
    onSearch: (query: string) => void;
    placeholder?: string;
}

export function RadixMultiSelect({
    options,
    value,
    onChange,
    onSearch,
    placeholder = 'Select options...'
}: RadixMultiSelectProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const debouncedSearchQuery = useDebounce(query, 300);

    useEffect(() => {
        onSearch(debouncedSearchQuery);
    }, [debouncedSearchQuery]);

    const handleSelect = useCallback((option: ComboboxOption) => {
        const isSelected = value.some((v) => v.id === option.id);
        if (isSelected) {
            onChange(value.filter((v) => v.id !== option.id));
        } else {
            onChange([...value, option]);
        }
    }, [value, onChange]);

    const handleRemoveAll = useCallback(() => {
        onChange([]);
    }, [onChange]);

    // Create a combined list for display
    const displayOptions = [...options];
    value.forEach(selectedValue => {
        if (!displayOptions.some(option => option.id === selectedValue.id)) {
            displayOptions.push(selectedValue);
        }
    });

    return (
        <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
            <Popover.Trigger asChild>
                <button
                    type="button"
                    className={`
                        relative w-full cursor-pointer rounded-xl bg-input border border-default 
                        py-3 pl-4 pr-12 text-left transition-all duration-200 
                        hover:border-cogitx-purple-400 hover:shadow-sm
                        focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500/50 focus:border-cogitx-purple-500
                        ${isOpen ? 'ring-2 ring-cogitx-purple-500/50 border-cogitx-purple-500' : ''}
                    `}
                >
                    <div className="flex items-center gap-2">
                        {value.length > 0 ? (
                            <div className="flex items-center gap-2 flex-wrap">
                                {value.length <= 2 ? (
                                    // Show individual tags for 2 or fewer items
                                    value.map((item) => (
                                        <span
                                            key={item.id}
                                            className="inline-flex items-center gap-1.5 bg-cogitx-purple-100 dark:bg-cogitx-purple-900/30 text-cogitx-purple-800 dark:text-cogitx-purple-200 rounded-lg px-2.5 py-1 text-sm font-medium"
                                        >
                                            {item.name}
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSelect(item);
                                                }}
                                                className="text-cogitx-purple-600 dark:text-cogitx-purple-400 hover:text-cogitx-purple-800 dark:hover:text-cogitx-purple-100 transition-colors ml-1"
                                            >
                                                <X size={14} />
                                            </button>
                                        </span>
                                    ))
                                ) : (
                                    // Show count for more than 2 items
                                    <div className="flex items-center gap-2">
                                        <span className="bg-cogitx-purple-100 dark:bg-cogitx-purple-900/30 text-cogitx-purple-800 dark:text-cogitx-purple-200 rounded-lg px-2.5 py-1 text-sm font-semibold">
                                            {value.length} selected
                                        </span>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleRemoveAll();
                                            }}
                                            className="text-cogitx-purple-600 dark:text-cogitx-purple-400 hover:text-cogitx-purple-800 dark:hover:text-cogitx-purple-100 transition-colors"
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <span className="text-secondary text-sm">{placeholder}</span>
                        )}
                    </div>
                    <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-4">
                        <ChevronsUpDown className={`h-4 w-4 text-secondary transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </span>
                </button>
            </Popover.Trigger>

            <Popover.Portal>
                <Popover.Content
                    side="bottom"
                    sideOffset={8}
                    align="start"
                    className={`
                        w-[var(--radix-popover-trigger-width)] max-h-96 overflow-hidden 
                        rounded-xl bg-card border border-default shadow-xl z-50
                        data-[state=open]:animate-in data-[state=closed]:animate-out 
                        data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 
                        data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95
                        data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2
                    `}
                >
                    {/* Search Input */}
                    <div className="relative border-b border-default bg-card/50">
                        <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search options..."
                            className="w-full border-none bg-transparent py-3.5 pl-11 pr-4 text-sm text-primary placeholder:text-secondary focus:ring-0 focus:outline-none"
                        />
                        {query && (
                            <button
                                onClick={() => setQuery('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-primary transition-colors"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>

                    {/* Selected Items Display */}
                    {value.length > 0 && (
                        <div className="p-3 bg-cogitx-purple-50/30 dark:bg-cogitx-purple-900/10 border-b border-default">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-medium text-secondary uppercase tracking-wide">
                                    Selected ({value.length})
                                </span>
                                <button
                                    onClick={handleRemoveAll}
                                    className="text-xs text-cogitx-purple-600 hover:text-cogitx-purple-700 dark:text-cogitx-purple-400 dark:hover:text-cogitx-purple-300 font-medium transition-colors"
                                >
                                    Clear all
                                </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {value.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex items-center gap-1.5 bg-cogitx-purple-100 dark:bg-cogitx-purple-900/40 text-cogitx-purple-800 dark:text-cogitx-purple-200 rounded-lg px-2.5 py-1.5 text-xs font-medium"
                                    >
                                        <span className="max-w-[120px] truncate">{item.name}</span>
                                        <button
                                            onClick={() => handleSelect(item)}
                                            className="text-cogitx-purple-600 dark:text-cogitx-purple-400 hover:text-cogitx-purple-800 dark:hover:text-cogitx-purple-100 transition-colors"
                                        >
                                            <X size={12} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Options List */}
                    <div className="max-h-64 overflow-y-auto">
                        {displayOptions.length > 0 ? (
                            <div className="py-1">
                                {displayOptions.map((option) => {
                                    const isSelected = value.some((v) => v.id === option.id);
                                    return (
                                        <div
                                            key={option.id}
                                            onClick={() => handleSelect(option)}
                                            className={`
                                                relative flex cursor-pointer select-none items-center 
                                                py-2.5 pl-11 pr-4 transition-all duration-150
                                                hover:bg-hover group
                                                ${isSelected ? 'bg-cogitx-purple-50/50 dark:bg-cogitx-purple-900/20' : ''}
                                            `}
                                        >
                                            <span className={`
                                                block truncate transition-colors
                                                ${isSelected
                                                    ? 'font-semibold text-cogitx-purple-700 dark:text-cogitx-purple-300'
                                                    : 'font-normal text-primary group-hover:text-primary'
                                                }
                                            `}>
                                                {option.name}
                                            </span>
                                            {isSelected && (
                                                <span className="absolute inset-y-0 left-0 flex items-center pl-3">
                                                    <div className="bg-cogitx-purple-500 text-white rounded-sm p-0.5">
                                                        <Check className="h-3 w-3" aria-hidden="true" />
                                                    </div>
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="py-8 text-center">
                                <div className="text-secondary text-sm">
                                    {query ? (
                                        <>
                                            <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                                            <p>No results found for "{query}"</p>
                                            <p className="text-xs mt-1 opacity-75">Try adjusting your search</p>
                                        </>
                                    ) : (
                                        <>
                                            <div className="animate-pulse">
                                                <div className="h-4 w-16 bg-secondary/20 rounded mx-auto"></div>
                                            </div>
                                            <p className="mt-2">Loading options...</p>
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}