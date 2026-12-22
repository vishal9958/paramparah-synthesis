// src/components/ui/ConfirmationModal.tsx
import { useEffect, useRef } from 'react';
import { X, AlertTriangle, Trash2, CheckCircle, Info, type LucideIcon } from 'lucide-react';

// 'brand' is the app's own look (the cogitx-purple / btn-black theme tokens): for confirmations that are
// neither destructive nor a warning, so they don't borrow red / yellow / green / blue.
export type ModalVariant = 'danger' | 'warning' | 'success' | 'info' | 'brand';

interface ConfirmationModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: ModalVariant;
    // Replaces the variant's default icon.
    icon?: LucideIcon;
    isLoading?: boolean;
    children?: React.ReactNode;
}

const variantConfig = {
    danger: {
        icon: Trash2,
        iconBg: 'bg-red-100 dark:bg-red-900/20',
        iconColor: 'text-red-600 dark:text-red-400',
        confirmButton: 'bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700',
        titleColor: 'text-red-900 dark:text-red-100'
    },
    warning: {
        icon: AlertTriangle,
        iconBg: 'bg-yellow-100 dark:bg-yellow-900/20',
        iconColor: 'text-yellow-600 dark:text-yellow-400',
        confirmButton: 'bg-yellow-600 hover:bg-yellow-700 dark:bg-yellow-600 dark:hover:bg-yellow-700',
        titleColor: 'text-yellow-900 dark:text-yellow-100'
    },
    success: {
        icon: CheckCircle,
        iconBg: 'bg-green-100 dark:bg-green-900/20',
        iconColor: 'text-green-600 dark:text-green-400',
        confirmButton: 'bg-green-600 hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700',
        titleColor: 'text-green-900 dark:text-green-100'
    },
    info: {
        icon: Info,
        iconBg: 'bg-blue-100 dark:bg-blue-900/20',
        iconColor: 'text-blue-600 dark:text-blue-400',
        confirmButton: 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-700',
        titleColor: 'text-blue-900 dark:text-blue-100'
    },
    brand: {
        icon: Info,
        iconBg: 'bg-cogitx-purple-100 dark:bg-cogitx-purple-500/30',
        iconColor: 'text-cogitx-purple-500 dark:text-cogitx-purple-200',
        confirmButton: 'bg-btn-black hover:bg-btn-black-hover focus:ring-cogitx-purple-500',
        titleColor: 'text-primary'
    }
};

const ConfirmationModal = ({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    variant = 'danger',
    icon,
    isLoading = false,
    children
}: ConfirmationModalProps) => {
    const modalRef = useRef<HTMLDivElement>(null);
    const cancelButtonRef = useRef<HTMLButtonElement>(null);

    const config = variantConfig[variant];
    const IconComponent = icon ?? config.icon;

    // Handle escape key and focus management
    useEffect(() => {
        if (!isOpen) return;

        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isLoading) {
                onClose();
            }
        };

        // Focus the cancel button when modal opens
        if (cancelButtonRef.current) {
            cancelButtonRef.current.focus();
        }

        document.addEventListener('keydown', handleEscape);
        document.body.style.overflow = 'hidden';

        return () => {
            document.removeEventListener('keydown', handleEscape);
            document.body.style.overflow = 'unset';
        };
    }, [isOpen, onClose, isLoading]);

    const handleBackdropClick = (e: React.MouseEvent) => {
        if (e.target === e.currentTarget && !isLoading) {
            onClose();
        }
    };

    const handleConfirm = () => {
        if (!isLoading) {
            onConfirm();
        }
    };

    const handleCancel = () => {
        if (!isLoading) {
            onClose();
        }
    };

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 blur-overlay  animate-in fade-in duration-200"
            onClick={handleBackdropClick}
        >
            <div
                ref={modalRef}
                className="relative w-full max-w-md transform overflow-hidden rounded-lg bg-card border border-default shadow-lg transition-all animate-in zoom-in-95 duration-200"
                role="dialog"
                aria-modal="true"
                aria-labelledby="modal-title"
                aria-describedby="modal-description"
            >
                {/* Close button */}
                {!isLoading && (
                    <button
                        onClick={onClose}
                        className="cursor-pointer absolute right-4 top-4 rounded-full p-1 text-secondary  hover:bg-hover transition-colors focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500"
                        aria-label="Close modal"
                    >
                        <X size={20} />
                    </button>
                )}

                {/* Content */}
                <div className="p-6">
                    {/* Icon */}
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full mb-4">
                        <div className={`flex h-12 w-12 items-center justify-center rounded-full ${config.iconBg}`}>
                            <IconComponent className={`h-6 w-6 ${config.iconColor}`} />
                        </div>
                    </div>

                    {/* Title */}
                    <h3
                        id="modal-title"
                        className={`text-center text-lg font-semibold mb-2 ${config.titleColor}`}
                    >
                        {title}
                    </h3>

                    {/* Message */}
                    <p
                        id="modal-description"
                        className="text-center text-secondary text-sm leading-relaxed mb-6"
                    >
                        {message}
                    </p>

                    {/* Custom children content */}
                    {children && (
                        <div className="mb-6">
                            {children}
                        </div>
                    )}

                    {/* Action buttons */}
                    <div className="flex flex-col-reverse sm:flex-row sm:justify-center gap-3">
                        <button
                            ref={cancelButtonRef}
                            onClick={handleCancel}
                            disabled={isLoading}
                            className="cursor-pointer flex-1 sm:flex-none px-6 py-2.5 text-sm font-medium text-secondary bg-secondary hover:bg-hover rounded-xl transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-cogitx-purple-500 focus:ring-offset-2 focus:ring-offset-card disabled:opacity-50 disabled:cursor-not-allowed min-w-[100px]"
                        >
                            {cancelText}
                        </button>
                        <button
                            onClick={handleConfirm}
                            disabled={isLoading}
                            className={`flex-1 sm:flex-none px-6 py-2.5 text-sm font-medium text-white rounded-xl transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-card disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-w-[100px] flex items-center justify-center gap-2 ${config.confirmButton}`}
                        >
                            {isLoading ? (
                                <>
                                    <div className="w-4 h-4 border-2 border-t-transparent border-white rounded-full animate-spin" />
                                    <span>Processing...</span>
                                </>
                            ) : (
                                confirmText
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// Helper hook for easier modal state management
import { useState } from 'react';

export const useModal = () => {
    const [isOpen, setIsOpen] = useState(false);

    const openModal = () => setIsOpen(true);
    const closeModal = () => setIsOpen(false);

    return {
        isOpen,
        openModal,
        closeModal,
        setIsOpen
    };
};

export default ConfirmationModal;