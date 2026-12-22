import {  Menu } from 'lucide-react';



interface ChatHeaderProps {
    title: string;
    onNewChat: () => void;
    onToggleSidebar: () => void;
}

const ChatHeader = ({ title, onToggleSidebar }: ChatHeaderProps) => {


    return (
        <header className="relative flex min-w-0 items-center justify-between px-4 md:px-6 py-3 md:py-4 bg-primary">
            {/* Left Side - Title and Mobile Menu */}
            <div className="flex items-center gap-3 md:gap-4 flex-1 min-w-0 overflow-hidden">
                {/* Mobile Sidebar Toggle */}
                <button
                    onClick={onToggleSidebar}
                    className="md:hidden flex items-center justify-center w-9 h-9 text-secondary hover:text-primary hover:bg-hover rounded-lg transition-all duration-200 flex-shrink-0"
                    aria-label="Open sidebar"
                >
                    <Menu size={20} />
                </button>

                {/* Title */}
                <div className="flex flex-col min-w-0 flex-1 overflow-hidden">
                    {/* Title */}
                    <h1 className="text-sm md:text-base font-semibold text-primary truncate">
                        {title}
                    </h1>
                </div>
            </div>

        </header>
    );
};

export default ChatHeader;