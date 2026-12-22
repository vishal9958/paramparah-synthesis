
import React, { useState, useEffect, createContext, useContext, type ReactNode } from 'react';
import { X, CheckCircle, XCircle, Info, AlertTriangle, type LucideIcon } from 'lucide-react';

// Types
interface ToastAction {
    label: string;
    onClick: () => void;
}

interface Toast {
    id: number;
    type: ToastType;
    message: string;
    title?: string;
    duration?: number; // 0 means persistent
    action?: ToastAction;
}

type ToastType = 'success' | 'error' | 'warning' | 'info' | 'cogitx';

type ToastPosition =
    | 'top-right'
    | 'top-left'
    | 'top-center'
    | 'bottom-right'
    | 'bottom-left'
    | 'bottom-center';

interface ToastConfig {
    icon: LucideIcon;
    bgClass: string;
    borderClass: string;
    iconClass: string;
    textClass: string;
    titleClass: string;
}

interface ToastContextType {
    toasts: Toast[];
    addToast: (toast: Omit<Toast, 'id'>) => number;
    removeToast: (id: number) => void;
    removeAllToasts: () => void;
}

interface ToastProviderProps {
    children: ReactNode;
    position?: ToastPosition;
    maxToasts?: number;
}

interface ToastComponentProps {
    toast: Toast;
    onRemove: (id: number) => void;
}

interface ToastContainerProps {
    position?: ToastPosition;
    maxToasts?: number;
}

interface ToastOptions {
    title?: string;
    duration?: number;
    action?: ToastAction;
}

interface UseToastReturn {
    toast: {
        success: (message: string, options?: ToastOptions) => number;
        error: (message: string, options?: ToastOptions) => number;
        warning: (message: string, options?: ToastOptions) => number;
        info: (message: string, options?: ToastOptions) => number;
        cogitx: (message: string, options?: ToastOptions) => number;
        custom: (options: Omit<Toast, 'id'>) => number;
    };
    removeToast: (id: number) => void;
    removeAllToasts: () => void;
}

// Toast Context for managing toasts globally
const ToastContext = createContext<ToastContextType | undefined>(undefined);

// Toast types and their configurations
const toastConfig: Record<ToastType, ToastConfig> = {
    success: {
        icon: CheckCircle,
        bgClass: 'bg-green-50 dark:bg-green-900/20',
        borderClass: 'border-green-200 dark:border-green-800',
        iconClass: 'text-green-600 dark:text-green-400',
        textClass: 'text-green-800 dark:text-green-200',
        titleClass: 'text-green-900 dark:text-green-100'
    },
    error: {
        icon: XCircle,
        bgClass: 'bg-red-50 dark:bg-red-900/20',
        borderClass: 'border-red-200 dark:border-red-800',
        iconClass: 'text-red-600 dark:text-red-400',
        textClass: 'text-red-800 dark:text-red-200',
        titleClass: 'text-red-900 dark:text-red-100'
    },
    warning: {
        icon: AlertTriangle,
        bgClass: 'bg-yellow-50 dark:bg-yellow-900/20',
        borderClass: 'border-yellow-200 dark:border-yellow-800',
        iconClass: 'text-yellow-600 dark:text-yellow-400',
        textClass: 'text-yellow-800 dark:text-yellow-200',
        titleClass: 'text-yellow-900 dark:text-yellow-100'
    },
    info: {
        icon: Info,
        bgClass: 'bg-blue-50 dark:bg-blue-900/20',
        borderClass: 'border-blue-200 dark:border-blue-800',
        iconClass: 'text-blue-600 dark:text-blue-400',
        textClass: 'text-blue-800 dark:text-blue-200',
        titleClass: 'text-blue-900 dark:text-blue-100'
    },
    cogitx: {
        icon: CheckCircle,
        bgClass: 'bg-card border-cogitx-purple',
        borderClass: 'border-cogitx-purple',
        iconClass: 'text-cogitx-purple',
        textClass: 'text-secondary',
        titleClass: 'text-primary'
    }
};

