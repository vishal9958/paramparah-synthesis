import React, { useState, useEffect } from 'react';
import { Copy, Share2, ThumbsUp, ThumbsDown, Check } from 'lucide-react';
import { useToast } from '../ui/ToastProvider';
import FeedbackModal from '../ui/FeekbackDownModal';

interface MessageActionsProps {
    messageId: string;
    content: string;
    ratingReason?: string;
    onCopy?: () => void;
    onShare?: () => void;
    onUpvote?: (messageId: string) => void;
    onDownvote?: (rating_message?: string) => void;
    initialUpvoted?: boolean;
    initialDownvoted?: boolean;
    className?: string;
    showActionButton?: boolean;
}

const MessageActions: React.FC<MessageActionsProps> = ({
    messageId,
    content,
    onCopy,
    onShare,
    onUpvote,
    onDownvote,
    ratingReason,
    initialUpvoted = false,
    initialDownvoted = false,
    className = "",
    showActionButton = true
}) => {
    const [isUpvoted, setIsUpvoted] = useState(initialUpvoted);
    const [isDownvoted, setIsDownvoted] = useState(initialDownvoted);
    const [showTooltip, setShowTooltip] = useState<string | null>(null);
    const [isCopied, setIsCopied] = useState(false);
    const tooltipTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const copiedTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);


    const { toast } = useToast();

    // Hide tooltip when component loses focus or on window events
    useEffect(() => {
        const handleFocusOut = () => {
            clearTooltipTimeout();
            setShowTooltip(null);
        };
        const handleScroll = () => {
            clearTooltipTimeout();
            setShowTooltip(null);
        };
        const handleResize = () => {
            clearTooltipTimeout();
            setShowTooltip(null);
        };

        // Hide tooltip on various events that could disrupt the hover state
        window.addEventListener('focus', handleFocusOut);
        window.addEventListener('blur', handleFocusOut);
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleResize);
        document.addEventListener('click', handleFocusOut);

        return () => {
            window.removeEventListener('focus', handleFocusOut);
            window.removeEventListener('blur', handleFocusOut);
            window.removeEventListener('scroll', handleScroll, true);
            window.removeEventListener('resize', handleResize);
            document.removeEventListener('click', handleFocusOut);
            clearTooltipTimeout();
            clearCopiedTimeout();
        };
    }, []);

    const clearTooltipTimeout = () => {
        if (tooltipTimeoutRef.current) {
            clearTimeout(tooltipTimeoutRef.current);
            tooltipTimeoutRef.current = null;
        }
    };

    const clearCopiedTimeout = () => {
        if (copiedTimeoutRef.current) {
            clearTimeout(copiedTimeoutRef.current);
            copiedTimeoutRef.current = null;
        }
    };

    const hideTooltipWithDelay = (delay: number = 0) => {
        clearTooltipTimeout();
        if (delay > 0) {
            tooltipTimeoutRef.current = setTimeout(() => {
                setShowTooltip(null);
            }, delay);
        } else {
            setShowTooltip(null);
        }
    };

    const showTooltipWithDelay = (tooltip: string, delay: number = 100) => {
        clearTooltipTimeout();
        tooltipTimeoutRef.current = setTimeout(() => {
            setShowTooltip(tooltip);
        }, delay);
    };

    const handleCopy = async () => {
        // Hide tooltip immediately when button is clicked
        hideTooltipWithDelay(0);

        try {
            await navigator.clipboard.writeText(content);
            setIsCopied(true);
            onCopy?.();

            // Clear any existing timeout
            clearCopiedTimeout();

            // Reset after 2 seconds
            copiedTimeoutRef.current = setTimeout(() => {
                setIsCopied(false);
            }, 2000);
        } catch (error) {
            console.error('Failed to copy message:', error);
        }
    };

    const handleShare = () => {
        // Hide tooltip immediately when button is clicked
        hideTooltipWithDelay(0);
        onShare?.();
    };

    const handleUpvote = () => {
        // Hide tooltip immediately when button is clicked
        hideTooltipWithDelay(0);

        const newUpvoted = !isUpvoted;
        setIsUpvoted(newUpvoted);

        if (newUpvoted) {
            toast.info("Thanks for your feedback!");
        }

        // If upvoting, remove downvote
        if (newUpvoted && isDownvoted) {
            setIsDownvoted(false);
        }

        onUpvote?.(messageId);
    };

    const handleDownvote = () => {
        // Hide tooltip immediately when button is clicked
        hideTooltipWithDelay(0);

        const newDownvoted = !isDownvoted;


        if (newDownvoted) {
            setFeedbackModalOpen(true);
        } else {
            onDownvote?.();
            setIsDownvoted(newDownvoted);
        }

        // If downvoting, remove upvote
        if (newDownvoted && isUpvoted) {
            setIsUpvoted(false);
        }
    };

    const ActionButton = ({
        onClick,
        icon: Icon,
        tooltip,
        isActive = false,
        activeColor = "text-cogitx-purple",
        hoverColor = "hover:text-cogitx-purple"
    }: {
        onClick: () => void;
        icon: any;
        tooltip: string;
        isActive?: boolean;
        activeColor?: string;
        hoverColor?: string;
    }) => (
        <div className="relative group">
            <button
                onClick={() => {
                    // Clear tooltip immediately on click
                    hideTooltipWithDelay(0);
                    onClick();
                }}
                className={`
                    cursor-pointer p-1.5 rounded-md transition-all duration-200 
                    hover:bg-hover active:scale-95
                    ${isActive
                        ? `${activeColor} bg-cogitx-purple/10`
                        : `text-secondary ${hoverColor} hover:bg-input`
                    }
                `}
                onMouseEnter={() => showTooltipWithDelay(tooltip, 0)}
                onMouseLeave={() => hideTooltipWithDelay(0)}
                onFocus={() => showTooltipWithDelay(tooltip, 0)}
                onBlur={() => hideTooltipWithDelay(0)}
            >
                <Icon size={15} strokeWidth={2} />
            </button>

            {/* Tooltip */}
            {showTooltip === tooltip && (
                <div
                    className="absolute left-full ml-2 top-1/2 transform -translate-y-1/2 z-50 pointer-events-none animate-in fade-in-0 zoom-in-95 duration-150"
                    onMouseEnter={() => hideTooltipWithDelay(0)} // Hide if somehow mouse enters tooltip
                >
                    <div className="bg-card border border-default rounded-md px-2 py-1 shadow-lg text-xs text-primary whitespace-nowrap">
                        {tooltip === 'Copy message' && isCopied ? 'Copied!' : tooltip}
                        <div className="absolute right-full top-1/2 transform -translate-y-1/2 border-4 border-transparent border-r-card"></div>
                    </div>
                </div>
            )}
        </div>
    );

    return (
        <div className={`flex flex-row gap-1 ${className}`}>
            <ActionButton
                onClick={handleCopy}
                icon={isCopied ? Check : Copy}
                tooltip={isCopied ? "Copied!" : "Copy message"}
                isActive={isCopied}
                activeColor="text-green-600"
                hoverColor={isCopied ? "hover:text-green-600" : "hover:text-cogitx-purple"}
            />

            {showActionButton && <ActionButton
                onClick={handleShare}
                icon={Share2}
                tooltip="Share message"
            />}

            {showActionButton && <ActionButton
                onClick={handleUpvote}
                icon={ThumbsUp}
                tooltip="Good response"
                isActive={isUpvoted}
                activeColor="text-green-600"
                hoverColor="hover:text-green-600"
            />}

            {showActionButton && <ActionButton
                onClick={handleDownvote}
                icon={ThumbsDown}
                tooltip="Poor response"
                isActive={isDownvoted}
                activeColor="text-red-600"
                hoverColor="hover:text-red-600"
            />}

            {feedbackModalOpen && onDownvote && (
                <FeedbackModal
                    isOpen={feedbackModalOpen}
                    onClose={() => setFeedbackModalOpen(false)}
                    setIsDownvoted={setIsDownvoted}
                    isDownvoted={isDownvoted}
                    onSubmit={onDownvote}
                />
            )}
            {
                ratingReason && (
                    <div className="text-xs italic text-secondary mt-1">
                        Reason: {ratingReason}
                    </div>
                )
            }
        </div>
    );
};

export default MessageActions;