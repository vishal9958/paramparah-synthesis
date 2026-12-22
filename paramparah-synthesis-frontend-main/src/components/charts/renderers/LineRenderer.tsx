// charts/renderers/LineRenderer.tsx
import {
    LineChart, Line, CartesianGrid, Legend, Brush, ReferenceLine, Tooltip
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
            dy={-12}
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

export const renderLineChart = (props: RendererProps) => {
    const {
        data, dataKeys, palette, showGrid, showBrush, showLegend,
        animationEnabled, benchmarkValue, yAxisTypes
    } = props;

    const { axes, getAxisId } = renderAxes(dataKeys, data, yAxisTypes);

    // --- SMART DENSITY LOGIC ---
    // If > 20 points, it's "High Density".
    const isHighDensity = data.length > 20;
    const shouldEnableBrush = showBrush || isHighDensity;

    return (
        <LineChart data={data} margin={{ top: 20, right: 20, left: 10, bottom: 0 }}>
            <defs>
                {/* Crisp Shadow Filter */}
                <filter id="shadow" height="200%" width="200%" x="-50%" y="-50%">
                    <feDropShadow
                        dx="0"
                        dy="4"
                        stdDeviation="3"
                        floodColor="#000000"
                        floodOpacity="0.1"
                    />
                </filter>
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

            {/* Pass palette & dataKeys for fixed Tooltip colors */}
            <Tooltip
                content={
                    <CustomTooltip
                        benchmarkValue={benchmarkValue}
                        yAxisTypes={yAxisTypes}
                        palette={palette}
                        dataKeys={dataKeys}
                    />
                }
                cursor={{ stroke: 'var(--text-secondary)', strokeWidth: 1, strokeDasharray: '4 4' }}
            />

            {showLegend && <Legend wrapperStyle={{ paddingTop: '15px' }} iconType="circle" />}

            {dataKeys.map((key, index) => {
                const axisId = getAxisId(key);
                const color = palette[index % palette.length];

                return (
                    <Line
                        key={key}
                        yAxisId={axisId}
                        type="monotone"
                        dataKey={key}
                        stroke={color}
                        strokeWidth={3}
                        filter="url(#shadow)"
                        isAnimationActive={animationEnabled}

                        // --- 1. CONDITIONAL DOTS ---
                        // If High Density: Hide dots (false)
                        // If Low Density: Show Ring dots
                        dot={isHighDensity ? false : {
                            r: 4,
                            strokeWidth: 2,
                            stroke: color,
                            fill: "var(--bg-card)"
                        }}

                        // --- 2. ALWAYS SHOW ACTIVE DOT ---
                        // Even if main dots are hidden, show this one on hover
                        activeDot={{
                            r: 6,
                            strokeWidth: 0,
                            fill: color
                        }}

                        // --- 3. LABELS ---
                        label={(labelProps) => (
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
                    // --- 4. AUTO ZOOM ---
                    // Default to showing only the first 20 items to avoid squashing
                    startIndex={0}
                    endIndex={isHighDensity ? 20 : undefined}
                />
            )}
        </LineChart>
    );
};