// charts/renderers/SharedComponents.tsx
import { YAxis, XAxis, type TooltipProps } from 'recharts';
import { autoFormatValue, formatLabel } from '../chart.utils'; // Ensure path is correct
import type { DataType } from '../chart.types'; // Ensure path is correct

// --- 1. AESTHETIC AXIS STYLES ---
export const commonAxisProps = {
    stroke: 'var(--text-secondary)',
    fontSize: 11,
    tickLine: false,
    axisLine: false, // Cleaner look without the solid axis line
    tickMargin: 10,
    fontWeight: 500,
};

// --- 1. UPDATED SMART TOOLTIP ---
interface CustomTooltipProps extends TooltipProps<any, any> {
    benchmarkValue?: number | null;
    yAxisTypes?: Record<string, DataType>;
    palette?: string[];
    dataKeys?: string[];
    active?: boolean;
    payload?: any[];
    label?: string | number;
}

export const CustomTooltip = ({
    active,
    payload,
    label,
    benchmarkValue,
    yAxisTypes,
    palette,    // <--- Receive Palette
    dataKeys    // <--- Receive Keys
}: CustomTooltipProps) => {
    if (active && payload && payload.length) {
        return (
            <div className="bg-card border border-default p-4 rounded-lg shadow-lg min-w-[180px] z-50 animate-in fade-in zoom-in-95 duration-150">
                <p className="text-primary text-xs font-bold mb-3 border-b border-default/50 pb-2 tracking-wide uppercase opacity-80">
                    {label}
                </p>

                <div className="flex flex-col gap-2">
                    {payload.map((entry: any, index: number) => {
                        if (['original_name', 'name', 'x', 'y'].includes(entry.name)) return null;

                        // COLOR FIX: If entry.color is a Gradient URL, lookup the solid color from palette
                        let finalColor = entry.color;
                        if (finalColor && finalColor.toString().startsWith('url(') && palette && dataKeys) {
                            const keyIndex = dataKeys.indexOf(entry.dataKey || entry.name);
                            if (keyIndex !== -1) {
                                finalColor = palette[keyIndex % palette.length];
                            }
                        }

                        const specificType = yAxisTypes?.[entry.name];
                        const formattedValue = autoFormatValue(entry.value, entry.name, specificType);
                        const labelName = formatLabel(entry.name);

                        return (
                            <div key={index} className="flex items-center justify-between gap-6">
                                <div className="flex items-center gap-2">
                                    <div
                                        className="w-2.5 h-2.5 rounded-full shadow-sm ring-1 ring-white/10"
                                        style={{ backgroundColor: finalColor }}
                                    />
                                    <span className="text-xs font-medium text-secondary">
                                        {labelName}
                                    </span>
                                </div>
                                <span className="text-sm font-bold text-primary font-mono tracking-tight">
                                    {formattedValue}
                                </span>
                            </div>
                        );
                    })}
                </div>

                {/* Benchmark Section (Keep existing logic) */}
                {benchmarkValue !== null && benchmarkValue !== undefined && payload[0] && (
                    <div className="mt-3 pt-2 border-t border-dashed border-default/60 text-xs">
                        {/* ... (Keep existing benchmark code) ... */}
                        <div className="flex justify-between items-center mb-1">
                            <span className="text-secondary font-medium">Target</span>
                            <span className="font-mono text-secondary">
                                {autoFormatValue(benchmarkValue, 'target', yAxisTypes?.[payload[0].name])}
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-secondary font-medium">Variance</span>
                            {(() => {
                                const diff = Number(payload[0].value) - Number(benchmarkValue);
                                const isPositive = diff >= 0;
                                return (
                                    <span className={`font-bold ${isPositive ? "text-emerald-500" : "text-rose-500"}`}>
                                        {isPositive ? "+" : ""}
                                        {autoFormatValue(diff, 'delta', yAxisTypes?.[payload[0].name])}
                                    </span>
                                );
                            })()}
                        </div>
                    </div>
                )}
            </div>
        );
    }
    return null;
}

// --- 3. DUAL AXIS GENERATOR (Logic Preserved, Style Updated) ---
export const renderAxes = (dataKeys: string[], data: any[], yAxisTypes?: Record<string, DataType>) => {
    const maxValues = dataKeys.map(key => Math.max(...data.map(d => Number(d[key]) || 0)));
    const globalMax = Math.max(...maxValues);

    const rightAxisKeys = new Set<string>();

    dataKeys.forEach((key, idx) => {
        const seriesMax = maxValues[idx];
        const specificType = yAxisTypes?.[key];
        const isRate = specificType === 'percentage' || specificType === 'ratio';
        const isCurrency = specificType === 'currency';

        // Smart logic: If it's a rate/ratio, OR if it's vastly different scale than the max, move to right
        const isSmall = seriesMax < (globalMax * 0.1) && seriesMax > 0;

        if (dataKeys.length > 1 && (isRate || (isSmall && !isCurrency))) {
            rightAxisKeys.add(key);
        }
    });

    const hasRight = rightAxisKeys.size > 0;

    // Find representative types for formatting
    const leftKey = dataKeys.find(k => !rightAxisKeys.has(k));
    const leftType = leftKey && yAxisTypes ? yAxisTypes[leftKey] : undefined;

    const rightKey = dataKeys.find(k => rightAxisKeys.has(k));
    const rightType = rightKey && yAxisTypes ? yAxisTypes[rightKey] : undefined;

    return {
        axes: (
            <>
                <YAxis
                    yAxisId="left"
                    {...commonAxisProps}
                    tickFormatter={(val) => autoFormatValue(val, 'axis', leftType)}
                    width={45} // Consistent width prevents jumping
                />
                {hasRight && (
                    <YAxis
                        yAxisId="right"
                        orientation="right"
                        {...commonAxisProps}
                        tickFormatter={(val) => autoFormatValue(val, 'axis', rightType)}
                        width={45}
                    />
                )}
                <XAxis
                    dataKey="name"
                    {...commonAxisProps}
                    padding={{ left: 20, right: 20 }}
                    minTickGap={30}
                    height={40}
                />
            </>
        ),
        getAxisId: (key: string) => rightAxisKeys.has(key) ? "right" : "left"
    };
};