// Individual Toast Component
const ToastComponent: React.FC<ToastComponentProps> = ({ toast, onRemove }) => {
    const [isVisible, setIsVisible] = useState<boolean>(false);
    const [isLeaving, setIsLeaving] = useState<boolean>(false);

    const config = toastConfig[toast.type];
    const Icon = config.icon;

    useEffect(() => {
        // Trigger entrance animation
        const timer = setTimeout(() => setIsVisible(true), 10);
        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (toast.duration && toast.duration > 0) {
            const timer = setTimeout(() => {
                handleRemove();
            }, toast.duration);
            return () => clearTimeout(timer);
        }
    }, [toast.duration]);

    const handleRemove = (): void => {
        setIsLeaving(true);
        setTimeout(() => {
            onRemove(toast.id);
        }, 300);
    };

    return (
        <div
            className={`
        relative flex items-start p-4 mb-3 border rounded-lg shadow-lg backdrop-blur-sm
        transition-all duration-300 ease-in-out transform
        ${config.bgClass} ${config.borderClass}
        ${isVisible && !isLeaving
                    ? 'translate-x-0 opacity-100 scale-100'
                    : 'translate-x-full opacity-0 scale-95'
                }
      `}
            role="alert"
            aria-live="polite"
        >
            {/* Icon */}
            <div className="flex-shrink-0 mr-3">
                <Icon className={`w-5 h-5 ${config.iconClass}`} aria-hidden="true" />
            </div>

            {/* Content */}
            <div className="flex-1 min-w-0">
                {toast.title && (
                    <h4 className={`text-sm font-semibold mb-1 ${config.titleClass}`}>
                        {toast.title}
                    </h4>
                )}
                <p className={`text-sm ${config.textClass}`}>
                    {toast.message}
                </p>
                {toast.action && (
                    <button
                        onClick={toast.action.onClick}
                        className={`
              mt-2 text-sm font-medium underline hover:no-underline
              ${config.iconClass} transition-colors focus:outline-none focus:ring-2 focus:ring-current focus:ring-offset-2
            `}
                    >
                        {toast.action.label}
                    </button>
                )}
            </div>

            {/* Close Button */}
            <button
                onClick={handleRemove}
                className={`
          flex-shrink-0 ml-3 p-1 rounded-md transition-colors
          ${config.textClass} hover:bg-black/5 dark:hover:bg-white/5
          focus:outline-none focus:ring-2 focus:ring-current focus:ring-offset-2
        `}
                aria-label="Close notification"
            >
                <X className="w-4 h-4" />
            </button>

            {/* Progress Bar (for timed toasts) */}
            {toast.duration && toast.duration > 0 && (
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/5 dark:bg-white/5 rounded-b-lg overflow-hidden">
                    <div
                        className={`h-full ${config.iconClass.replace('text-', 'bg-')} transition-all ease-linear`}
                        style={{
                            width: '100%',
                            animation: `shrinkWidth ${toast.duration}ms linear forwards`
                        }}
                    />
                </div>
            )}
        </div>
    );
};

// Toast Container Component
const ToastContainer: React.FC<ToastContainerProps> = ({ position = 'top-right', maxToasts = 5 }) => {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('ToastContainer must be used within a ToastProvider');
    }

    const { toasts, removeToast } = context;

    const positionClasses: Record<ToastPosition, string> = {
        'top-right': 'top-4 right-4',
        'top-left': 'top-4 left-4',
        'top-center': 'top-4 left-1/2 transform -translate-x-1/2',
        'bottom-right': 'bottom-4 right-4',
        'bottom-left': 'bottom-4 left-4',
        'bottom-center': 'bottom-4 left-1/2 transform -translate-x-1/2'
    };

    const displayedToasts = toasts.slice(0, maxToasts);

    if (displayedToasts.length === 0) return null;

    return (
        <div className={`fixed z-50 ${positionClasses[position]}`}>
            <div className="w-80 max-w-sm">
                {displayedToasts.map((toast) => (
                    <ToastComponent
                        key={toast.id}
                        toast={toast}
                        onRemove={removeToast}
                    />
                ))}
            </div>
        </div>
    );
};

// Toast Provider Component
export const ToastProvider: React.FC<ToastProviderProps> = ({
    children,
    position = 'top-right',
    maxToasts = 5
}) => {
    const [toasts, setToasts] = useState<Toast[]>([]);

    const addToast = (toast: Omit<Toast, 'id'>): number => {
        const id = Date.now() + Math.random();
        const newToast: Toast = {
            id,
            duration: 5000,
            ...toast
        };

        setToasts(prev => [newToast, ...prev]);
        return id;
    };

    const removeToast = (id: number): void => {
        setToasts(prev => prev.filter(toast => toast.id !== id));
    };

    const removeAllToasts = (): void => {
        setToasts([]);
    };

    const contextValue: ToastContextType = {
        toasts,
        addToast,
        removeToast,
        removeAllToasts
    };

    return (
        <ToastContext.Provider value={contextValue}>
            {children}
            <ToastContainer position={position} maxToasts={maxToasts} />
        </ToastContext.Provider>
    );
};

// Hook to use toast functionality
export const useToast = (): UseToastReturn => {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('useToast must be used within a ToastProvider');
    }

    const { addToast, removeToast, removeAllToasts } = context;

    // Convenience methods
    const toast = {
        success: (message: string, options: ToastOptions = {}): number =>
            addToast({ ...options, message, type: 'success' }),

        error: (message: string, options: ToastOptions = {}): number =>
            addToast({ ...options, message, type: 'error' }),

        warning: (message: string, options: ToastOptions = {}): number =>
            addToast({ ...options, message, type: 'warning' }),

        info: (message: string, options: ToastOptions = {}): number =>
            addToast({ ...options, message, type: 'info' }),

        cogitx: (message: string, options: ToastOptions = {}): number =>
            addToast({ ...options, message, type: 'cogitx' }),

        custom: (options: Omit<Toast, 'id'>): number => addToast(options)
    };

    return {
        toast,
        removeToast,
        removeAllToasts
    };
};