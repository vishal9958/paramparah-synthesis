import { ArrowUp, CircleStop, Mic, MicOff } from 'lucide-react';
import { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import { createPortal } from 'react-dom';
import useContextStore from '../../store/contextStore';
// import { useChatStore } from '../../store/chatStore';
import { debounce } from '../../utils/debounce';
import ConfirmationModal from '../ui/ConfirmationModal';
// import AnswerSourceMenu from './AnswerSourceMenu';

interface SmartChatInputProps {
    onSendMessage: (message: string) => void;
    message: string;
    setMessage: React.Dispatch<React.SetStateAction<string>>;
    isLoading: boolean;
    // While a response is being generated (isLoading), the Send button turns into a Stop button
    // that asks for confirmation and then calls this. Omit it to keep the plain loading spinner.
    onStop?: () => void;
    placeholder?: string;
}

export interface ChatInputRef {
    focus: () => void;
}

interface MentionState {
    isActive: boolean;
    startPos: number;
    searchTerm: string;
}

interface CombinedSuggestion {
    id: string;
    name: string;
    dimensionKey: string;
    dimensionLabel: string;
}

// Small deterministic palette so badge color scales to however many searchable
// dimensions a workspace exposes, instead of a hardcoded 2-color campaign/product
// scheme. Indexed by the dimension's position in the (session-cached) dimensions list.
const DIMENSION_COLORS = [
    'bg-purple-500/10 text-purple-600 border-purple-200',
    'bg-blue-500/10 text-blue-600 border-blue-200',
    'bg-emerald-500/10 text-emerald-600 border-emerald-200',
    'bg-amber-500/10 text-amber-600 border-amber-200',
    'bg-pink-500/10 text-pink-600 border-pink-200',
    'bg-cyan-500/10 text-cyan-600 border-cyan-200',
];

const SmartChatInput = forwardRef<ChatInputRef, SmartChatInputProps>(({
    onSendMessage,
    isLoading,
    onStop,
    message,
    setMessage,
    placeholder = "Ask a question about your data..."
}, ref) => {
    const [showStopConfirm, setShowStopConfirm] = useState(false);

    // The answer can finish (or fail) while the dialog is open — nothing left to stop, so close it
    // rather than leave the user confirming an action that no longer applies.
    useEffect(() => {
        if (!isLoading) setShowStopConfirm(false);
    }, [isLoading]);

    const [mentionState, setMentionState] = useState<MentionState>({
        isActive: false,
        startPos: -1,
        searchTerm: ''
    });
    const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1);
    const [isListening, setIsListening] = useState(false);
    const [speechSupported, setSpeechSupported] = useState(false);
    const [selectedEntities, setSelectedEntities] = useState<{ name: string, type: string }[]>([]);

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const suggestionBoxRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const recognitionRef = useRef<any>(null);

    const {
        dimensions,
        dimensionsLoaded,
        fetchingDimensions,
        fetchDimensions,
        valuesByDimension,
        fetchingValuesByDimension,
        fetchDimensionValues,
    } = useContextStore();
    // const { sourceType, selectedDocumentName, setSourceType, setSelectedDocumentName } = useChatStore();

    // Expose focus method to parent component
    useImperativeHandle(ref, () => ({
        focus: () => {
            textareaRef.current?.focus();
        }
    }));
    // Initialize speech recognition
    useEffect(() => {
        if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
            const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
            const recognition = new SpeechRecognition();

            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.lang = 'en-US';

            recognition.onstart = () => {
                setIsListening(true);
            };

            recognition.onresult = (event: any) => {
                let interimTranscript = '';
                let finalTranscript = '';

                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const transcript = event.results[i][0].transcript;
                    if (event.results[i].isFinal) {
                        finalTranscript += transcript + ' ';
                    } else {
                        interimTranscript += transcript;
                    }
                }

                if (finalTranscript) {
                    setMessage(prev => {
                        const newMessage = prev + finalTranscript;
                        setTimeout(() => {
                            if (textareaRef.current) {
                                const newPos = newMessage.length;
                                textareaRef.current.setSelectionRange(newPos, newPos);
                                const newMentionState = parseMentionTrigger(newMessage, newPos);
                                setMentionState(newMentionState);
                            }
                        }, 0);
                        return newMessage;
                    });
                }
            };

            recognition.onerror = (event: any) => {
                console.error('Speech recognition error:', event.error);
                if (event.error === 'no-speech' || event.error === 'aborted') {
                    setIsListening(false);
                } else {
                    alert(`Speech recognition error: ${event.error}`);
                    setIsListening(false);
                }
            };

            recognition.onend = () => {
                setIsListening(false);
            };

            recognitionRef.current = recognition;
            setSpeechSupported(true);
        }

        return () => {
            if (recognitionRef.current) {
                recognitionRef.current.stop();
            }
        };
    }, []);

    const toggleSpeechRecognition = () => {
        if (!recognitionRef.current) return;

        if (isListening) {
            recognitionRef.current.stop();
            setIsListening(false);
        } else {
            try {
                recognitionRef.current.start();
            } catch (error) {
                console.error('Error starting speech recognition:', error);
            }
        }
    };

    // Auto-resize textarea
    const adjustTextareaHeight = () => {
        const textarea = textareaRef.current;
        if (textarea) {
            textarea.style.height = 'auto';
            textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
        }
    };

    useEffect(() => {
        adjustTextareaHeight();
    }, [message]);

    // Fetch the searchable-dimensions list as soon as the input mounts (page load),
    // not lazily on first "@" — the hint text below the input needs it too, and the
    // store caches it for the session so this only ever hits the network once.
    useEffect(() => {
        fetchDimensions();
    }, [fetchDimensions]);

    // Handle click outside to close suggestions
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                mentionState.isActive &&
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setMentionState({ isActive: false, startPos: -1, searchTerm: '' });
                setSelectedSuggestionIndex(-1);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [mentionState.isActive]);

    // Once the dimensions list has loaded (triggered on first @ activation, see
    // handleInputChange below), fetch an initial unfiltered value list for every
    // dimension so the dropdown isn't empty before the user types a search term.
    useEffect(() => {
        if (mentionState.isActive && dimensionsLoaded && !mentionState.searchTerm) {
            dimensions.forEach((dim) => {
                if (!valuesByDimension[dim.key]) {
                    fetchDimensionValues(dim.key, '');
                }
            });
        }
    }, [mentionState.isActive, mentionState.searchTerm, dimensionsLoaded, dimensions, valuesByDimension, fetchDimensionValues]);

    // Debounced fetch function — searches every currently-known dimension in
    // parallel, whatever the workspace's searchable set happens to be.
    const debouncedFetch = useCallback(
        debounce((searchTerm: string) => {
            useContextStore.getState().dimensions.forEach((dim) => {
                fetchDimensionValues(dim.key, searchTerm);
            });
        }, 300),
        [fetchDimensionValues]
    );

    // Parse message for @ mention trigger
    const parseMentionTrigger = (text: string, cursorPos: number): MentionState => {
        // Find the last @ symbol before cursor
        const textBeforeCursor = text.substring(0, cursorPos);
        const lastAtIndex = textBeforeCursor.lastIndexOf('@');

        // If no @ found
        if (lastAtIndex === -1) {
            return { isActive: false, startPos: -1, searchTerm: '' };
        }

        // Check if @ is at start or preceded by whitespace
        const charBeforeAt = lastAtIndex > 0 ? text[lastAtIndex - 1] : ' ';
        if (charBeforeAt !== ' ' && charBeforeAt !== '\n' && lastAtIndex !== 0) {
            return { isActive: false, startPos: -1, searchTerm: '' };
        }

        // Extract search term (everything after @ until cursor)
        const searchTerm = text.substring(lastAtIndex + 1, cursorPos);

        // Check if there's another @ symbol in the search term (user started a new mention)
        if (searchTerm.includes('@')) {
            return { isActive: false, startPos: -1, searchTerm: '' };
        }

        // Check if the search term ends with double space or newline (user wants to exit mention)
        if (searchTerm.endsWith('  ') || searchTerm.includes('\n')) {
            return { isActive: false, startPos: -1, searchTerm: '' };
        }

        return {
            isActive: true,
            startPos: lastAtIndex,
            searchTerm: searchTerm
        };
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const newMessage = e.target.value;
        const cursorPos = e.target.selectionStart || 0;

        setMessage(newMessage);

        setTimeout(() => {
            const actualCursorPos = textareaRef.current?.selectionStart || cursorPos;
            const newMentionState = parseMentionTrigger(newMessage, actualCursorPos);

            setMentionState(newMentionState);
            setSelectedSuggestionIndex(-1);

            // Fetch filtered suggestions if searching
            if (newMentionState.isActive && newMentionState.searchTerm) {
                debouncedFetch(newMentionState.searchTerm);
            }
        }, 0);
    };

    // Combine and filter suggestions across every searchable dimension
    const getCombinedSuggestions = (): CombinedSuggestion[] => {
        if (!mentionState.isActive) return [];

        const combined: CombinedSuggestion[] = dimensions.flatMap((dim) =>
            (valuesByDimension[dim.key] || []).map((v) => ({
                id: v.id,
                name: v.name,
                dimensionKey: dim.key,
                dimensionLabel: dim.label,
            }))
        );

        // Filter based on search term
        if (!mentionState.searchTerm) {
            return combined.slice(0, 20); // Show first 20 items
        }

        const searchLower = mentionState.searchTerm.toLowerCase();
        return combined
            .filter(item => item.name.toLowerCase().includes(searchLower))
            .slice(0, 20);
    };

    const insertMention = (suggestion: CombinedSuggestion) => {
        if (!mentionState.isActive) return;

        const beforeMention = message.substring(0, mentionState.startPos);
        const afterCursor = message.substring(textareaRef.current?.selectionStart || 0);

        // 1. Update the visible message
        const newMessage = beforeMention + suggestion.name + ' ' + afterCursor;
        setMessage(newMessage);

        // 2. Record this entity so we can tag it during handleSend
        setSelectedEntities(prev => [...prev, { name: suggestion.name, type: suggestion.dimensionKey }]);

        setMentionState({ isActive: false, startPos: -1, searchTerm: '' });
        setSelectedSuggestionIndex(-1);

        setTimeout(() => {
            if (textareaRef.current) {
                textareaRef.current.focus();
                const newPos = beforeMention.length + suggestion.name.length + 1;
                textareaRef.current.setSelectionRange(newPos, newPos);
            }
        }, 0);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        const suggestions = getCombinedSuggestions();

        if (mentionState.isActive && suggestions.length > 0) {
            switch (e.key) {
                case 'ArrowDown':
                    e.preventDefault();
                    setSelectedSuggestionIndex(prev =>
                        prev < suggestions.length - 1 ? prev + 1 : 0
                    );
                    break;

                case 'ArrowUp':
                    e.preventDefault();
                    setSelectedSuggestionIndex(prev =>
                        prev > 0 ? prev - 1 : suggestions.length - 1
                    );
                    break;

                case 'Tab':
                case 'Enter':
                    if (selectedSuggestionIndex >= 0) {
                        e.preventDefault();
                        insertMention(suggestions[selectedSuggestionIndex]);
                        return;
                    }
                    break;

                case 'Escape':
                    e.preventDefault();
                    setMentionState({ isActive: false, startPos: -1, searchTerm: '' });
                    setSelectedSuggestionIndex(-1);
                    break;
            }
        }

        // Handle regular Enter to send message
        if (e.key === 'Enter' && !e.shiftKey && !mentionState.isActive) {
            e.preventDefault();
            handleSend();
        }
    };

    const handleSend = () => {
        if (message.trim() && !isLoading) {
            let enrichedMessage = message.trim();

            // Replace occurrences of selected entities with tagged versions
            const uniqueEntities = [...selectedEntities].sort((a, b) => b.name.length - a.name.length);

            const pattern = uniqueEntities
                .map(e => e.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                .join('|');

            const regex = new RegExp(pattern, 'g');

            enrichedMessage = enrichedMessage.replace(regex, (match) => {
                const entity = uniqueEntities.find(e => e.name === match);
                return entity ? `[[${entity.name}|${entity.type}]]` : match;
            });

            if (isListening && recognitionRef.current) {
                recognitionRef.current.stop();
            }

            // Send the enriched version to the API
            onSendMessage(enrichedMessage);

            // Reset states
            setMessage('');
            setSelectedEntities([]); // Clear entities for next message
            setMentionState({ isActive: false, startPos: -1, searchTerm: '' });
        }
    };

    const getSuggestionBoxStyle = () => {
        if (!textareaRef.current || !mentionState.isActive) return {};

        return {
            position: 'absolute' as const,
            bottom: '100%',
            left: '0px',
            right: '0px',
            marginBottom: '8px',
            zIndex: 1000
        };
    };

    const suggestions = getCombinedSuggestions();

    return (
        <div className="relative" ref={containerRef}>
            <div className="border border-default rounded-xl bg-input focus-within:border-cogitx-purple-500 transition-all duration-200">
                {/*<div className="flex items-center gap-2 px-2.5 pt-2 pb-1.5 sm:px-3 border-b border-default/50">
                    <AnswerSourceMenu
                        sourceType={sourceType}
                        selectedDocument={selectedDocumentName}
                        onSourceTypeChange={setSourceType}
                        onDocumentChange={setSelectedDocumentName}
                        disabled={isLoading}
                    />
                </div>*/}
                <div className="relative flex items-start overflow-hidden rounded-b-xl">
                    <textarea
                        ref={textareaRef}
                        value={message}
                        onChange={handleInputChange}
                        onKeyDown={handleKeyDown}
                        placeholder={isLoading ? "Draft your next question while this one is answered" : placeholder}
                        className="flex-1 w-full scrollbar-cogitx-thin py-3 px-3 sm:py-4 sm:px-4 pr-20 sm:pr-24 text-primary placeholder:text-secondary bg-transparent border-none focus:outline-none resize-none max-h-30 sm:max-h-35 text-sm sm:text-base leading-normal overflow-y-auto placeholder:leading-[1.2]"
                        rows={1}
                        // Stays editable while an answer is generated (the next question can be drafted);
                        // only sending is held back (handleSend, and the Send button turning into Stop).
                        style={{
                            minHeight: '48px',
                            lineHeight: '20px',
                            paddingTop: '14px',
                            paddingBottom: '14px'
                        }}
                    />

                    {/* Microphone Button */}
                    {speechSupported && (
                        <button
                            onClick={toggleSpeechRecognition}
                            className={`absolute right-12 sm:right-14 sm:bottom-1 bottom-2 w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl transition-all duration-200 focus:outline-none focus:ring-2 disabled:opacity-40 disabled:cursor-not-allowed ${isListening
                                ? 'bg-red-500 hover:bg-red-600 text-white animate-pulse focus:ring-red-500'
                                : 'bg-secondary hover:bg-hover text-primary focus:ring-cogitx-purple-500'
                                }`}
                            title={isListening ? "Stop recording" : "Start voice input"}
                        >
                            {isListening ? (
                                <MicOff size={16} className="sm:hidden" />
                            ) : (
                                <Mic size={16} className="sm:hidden" />
                            )}
                            {isListening ? (
                                <MicOff size={18} className="hidden sm:block" />
                            ) : (
                                <Mic size={18} className="hidden sm:block" />
                            )}
                        </button>
                    )}

                    {/* Send / Stop Button — while a response is generating, this is where the user
                        stops it (after a confirmation); otherwise it sends. */}
                    {isLoading && onStop ? (
                        <button
                            type="button"
                            onClick={() => setShowStopConfirm(true)}
                            className="group absolute right-2 sm:bottom-1 bottom-2 w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl bg-cogitx-purple text-white shadow-sm transition-all duration-200 hover:bg-cogitx-purple-hover hover:shadow-md active:scale-95 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cogitx-purple-500"
                            title="Stop generating"
                            aria-label="Stop generating"
                        >
                            {/* A spinning arc around the stop square: still working, and this stops it. */}
                            <span
                                aria-hidden="true"
                                className="absolute inset-1 sm:inset-1.5 rounded-full border-2 border-white/25 border-t-white animate-spin"
                            />
                            <span
                                aria-hidden="true"
                                className="relative h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-[3px] bg-white transition-transform duration-200 group-hover:scale-110"
                            />
                        </button>
                    ) : (
                        <button
                            onClick={handleSend}
                            disabled={isLoading || !message.trim()}
                            className="absolute right-2 sm:bottom-1 bottom-2 w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl bg-cogitx-purple text-white transition-all duration-200 hover:bg-cogitx-purple-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                            title={isLoading ? "Sending..." : "Send message"}
                        >
                            {isLoading ? (
                                <div className="w-3 h-3 sm:w-4 sm:h-4 border-2 border-t-transparent border-white rounded-full animate-spin" />
                            ) : (
                                <>
                                    <ArrowUp size={16} className="sm:hidden" />
                                    <ArrowUp size={18} className="hidden sm:block" />
                                </>
                            )}
                        </button>
                    )}
                </div>
            </div>

            {/* Portalled to <body>: the page wraps this input in a `backdrop-blur` element, and a backdrop-filter
                ancestor becomes the containing block of `position: fixed` children, which would pin the dialog to
                the input box instead of centring it on the screen. */}
            {createPortal(
                <ConfirmationModal
                    isOpen={showStopConfirm}
                    onClose={() => setShowStopConfirm(false)}
                    onConfirm={() => {
                        setShowStopConfirm(false);
                        onStop?.();
                    }}
                    title="Stop generating?"
                    message="The answer written so far will be kept. You can ask again or regenerate it afterwards."
                    confirmText="Stop generating"
                    cancelText="Keep generating"
                    variant="brand"
                    icon={CircleStop}
                />,
                document.body
            )}

            {/* Listening Indicator */}
            {isListening && (
                <div className="absolute -top-10 left-0 right-0 flex items-center justify-center">
                    <div className="bg-red-500 text-white px-4 py-2 rounded-lg shadow-lg flex items-center gap-2 text-sm">
                        <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                        <span>Listening...</span>
                    </div>
                </div>
            )}

            {/* Mention Suggestions Dropdown */}
            {mentionState.isActive && (
                <div
                    ref={suggestionBoxRef}
                    style={getSuggestionBoxStyle()}
                    className="bg-card border border-default rounded-lg shadow-lg max-h-72 overflow-y-auto backdrop-blur-sm z-20"
                    onMouseDown={(e) => e.preventDefault()}
                >
                    {/* Header Section */}
                    <div className="px-4 py-3 border-b border-default/30 bg-secondary/30">
                        <div className="flex justify-between items-start">
                            <div>
                                <span className="text-cogitx-purple font-bold flex items-center gap-2 text-xs">
                                    🎯 Suggestions
                                </span>
                                {mentionState.searchTerm && (
                                    <span className="text-secondary text-[10px] mt-0.5 block">
                                        Searching for "{mentionState.searchTerm}"
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Suggestions List */}
                    {suggestions.length === 0 ? (
                        <div className="flex items-center justify-center px-4 py-3 text-xs text-secondary">
                            {fetchingDimensions || Object.values(fetchingValuesByDimension).some(Boolean)
                                ? 'Loading suggestions...'
                                : 'No suggestions found.'}
                        </div>
                    ) : (
                        <div className="py-1">
                            {suggestions.map((item, index) => {
                                // Color/short-code keyed by the dimension's position in the
                                // (session-cached) dimensions list, so it scales to N dimensions
                                // instead of a hardcoded 2-color campaign/product scheme.
                                const dimIndex = dimensions.findIndex((d) => d.key === item.dimensionKey);
                                const colorClass = DIMENSION_COLORS[Math.max(dimIndex, 0) % DIMENSION_COLORS.length];
                                const shortCode = item.dimensionLabel.slice(0, 2).toUpperCase();
                                const typeLabel = item.dimensionLabel;
                                return (
                                    <div
                                        key={`${item.dimensionKey}-${item.id}`}
                                        className={`
                        group px-3 py-2.5 cursor-pointer text-sm transition-all duration-150 border-l-2 flex items-center gap-3
                        ${index === selectedSuggestionIndex
                                                ? 'bg-cogitx-purple/10 border-cogitx-purple'
                                                : 'border-transparent hover:bg-hover'
                                            }
                    `}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => insertMention(item)}
                                        onMouseEnter={() => setSelectedSuggestionIndex(index)}
                                    >
                                        {/* 1. Icon Box: Fixed width, showing Initials only */}
                                        <div className={`
                        w-8 h-8 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 tracking-wider border
                        ${colorClass}
                        ${index === selectedSuggestionIndex ? 'bg-white shadow-sm' : ''}
                    `}>
                                            {shortCode}
                                        </div>

                                        {/* 2. Content Area */}
                                        <div className="flex-1 min-w-0 flex flex-col justify-center">
                                            <div className="flex justify-between items-center w-full">
                                                {/* Name */}
                                                <span className={`truncate font-medium ${index === selectedSuggestionIndex ? 'text-primary' : 'text-secondary group-hover:text-primary'}`}>
                                                    {item.name}
                                                </span>

                                                {/* Type Badge (Moved here to prevent overflow) */}
                                                <span className={`
                                text-[10px] px-1.5 py-0.5 rounded ml-2 whitespace-nowrap uppercase tracking-wide
                                ${index === selectedSuggestionIndex ? 'opacity-100' : 'opacity-60'}
                                ${colorClass}
                            `}>
                                                    {typeLabel}
                                                </span>
                                            </div>
                                        </div>

                                        {/* 3. Selection Indicator (Subtle arrow) */}
                                        {index === selectedSuggestionIndex && (
                                            <span className="text-cogitx-purple text-sm shrink-0">↵</span>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {suggestions.length === 10 && (
                        <div className="px-4 py-2 text-xs text-secondary bg-secondary/30 border-t border-default/30">
                            <div className="flex items-center gap-2 opacity-80">
                                <span className="animate-pulse">💡</span>
                                <span>Keep typing to refine results...</span>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
});

SmartChatInput.displayName = 'SmartChatInput';

export default SmartChatInput;