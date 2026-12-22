import React, { useState, useEffect } from 'react';
import { Menu } from 'lucide-react';

interface PageHeaderProps {
    onToggleSidebar?: () => void;
    leftContent?: React.ReactNode;
    rightContent?: React.ReactNode;
    title?: string;
}

const PageHeader: React.FC<PageHeaderProps> = ({
    onToggleSidebar,
    leftContent,
    rightContent,
    title
}) => {
    const [isScrolled, setIsScrolled] = useState(false);

    useEffect(() => {
        // This listener detects scrolling in any child element (like your chat container)
        const handleScroll = (e: Event) => {
            const target = e.target as HTMLElement;
            // If the element has scrolled more than 10px
            if (target.scrollTop > 10) {
                setIsScrolled(true);
            } else {
                setIsScrolled(false);
            }
        };

        // 'true' uses the capture phase, allowing us to detect scrolls on nested divs
        window.addEventListener('scroll', handleScroll, true);
        return () => window.removeEventListener('scroll', handleScroll, true);
    }, []);

    return (
        <header
            className={`h-16 flex items-center justify-between px-4 shrink-0 z-30 sticky top-0 transition-all duration-300
                ${isScrolled
                    ? 'bg-primary backdrop-blur-lg shadow-[0_4px_12px_rgba(0,0,0,0.05)] border-b border-default'
                    : 'bg-transparent border-b border-transparent shadow-none'
                }`}
        >
            {/* Left Side: flex-shrink-0 ensures the title stays readable */}
            <div className="flex items-center gap-2 min-w-0 flex-shrink-0">
                <button
                    onClick={onToggleSidebar}
                    className="md:hidden p-2 -ml-2 rounded-lg text-secondary hover:bg-hover shrink-0 cursor-pointer"
                >
                    <Menu size={20} />
                </button>

                <div className="min-w-0 max-w-[85%] sm:max-w-full">
                    {leftContent ? (
                        <div className="flex items-center gap-2">
                            {leftContent}
                        </div>
                    ) : (
                        <h1 className="md:text-xl text-lg font-semibold  text-primary truncate tracking-tight ">
                            {title}
                        </h1>
                    )}
                </div>
            </div>

            {/* Right Side: flex-1 and min-w-0 allows it to shrink intelligently */}
            <div className="flex-1 flex justify-end min-w-0 md:ml-4 ml-1">
                {rightContent}
            </div>
        </header>
    );
};

export default PageHeader;