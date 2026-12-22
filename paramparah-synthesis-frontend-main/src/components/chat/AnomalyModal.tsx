import { BellIcon } from '../icons/ChatIcons';
import type { AnomalyData } from '../../types/anomaly';

interface AnomalyModalProps {
    isOpen: boolean;
    data: AnomalyData | null;
    onClose: () => void;
}

const AnomalyModal = ({ isOpen, data, onClose }: AnomalyModalProps) => {
    if (!isOpen || !data) return null;
    const criticalCount = data.severity_counts?.CRITICAL ?? 0;

    return (
        <>
            <div className="fixed inset-0 z-40 backdrop-blur-sm bg-black/40" onClick={onClose} />
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
                <div className="pointer-events-auto w-full max-w-lg bg-card border border-default rounded-lg shadow-lg overflow-hidden">
                    <div className="flex items-center justify-between px-5 py-4 border-b border-default bg-cogitx-purple/10">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-cogitx-purple/20 flex items-center justify-center shrink-0">
                                <BellIcon className="w-4 h-4 text-cogitx-purple" />
                            </div>
                            <div>
                                <h2 className="text-sm font-semibold text-primary">Anomaly Alert</h2>
                                <p className="text-xs text-secondary mt-0.5">
                                    <span className="text-red-500 font-medium">{data.total_anomalies} anomalies</span>
                                    {criticalCount > 0 && <span className="ml-1 text-red-600 font-semibold">({criticalCount} CRITICAL)</span>}
                                </p>
                            </div>
                        </div>
                        <button onClick={onClose}
                            className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-black/10 text-secondary hover:text-primary transition-colors text-lg leading-none shrink-0">×</button>
                    </div>
                    <div className="px-5 py-4 max-h-[60vh] overflow-y-auto scrollbar-cogitx">
                        <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap">{data.ai_summary}</p>
                    </div>
                    <div className="px-5 py-3 border-t border-default flex justify-end">
                        <button onClick={onClose}
                            className="px-4 py-1.5 rounded-xl bg-cogitx-purple text-white text-xs font-medium hover:bg-cogitx-purple/90 transition-colors">Close</button>
                    </div>
                </div>
            </div>
        </>
    );
};

export default AnomalyModal;
