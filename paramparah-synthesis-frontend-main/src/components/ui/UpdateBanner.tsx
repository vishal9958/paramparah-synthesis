import { useState } from 'react';
import { RefreshCw, X, Sparkles } from 'lucide-react';
import { useVersionCheck } from '../../hooks/useVersionCheck'; // Adjust path

export default function UpdateBanner() {
    const { hasUpdate, dismissUpdate } = useVersionCheck();
    const [isRefreshing, setIsRefreshing] = useState(false);

    const handleRefresh = () => {
        setIsRefreshing(true);
        window.location.reload();
    };

    if (!hasUpdate) return null;

    return (
        <div className="fixed bottom-6 right-6 z-[9999] animate-in fade-in slide-in-from-right-8 duration-500">
            <div className="relative group">
                {/* Decorative Glow */}
                <div className="absolute -inset-0.5 bg-gradient-to-r from-cogitx-purple-400 to-cogitx-purple-600 rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-1000"></div>

                {/* Main Content */}
                <div className="relative flex flex-col w-80 bg-primary border border-cogitx-purple-500/30 rounded-xl shadow-2xl overflow-hidden">

                    {/* Header with Gold accent */}
                    <div className="bg-cogitx-purple-500 px-4 py-2 flex justify-between items-center">
                        <div className="flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-cogitx-dark-50" />
                            <span className="text-cogitx-dark-50 font-bold text-[10px] uppercase tracking-wider">Update Available</span>
                        </div>
                        <button
                            onClick={dismissUpdate}
                            className="text-cogitx-dark-50/70 hover:text-cogitx-dark-50 transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="p-4">
                        <p className="text-primary font-medium text-sm mb-1">
                            A newer version is ready
                        </p>
                        <p className="text-secondary text-xs mb-4 leading-relaxed">
                            We've released new features and improvements. Please refresh to update to the latest version.
                        </p>

                        <button
                            onClick={handleRefresh}
                            disabled={isRefreshing}
                            className="w-full flex items-center justify-center gap-2 py-2.5 bg-cogitx-purple-500 hover:bg-cogitx-purple-600 text-cogitx-dark-50 font-bold text-sm rounded-lg transition-all active:scale-[0.98] disabled:opacity-70 shadow-lg shadow-cogitx-purple-500/20"
                        >
                            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                            {isRefreshing ? 'Updating...' : 'Refresh Now'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}