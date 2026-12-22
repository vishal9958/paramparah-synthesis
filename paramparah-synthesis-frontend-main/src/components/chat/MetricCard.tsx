import React from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import type { Metric } from '../../types';

interface MetricCardProps {
    metrics: Metric[];
    title?: string;
}

const MetricCard: React.FC<MetricCardProps> = ({ metrics, title }) => {

    // Filter out text-only metrics
    const numericMetrics = metrics.filter(metric => {
        const value = metric.value;
        // Keep if it's a number
        if (typeof value === 'number') return true;
        // Keep if it's a string that represents a number (after removing currency symbols)
        if (typeof value === 'string') {
            const cleaned = value.replace(/[₹,%]/g, '').trim();
            return !isNaN(Number(cleaned)) && cleaned !== '';
        }
        return false;
    });

    const autoFormatValue = (value: number | string, format: string): string => {
        // If value is already formatted (contains ₹, %, commas, or letters), return as-is
        if (
            typeof value === 'string' &&
            (/[₹%,A-Za-z]/.test(value) || isNaN(Number(value.replace(/[₹,]/g, ''))))
        ) {
            return value;
        }

        // Parse numeric value
        const numValue =
            typeof value === 'number'
                ? value
                : parseFloat(value.toString().replace(/[₹,%]/g, ''));

        if (isNaN(numValue)) return value.toString();

        const absValue = Math.abs(numValue); // Handle formatting for positive value
        const sign = numValue < 0 ? '-' : ''; // Preserve negative sign

        // Handle percentage format
        if (format === 'percentage') {
            return `${sign}${absValue.toFixed(2)}%`;
        }

        // Handle text format
        if (format === 'text') {
            return value.toString();
        }

        // Handle currency format
        const isCurrency = format === 'currency';
        const prefix = isCurrency ? '₹' : '';

        // Format based on Indian numbering system
        if (absValue >= 10000000) {
            return `${sign}${prefix}${(absValue / 10000000).toFixed(2)} Cr`;
        }
        if (absValue >= 100000) {
            return `${sign}${prefix}${(absValue / 100000).toFixed(2)} L`;
        }
        if (absValue >= 1000) {
            return `${sign}${prefix}${(absValue / 1000).toFixed(1)}K`;
        }

        return `${sign}${prefix}${absValue?.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    };


    const getTrendIcon = (trend?: string) => {
        switch (trend) {
            case 'up':
                return <TrendingUp className="w-4 h-4 text-green-500" />;
            case 'down':
                return <TrendingDown className="w-4 h-4 text-red-500" />;
            case 'neutral':
                return <Minus className="w-4 h-4 text-secondary" />;
            default:
                return null;
        }
    };

    // Determine grid layout based on number of metrics
    const getGridCols = () => {
        const count = numericMetrics.length;
        if (count === 1) return 'grid-cols-1';
        if (count === 2) return 'grid-cols-1 md:grid-cols-2';
        if (count === 3) return 'grid-cols-1 md:grid-cols-3';
        if (count === 4) return 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3';
        if (count <= 6) return 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3';
        return 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3';
    };

    return (
        <div className="w-full font-sans">
            {title && (
                <h2 className="text-cogitx-purple font-semibold text-lg mb-4">{title}</h2>
            )}

            <div className={`grid ${getGridCols()} gap-4`}>
                {numericMetrics.map((metric, index) => (
                    <div
                        key={index}
                        className="bg-card border border-default rounded-lg p-5 hover:shadow-lg transition-all duration-300 hover:border-cogitx-purple group"
                    >
                        {/* Metric Header */}
                        <div className="flex items-start justify-between mb-3">
                            <h3 className="text-secondary text-sm font-medium leading-tight group-hover:text-primary transition-colors">
                                {metric.key}
                            </h3>
                            {metric.trend && (
                                <div className="flex-shrink-0 ml-2">
                                    {getTrendIcon(metric.trend)}
                                </div>
                            )}
                        </div>

                        {/* Metric Value */}
                        <div className="flex items-baseline gap-1">
                            <span className="text-primary text-3xl font-bold tracking-tight">
                                {autoFormatValue(metric.value, metric.format)}
                            </span>
                        </div>

                        {/* Trend Change (if provided) */}
                        {metric.change && (
                            <div className="mt-2 flex items-center gap-1">
                                <span
                                    className={`text-xs font-medium ${metric.trend === 'up'
                                        ? 'text-green-600 dark:text-green-400'
                                        : metric.trend === 'down'
                                            ? 'text-red-600 dark:text-red-400'
                                            : 'text-secondary'
                                        }`}
                                >
                                    {metric.change}
                                </span>
                            </div>
                        )}

                        {/* Decorative accent line */}
                        <div className="mt-4 h-1 w-12 bg-cogitx-purple rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                    </div>
                ))}
            </div>
        </div>
    );
};

export default MetricCard;