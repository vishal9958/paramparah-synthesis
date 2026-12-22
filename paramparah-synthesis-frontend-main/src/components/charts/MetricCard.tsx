// src/charts/MetricCard.tsx

import React from 'react';
import {
    TrendingUp, TrendingDown, DollarSign,
    Users, Activity, Percent, Hash, BarChart3
} from 'lucide-react';
import { autoFormatValue, formatLabel } from './chart.utils';
import type { ChartDataPoint, DataType } from './chart.types';

interface MetricCardProps {
    title?: string;
    metrics: ChartDataPoint[];
    embedded?: boolean;
}

// Helper to guess icon based on label
const getIconForLabel = (label: string) => {
    const l = label.toLowerCase();
    if (l.includes('revenue') || l.includes('amount') || l.includes('price') || l.includes('cost') || l.includes('sales')) return <DollarSign className="w-5 h-5 text-emerald-500" />;
    if (l.includes('user') || l.includes('customer') || l.includes('subscriber')) return <Users className="w-5 h-5 text-blue-500" />;
    if (l.includes('rate') || l.includes('percent') || l.includes('ratio')) return <Percent className="w-5 h-5 text-orange-500" />;
    if (l.includes('count') || l.includes('total') || l.includes('number')) return <Hash className="w-5 h-5 text-purple-500" />;
    if (l.includes('change') || l.includes('growth') || l.includes('trend')) return <Activity className="w-5 h-5 text-pink-500" />;
    return <BarChart3 className="w-5 h-5 text-cogitx-purple" />;
};

const MetricCard: React.FC<MetricCardProps> = ({
    title,
    metrics,
    embedded = false
}) => {
    if (!metrics || metrics.length === 0) return null;

    // Responsive Grid
    const gridCols = metrics.length === 1 ? 'grid-cols-1'
        : metrics.length === 2 ? 'grid-cols-1 sm:grid-cols-2'
            : metrics.length === 3 ? 'grid-cols-1 sm:grid-cols-3'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

    const containerClasses = embedded
        ? "w-full h-full overflow-y-auto"
        : "w-full font-sans bg-transparent mt-4";

    return (
        <div className={containerClasses}>
            {/* Header */}
            {!embedded && (
                <div className="flex flex-col md:flex-row md:items-center justify-between mb-4 gap-4">
                    <div>
                        {title && <h3 className="text-lg font-bold text-primary tracking-tight">{title}</h3>}
                        <div className="text-xs text-secondary mt-1">
                            {metrics.length} Key Indicator{metrics.length !== 1 ? 's' : ''}
                        </div>
                    </div>
                </div>
            )}

            {/* Metrics Grid */}
            <div className={`grid ${gridCols} gap-4`}>
                {metrics.map((metric, index) => {
                    const rawLabel = metric.metric_name || metric.label || metric.key || 'Metric';
                    const value = metric.metric_value ?? metric.value;
                    const format = metric.format || metric._format || 'number'; // _format from normalization

                    const label = formatLabel(String(rawLabel));
                    const numVal = Number(value);

                    // Trend Detection logic
                    const isTrend = /change|growth|rate|var|diff/i.test(String(rawLabel));
                    const isPositive = !isNaN(numVal) && numVal >= 0;

                    // If it's a generic metric, render standard card
                    // If it's specifically a "Change/Growth" metric, render it as a trend card

                    return (
                        <div
                            key={index}
                            className="relative overflow-hidden bg-card border border-default p-5 rounded-lg shadow-sm hover:shadow-md transition-all group"
                        >
                            {/* Subtle Gradient Background */}
                            <div className="absolute inset-0 bg-gradient-to-br from-transparent to-secondary/30 opacity-0 group-hover:opacity-100 transition-opacity" />

                            <div className="relative z-10 flex flex-col h-full justify-between gap-4">
                                {/* Top Row: Icon and Label */}
                                <div className="flex items-start justify-between">
                                    <div className="flex flex-col gap-1">
                                        <span className="text-xs font-bold text-secondary uppercase tracking-wider opacity-80">
                                            {label}
                                        </span>
                                    </div>
                                    <div className="p-2 bg-secondary/50 rounded-lg border border-default/50 group-hover:bg-card transition-colors">
                                        {getIconForLabel(String(rawLabel))}
                                    </div>
                                </div>

                                {/* Bottom Row: Value and Trend */}
                                <div className="flex items-end justify-between gap-2">
                                    <div className="text-2xl lg:text-3xl font-bold text-primary tracking-tight font-mono">
                                        {autoFormatValue(value as number, String(rawLabel), format as DataType, true)}
                                    </div>

                                    {/* Optional: If this card represents a trend itself OR if we want to show a badge */}
                                    {isTrend && (
                                        <div className={`flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold border ${isPositive
                                            ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-900/20 dark:border-emerald-800'
                                            : 'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-900/20 dark:border-rose-800'
                                            }`}>
                                            {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                                            <span>{Math.abs(numVal).toFixed(1)}%</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

        </div>
    );
};

export default MetricCard;