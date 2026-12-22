import { useState, useEffect } from "react";
import { useToast } from "./ToastProvider";

interface FeedbackModalProps {
    isOpen: boolean;
    onClose: () => void;
    setIsDownvoted: React.Dispatch<React.SetStateAction<boolean>>;
    isDownvoted: boolean;
    onSubmit: (rating_message: string) => Promise<void> | void;
}

// Tags relevant to a SQL/Data Chatbot
const FEEDBACK_TAGS = [
    "Incorrect Data",
    "Formatting Issue",
    "Slow Response",
    "Irrelevant Answer"
];

const FeedbackModal: React.FC<FeedbackModalProps> = ({ isOpen, onClose, setIsDownvoted, isDownvoted, onSubmit }) => {
    const [message, setMessage] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { toast } = useToast();

    // Reset state when modal opens
    useEffect(() => {
        if (isOpen) {
            setMessage('');
            setIsSubmitting(false);
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const handleSubmit = async () => {
        setIsSubmitting(true);
        try {
            // Passing '0' as the rating since this is a downvote/negative feedback modal
            await onSubmit(message);
            toast.info("Thank you for your feedback!");
            setIsDownvoted(!isDownvoted);
            onClose();
        } catch (error) {
            console.error("Failed to submit feedback", error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleTagClick = (tag: string) => {
        setMessage((prev) => {
            const trimmed = prev.trim();
            // If empty, just add tag. If text exists, append with a comma or space.
            return trimmed.length > 0 ? `${trimmed}, ${tag}` : tag;
        });
    };

    // Prevents modal from closing when clicking inside the panel
    const handlePanelClick = (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => e.stopPropagation();

    return (
        // Backdrop using your 'blur-overlay' class
        <div
            className="fixed inset-0 z-50 flex items-center justify-center blur-overlay"
            onClick={onClose}
        >
            {/* Modal Panel */}
            <div
                className="bg-card border border-default rounded-lg shadow-lg p-6 w-full max-w-md mx-4 animate-in fade-in zoom-in-95 duration-200"
                onClick={handlePanelClick}
            >
                <div className="mb-5">
                    <h3 className="text-xl font-bold text-primary">Report Issue</h3>
                    <p className="text-secondary text-sm mt-1">
                        Help us improve the AI's accuracy. What went wrong with this response?
                    </p>
                </div>

                {/* Input Field (Textarea) */}
                <div className="space-y-3">
                    <textarea
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="e.g., The revenue calculation for March seems incorrect..."
                        className="w-full h-32 bg-input border border-default rounded-lg px-4 py-3 text-primary text-sm placeholder-gray-400 focus-ring-gold resize-none transition-shadow"
                        autoFocus
                    />
                </div>

                {/* Auto Tags */}
                <div className="mt-4">
                    <p className="text-xs font-semibold text-secondary mb-2 uppercase tracking-wider">
                        Quick Tags
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {FEEDBACK_TAGS.map((tag) => (
                            <button
                                key={tag}
                                onClick={() => handleTagClick(tag)}
                                className="text-xs bg-secondary hover:bg-hover border border-default text-secondary hover:text-primary px-3 py-1.5 rounded-full transition-all duration-200 cursor-pointer active:scale-95"
                            >
                                {tag}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Action Buttons */}
                <div className="flex justify-end items-center space-x-3 mt-8 pt-4 border-t border-default">
                    <button
                        onClick={onClose}
                        className="cursor-pointer px-4 py-2 rounded-md text-sm font-medium text-secondary hover:bg-hover hover:text-primary transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSubmit}
                        disabled={isSubmitting}
                        className="px-4 py-2 rounded-md text-sm font-bold text-white bg-cogitx-purple hover:bg-cogitx-purple-hover focus-ring-gold disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer transition-all shadow-sm"
                    >
                        {isSubmitting ? (
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 border-2 border-t-transparent border-white rounded-full animate-spin" />
                                <span>Submitting...</span>
                            </div>
                        ) : (
                            "Submit Report"
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default FeedbackModal;