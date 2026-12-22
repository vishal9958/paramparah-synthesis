import React, { useState, useEffect } from 'react';
import { X, Check, Mail } from 'lucide-react'; // Using lucide-react for consistent icons

interface ShareModalProps {
    shareLink?: string;
    onClose: () => void;
    selectedItem: {
        id: string;
        title: string;
    };
    shareViaEmail: () => Promise<void>;
    shareViaWhatsApp: () => Promise<void>;
}

const ShareModal: React.FC<ShareModalProps> = ({ onClose, selectedItem, shareLink, shareViaEmail, shareViaWhatsApp }) => {
    // State to manage the visual feedback for the copy button
    const [isCopied, setIsCopied] = useState(false);

    // Function to handle copying text to the clipboard
    const copyToClipboard = (text: string) => {
        if (!text || isCopied) return; // Prevent copying if no text or already copied

        navigator.clipboard.writeText(text);
        setIsCopied(true); // Trigger the visual feedback
    };

    // Reset the "Copied" state after a 2-second delay
    useEffect(() => {
        if (isCopied) {
            const timer = setTimeout(() => {
                setIsCopied(false);
            }, 2000);

            // Cleanup the timer if the component unmounts
            return () => clearTimeout(timer);
        }
    }, [isCopied]);

    return (
        <div className="fixed inset-0 blur-overlay  flex items-center justify-center z-9999 p-4">
            <div className="bg-card rounded-lg shadow-lg max-w-md w-full">
                {/* Modal Header */}
                <div className="px-6 py-4 border-b border-default flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-primary">Share Chart</h3>
                    <button
                        onClick={onClose}
                        className="cursor-pointer hover:bg-hover rounded-full p-1 text-secondary hover:text-primary transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Modal Body */}
                <div className="p-6">
                    <p className="text-secondary mb-5">
                        Share <span className="font-medium text-primary">"{selectedItem.title}"</span> with others
                    </p>

                    {/* Shareable Link Input and Copy Button */}
                    <div className="mb-6">
                        <label className="block text-sm font-medium text-primary mb-2">Shareable Link</label>
                        <div className="flex">
                            <input
                                type="text"
                                value={shareLink || 'Generating link...'}
                                readOnly
                                className="flex-1 bg-input border border-default rounded-l-lg px-3 py-2 text-primary text-sm focus:outline-none"
                            />
                            <button
                                onClick={() => copyToClipboard(shareLink || '')}
                                disabled={isCopied}
                                className={`cursor-pointer text-white px-4 py-2 rounded-r-lg text-sm font-medium transition-all duration-300 flex items-center justify-center w-28 ${isCopied
                                    ? 'bg-green-600'
                                    : 'bg-cogitx-purple hover:bg-cogitx-purple-600'
                                    }`}
                            >
                                {isCopied ? (
                                    <span className="flex items-center gap-2">
                                        <Check size={16} />
                                        Copied!
                                    </span>
                                ) : (
                                    'Copy Link'
                                )}
                            </button>
                        </div>
                    </div>

                    {/* Other Share Options */}
                    <div className="space-y-3">
                        <button
                            onClick={shareViaEmail}
                            className="cursor-pointer w-full flex items-center gap-3 p-3 bg-input hover:bg-hover rounded-lg transition-colors"
                        >
                            <Mail size={20} className="text-secondary" />
                            <span className="text-primary">Share via Email</span>
                        </button>

                        <button
                            onClick={shareViaWhatsApp}
                            className="cursor-pointer w-full flex items-center gap-3 p-3 bg-input hover:bg-hover rounded-lg transition-colors"
                        >
                            <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.890-5.335 11.893-11.893A11.821 11.821 0 0020.885 3.488" />
                            </svg>
                            <span className="text-primary">Share via WhatsApp</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ShareModal;