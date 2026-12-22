import { SparkleIcon, ArrowIcon } from '../icons/ChatIcons';
import type { AnomalyInsight, InsightsResponse } from '../../types/anomaly';

interface InsightsModalProps {
    isOpen: boolean;
    data: InsightsResponse | null;
    loading: boolean;
    error: string | null;
    selectedInsight: AnomalyInsight | null;
    onSelectInsight: (insight: AnomalyInsight | null) => void;
    onClose: () => void;
}

const formatINR = (val: number) => {
    if (val >= 1_00_00_000) return `₹${(val / 1_00_00_000).toFixed(1)}Cr`;
    if (val >= 1_00_000) return `₹${(val / 1_00_000).toFixed(1)}L`;
    return `₹${val.toLocaleString('en-IN')}`;
};

const severityColor = (s: string) =>
    s === 'CRITICAL' ? 'bg-red-100 text-red-700 border-red-300'
        : s === 'HIGH' ? 'bg-orange-100 text-orange-700 border-orange-300'
            : 'bg-yellow-100 text-yellow-700 border-yellow-300';

const InsightsModal = ({ isOpen, data, loading, error, selectedInsight, onSelectInsight, onClose }: InsightsModalProps) => {
    if (!isOpen) return null;

    return (
        <>
            <div className="fixed inset-0 z-40 backdrop-blur-sm bg-black/40" onClick={onClose} />
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
                <div className="pointer-events-auto w-full max-w-2xl bg-card border border-default rounded-lg shadow-lg overflow-hidden flex flex-col max-h-[85vh]">

                    {/* Header */}
                    <div className="flex items-center justify-between px-5 py-4 border-b border-default bg-cogitx-purple/10 shrink-0">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-cogitx-purple/20 flex items-center justify-center shrink-0">
                                <SparkleIcon className="w-4 h-4 text-cogitx-purple" />
                            </div>
                            <div>
                                <h2 className="text-sm font-semibold text-primary">Anomaly Insights</h2>
                                {data && (
                                    <p className="text-xs text-secondary mt-0.5">
                                        <span className="text-cogitx-purple font-medium">{data.after_filter}</span> relevant
                                        {' '}of {data.total_in_session} total anomalies
                                    </p>
                                )}
                            </div>
                        </div>
                        <button onClick={onClose}
                            className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-black/10 text-secondary hover:text-primary transition-colors text-lg leading-none shrink-0">×</button>
                    </div>

                    {/* Body */}
                    <div className="overflow-y-auto scrollbar-cogitx flex-1">

                        {/* Loading */}
                        {loading && (
                            <div className="flex flex-col items-center justify-center py-16 gap-3">
                                <div className="w-8 h-8 border-2 border-cogitx-purple border-t-transparent rounded-full animate-spin" />
                                <p className="text-sm text-secondary">Fetching anomaly insights...</p>
                            </div>
                        )}

                        {/* Error */}
                        {error && !loading && (
                            <div className="px-5 py-8 text-center">
                                <p className="text-sm text-red-500">{error}</p>
                            </div>
                        )}

                        {/* Not relevant */}
                        {data && !data.relevant && !loading && (
                            <div className="px-5 py-8 text-center">
                                <p className="text-sm text-secondary">No relevant anomalies found for this query.</p>
                            </div>
                        )}

                        {/* Results */}
                        {data && data.relevant && !loading && (
                            <div className="px-5 py-4 space-y-4">

                                {/* AI Summary */}
                                <div className="rounded-xl border border-cogitx-purple/20 bg-cogitx-purple/5 px-4 py-3">
                                    <div className="flex items-center gap-2 mb-2">
                                        <SparkleIcon className="w-3.5 h-3.5 text-cogitx-purple" />
                                        <span className="text-xs font-semibold text-cogitx-purple uppercase tracking-wide">AI Summary</span>
                                    </div>
                                    <p className="text-sm text-primary leading-relaxed">{data.insight_summary}</p>
                                </div>

                                {/* Anomaly cards or detail view */}
                                {selectedInsight ? (
                                    /* ── Detail view ── */
                                    <div>
                                        <button
                                            onClick={() => onSelectInsight(null)}
                                            className="flex items-center gap-1.5 text-xs text-cogitx-purple hover:underline mb-3">
                                            ← Back to list
                                        </button>

                                        {/* Detail card — matches screenshot style */}
                                        <div className="rounded-2xl border border-default overflow-hidden shadow-sm">
                                            {/* Purple header */}
                                            <div className="bg-cogitx-purple px-5 py-4">
                                                <div className="flex items-center gap-2 mb-1">
                                                    <span className="text-white font-bold text-lg">{selectedInsight.metric_label}</span>
                                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${severityColor(selectedInsight.severity)}`}>
                                                        {selectedInsight.severity}
                                                    </span>
                                                </div>
                                                <p className="text-purple-200 text-sm">{selectedInsight.segment_label}</p>
                                                <div className="flex items-center gap-2 mt-2">
                                                    <ArrowIcon direction={selectedInsight.direction}
                                                        className={`w-4 h-4 ${selectedInsight.direction === 'above' ? 'text-red-300' : 'text-green-300'}`} />
                                                    <span className="text-white text-sm capitalize">{selectedInsight.direction}</span>
                                                    <span className="text-purple-300 text-xs capitalize">· {selectedInsight.metric_grain}</span>
                                                    <span className="text-purple-300 text-xs">· Manual run</span>
                                                </div>
                                            </div>

                                            {/* AI Recommendation */}
                                            <div className="px-5 py-4 border-b border-default bg-cogitx-purple/5">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <SparkleIcon className="w-3.5 h-3.5 text-cogitx-purple" />
                                                    <span className="text-xs font-semibold text-cogitx-purple uppercase tracking-wide">AI Recommendation</span>
                                                </div>
                                                <p className="text-sm text-primary leading-relaxed">{selectedInsight.llm_recommendation}</p>
                                                <p className="text-xs text-secondary mt-2">
                                                    Action: <span className="font-semibold text-primary">{selectedInsight.action}</span>
                                                </p>
                                            </div>

                                            {/* Stats grid */}
                                            <div className="px-5 py-4 grid grid-cols-3 gap-4 border-b border-default">
                                                {[
                                                    { label: 'ACTUAL', value: formatINR(selectedInsight.observed_value) },
                                                    { label: 'EXPECTED', value: formatINR(selectedInsight.expected_value) },
                                                    { label: 'DEVIATION %', value: `${selectedInsight.deviation_pct.toFixed(1)}%` },
                                                    { label: 'DEVIATION ABS', value: formatINR(selectedInsight.deviation_abs) },
                                                    { label: 'PERIOD', value: selectedInsight.metric_grain },
                                                    { label: 'DETECTED', value: new Date(selectedInsight.detected_at).toLocaleString('en-IN') },
                                                ].map(({ label, value }) => (
                                                    <div key={label}>
                                                        <p className="text-[10px] text-secondary uppercase tracking-wider mb-0.5">{label}</p>
                                                        <p className="text-sm font-semibold text-primary">{value}</p>
                                                    </div>
                                                ))}
                                            </div>

                                            {/* Extra metadata */}
                                            {selectedInsight.extra && (
                                                <div className="px-5 py-4 grid grid-cols-3 gap-4">
                                                    {[
                                                        { label: 'PROPERTY NAME', value: selectedInsight.extra.property_name },
                                                        { label: 'FIN YEAR', value: selectedInsight.extra.fin_year },
                                                        { label: 'QTR', value: selectedInsight.extra.qtr },
                                                    ].filter(i => i.value).map(({ label, value }) => (
                                                        <div key={label}>
                                                            <p className="text-[10px] text-secondary uppercase tracking-wider mb-0.5">{label}</p>
                                                            <p className="text-sm font-semibold text-primary">{value}</p>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    /* ── List view ── */
                                    <div className="space-y-2">
                                        {data.relevant_anomalies.map((anomaly) => (
                                            <button
                                                key={anomaly.id}
                                                onClick={() => onSelectInsight(anomaly)}
                                                className="w-full text-left rounded-xl border border-default hover:border-cogitx-purple/40 hover:bg-cogitx-purple/5 transition-all duration-150 px-4 py-3 group"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap mb-1">
                                                            <span className="text-sm font-semibold text-primary">{anomaly.metric_label}</span>
                                                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${severityColor(anomaly.severity)}`}>
                                                                {anomaly.severity}
                                                            </span>
                                                            <span className="text-xs text-secondary capitalize">{anomaly.metric_grain}</span>
                                                        </div>
                                                        <p className="text-xs text-secondary truncate">{anomaly.segment_label}</p>
                                                        <p className="text-xs text-secondary mt-1 line-clamp-2">{anomaly.reason}</p>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <div className={`flex items-center gap-1 justify-end text-sm font-bold ${anomaly.direction === 'above' ? 'text-red-500' : 'text-green-500'}`}>
                                                            <ArrowIcon direction={anomaly.direction} className="w-3.5 h-3.5" />
                                                            {anomaly.deviation_pct.toFixed(1)}%
                                                        </div>
                                                        <p className="text-xs text-secondary mt-0.5">{formatINR(anomaly.deviation_abs)}</p>
                                                    </div>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-5 py-3 border-t border-default flex justify-end shrink-0">
                        <button onClick={onClose}
                            className="px-4 py-1.5 rounded-xl bg-cogitx-purple text-white text-xs font-medium hover:bg-cogitx-purple/90 transition-colors">
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
};

export default InsightsModal;
