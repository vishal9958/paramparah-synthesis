// charts/renderers/AreaRenderer.tsx
import {
    AreaChart, Area, CartesianGrid, Legend, Brush, Tooltip, ReferenceLine
} from 'recharts';
import { CustomTooltip, renderAxes } from './SharedComponents';
import { autoFormatValue } from '../chart.utils';
import type { DataType } from '../chart.types';

interface RendererProps {
    data: any[];
    xAxisKey: string;
    dataKeys: string[];
    palette: string[];
    showGrid: boolean;
    showBrush: boolean;
    showLegend: boolean;
    animationEnabled: boolean;
    benchmarkValue?: number | null;
    yAxisTypes?: Record<string, DataType>;
}

// Custom Label Component (Only renders if low density)
const CustomLabel = (props: any) => {
    const { x, y, value, stroke, dataKey, yAxisTypes, dataLength } = props;

    // STRICTER THRESHOLD: Only show static number labels if we have very few points
    if (dataLength > 12) return null;

    if (value === null || value === undefined) return null;

    const specificType = yAxisTypes?.[dataKey];
    const formatted = autoFormatValue(value, dataKey, specificType);

    return (
        <text
            x={x}
            y={y}
            dy={-10}
            fill={stroke}
            fontSize={11}
            fontWeight={700}
            textAnchor="middle"
            style={{
                textShadow: '0px 2px 4px rgba(255,255,255,0.8)',
                pointerEvents: 'none'
            }}
        >
            {formatted}
        </text>
    );
};

export const renderAreaChart = (props: RendererProps) => {
    const {
        data, dataKeys, palette, showGrid, showBrush, showLegend,
        animationEnabled, benchmarkValue, yAxisTypes
    } = props;

    const { axes, getAxisId } = renderAxes(dataKeys, data, yAxisTypes);

    // --- SMART DENSITY LOGIC ---
    const isHighDensity = data.length > 20;
    const shouldEnableBrush = showBrush || isHighDensity;

    return (
        <AreaChart data={data} margin={{ top: 20, right: 10, left: 0, bottom: 0 }}>
            <defs>
                {/* 1. Vertical Gradients for Volume */}
                {dataKeys.map((key, index) => {
                    const color = palette[index % palette.length];
                    return (
                        <linearGradient key={`grad-${key}`} id={`gradient-area-${key}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={color} stopOpacity={0.9} /> {/* Top: Solid gold */}
                            <stop offset="95%" stopColor={color} stopOpacity={0.1} /> {/* Bottom: Subtle fade */}
                        </linearGradient>
                    );
                })}
            </defs>

            {showGrid && (
                <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-color)"
                    vertical={false}
                    strokeOpacity={0.5}
                />
            )}

            {axes}

            <Tooltip
                content={
                    <CustomTooltip
                        benchmarkValue={benchmarkValue}
                        yAxisTypes={yAxisTypes}
                        palette={palette}   // <--- FIX: Pass palette for correct dot colors
                        dataKeys={dataKeys} // <--- FIX: Pass keys for correct dot colors
                    />
                }
                cursor={{ stroke: 'var(--text-secondary)', strokeWidth: 1 }}
            />

            {showLegend && <Legend wrapperStyle={{ paddingTop: '15px' }} iconType="circle" />}

            {dataKeys.map((key, index) => {
                const axisId = getAxisId(key);
                const color = palette[index % palette.length];

                return (
                    <Area
                        key={key}
                        yAxisId={axisId}
                        type="monotone"
                        dataKey={key}
                        stroke={color}
                        strokeWidth={2} // Slightly thinner than line chart for elegance
                        fill={`url(#gradient-area-${key})`}
                        isAnimationActive={animationEnabled}

                        // --- 2. CONDITIONAL DOTS ---
                        // High Density: No dots
                        // Low Density: Ring dots
                        dot={isHighDensity ? false : {
                            r: 4,
                            strokeWidth: 2,
                            stroke: color,
                            fill: "var(--bg-card)"
                        }}

                        // --- 3. ALWAYS SHOW ACTIVE DOT ---
                        activeDot={{
                            r: 6,
                            strokeWidth: 0,
                            fill: color
                        }}

                        // --- 4. LABELS ---
                        label={(labelProps: any) => (
                            <CustomLabel
                                {...labelProps}
                                dataKey={key}
                                yAxisTypes={yAxisTypes}
                                dataLength={data.length}
                            />
                        )}
                    />
                );
            })}

            {benchmarkValue && (
                <ReferenceLine
                    yAxisId="left"
                    y={benchmarkValue}
                    stroke="var(--color-cogitx-purple-500)"
                    strokeDasharray="4 4"
                    label={{
                        position: 'insideTopRight',
                        value: 'Target',
                        fill: 'var(--color-cogitx-purple-500)',
                        fontSize: 10,
                        fontWeight: 600
                    }}
                />
            )}

            {shouldEnableBrush && (
                <Brush
                    dataKey="name"
                    height={25}
                    stroke="var(--text-secondary)"
                    fill="var(--bg-card)"
                    tickFormatter={() => ''}
                    alwaysShowText={false}
                    startIndex={0}
                    endIndex={isHighDensity ? 20 : undefined}
                />
            )}
        </AreaChart>
    );
};