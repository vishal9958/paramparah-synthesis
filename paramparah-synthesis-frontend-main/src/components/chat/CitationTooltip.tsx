// src/components/chat/CitationTooltip.tsx
import React, { useState, useRef, useEffect } from "react";
import { Info } from "lucide-react";

interface CitationTooltipProps {
    citation: string;
}

// Function to format citation text with proper styling for table names, code, etc.
const formatCitation = (text: string): React.ReactNode => {
    // Split by backticks to identify code/table names
    const parts = text.split(/(`[^`]+`)/g);

    return parts.map((part, index) => {
        // Check if this part is wrapped in backticks
        if (part.startsWith('`') && part.endsWith('`')) {
            const content = part.slice(1, -1);
            return (
                <code
                    key={index}
                    className="px-1.5 py-0.5 bg-cogitx-purple-50 text-cogitx-purple-700 rounded font-mono text-xs border border-cogitx-purple-100"
                >
                    {content}
                </code>
            );
        }
        return <span key={index}>{part}</span>;
    });
};

const CitationTooltip: React.FC<CitationTooltipProps> = ({ citation }) => {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    // Handle clicking outside to close the tooltip (Essential for Mobile)
    useEffect(() => {
        const handleClickOutside = (event: Event) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
            // Also listen for touchstart for better mobile responsiveness
            document.addEventListener('touchstart', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [isOpen]);

    const handleToggle = (e: React.MouseEvent) => {
        e.stopPropagation(); // Prevent triggering parent click events
        setIsOpen(!isOpen);
    };

    return (
        <div
            ref={containerRef}
            className="relative inline-block mt-3"
            onMouseEnter={() => setIsOpen(true)}
            onMouseLeave={() => setIsOpen(false)}
        >
            <div className="relative">
                {/* Citation Button */}
                <div
                    onClick={handleToggle}
                    className={`
                        flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium 
                        rounded-md cursor-pointer transition-all duration-200 ease-in-out
                        border
                        ${isOpen
                            ? 'bg-cogitx-purple-100 border-cogitx-purple-300 text-cogitx-purple-700'
                            : 'bg-cogitx-purple-50 border-cogitx-purple-200 text-cogitx-purple-600 hover:bg-cogitx-purple-100 hover:border-cogitx-purple-300 hover:text-cogitx-purple-700'
                        }
                    `}
                >
                    <Info className="w-3.5 h-3.5" />
                    <span>Citation</span>
                </div>

                {/* Tooltip */}
                <div
                    className={`
                        absolute bottom-full left-0 mb-2 w-80 z-50
                        transition-all duration-200 ease-in-out
                        ${isOpen ? 'opacity-100 visible translate-y-0' : 'opacity-0 invisible translate-y-1'}
                    `}
                >
                    <div className="relative bg-white dark:bg-gray-800 border border-cogitx-purple-200 rounded-lg shadow-xl p-4">
                        {/* Arrow */}
                        <div className="absolute top-full left-6 -mt-[1px]">
                            {/* Inner (Background color) */}
                            <div className="absolute top-0 left-0 border-8 border-transparent border-t-white dark:border-t-gray-800 z-10"></div>
                            {/* Outer (Border color) - shifted down slightly to create the border effect */}
                            <div className="absolute top-[1px] left-0 border-8 border-transparent border-t-cogitx-purple-200 z-0"></div>
                        </div>

                        {/* Content */}
                        <div className="space-y-2">
                            <div className="flex items-center gap-2 pb-2 border-b border-cogitx-purple-100 dark:border-gray-700">
                                <Info className="w-4 h-4 text-cogitx-purple-600" />
                                <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">Data Source</span>
                            </div>
                            <div className="text-xs leading-relaxed text-gray-600 dark:text-gray-300 space-y-1">
                                {formatCitation(citation)}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CitationTooltip;