// charts/renderers/BarRenderer.tsx
import {
    ComposedChart, Bar, Line, CartesianGrid, Legend, Brush, ReferenceLine,
    Tooltip
} from 'recharts';
import { CustomTooltip, renderAxes } from './SharedComponents';
import { autoFormatValue } from '../chart.utils'; // Import formatter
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

// --- 1. Custom Label for Bar Tops ---
const CustomBarLabel = (props: any) => {
    const { x, y, width, value, dataLength, yAxisTypes, dataKey } = props;

    // Hide if bars are too crowded or value is missing
    if (dataLength > 20 || !value) return null;

    const specificType = yAxisTypes?.[dataKey];
    const formatted = autoFormatValue(value, dataKey, specificType);

    return (
        <text
            x={x + width / 2}
            y={y}
            dy={-6} // Lift slightly above the bar
            fill="var(--text-secondary)"
            fontSize={10}
            fontWeight={600}
            textAnchor="middle"
            style={{ pointerEvents: 'none' }}
        >
            {formatted}
        </text>
    );
};

export const renderBarChart = (props: RendererProps) => {
    const {
        data, dataKeys, palette, showGrid, showBrush, showLegend,
        animationEnabled, benchmarkValue, yAxisTypes
    } = props;

    const { axes, getAxisId } = renderAxes(dataKeys, data, yAxisTypes);
    const isHighDensity = data.length > 20;
    const shouldEnableBrush = showBrush || isHighDensity;

    return (
        <ComposedChart data={data} margin={{ top: 20, right: 10, left: 0, bottom: 0 }}>
            <defs>
                {dataKeys.map((key, index) => {
                    const color = palette[index % palette.length];
                    return (
                        <linearGradient key={`grad-${key}`} id={`gradient-${key}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={color} stopOpacity={1} /> {/* Solid gold at top */}
                            <stop offset="100%" stopColor={color} stopOpacity={0.7} /> {/* Slightly transparent at bottom */}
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
                        palette={palette}   // <--- ADD THIS
                        dataKeys={dataKeys} // <--- ADD THIS
                    />
                }
                cursor={false}
            />

            {showLegend && <Legend wrapperStyle={{ paddingTop: '15px' }} iconType="circle" />}

            {dataKeys.map((key, index) => {
                const axisId = getAxisId(key);
                const color = palette[index % palette.length];
                const isRightAxis = axisId === 'right';

                // Trend Line (Right Axis)
                if (isRightAxis) {
                    return (
                        <Line
                            key={key}
                            yAxisId="right"
                            type="monotone"
                            dataKey={key}
                            stroke={color}
                            strokeWidth={3}
                            dot={{ r: 4, fill: "var(--bg-card)", stroke: color, strokeWidth: 2 }}
                            activeDot={{ r: 6, strokeWidth: 0, fill: color }}
                            isAnimationActive={animationEnabled}
                        />
                    );
                }

                // Standard Bar (Left Axis)
                return (
                    <Bar
                        key={key}
                        yAxisId="left"
                        dataKey={key}
                        fill={`url(#gradient-${key})`}
                        stroke={color}
                        strokeWidth={0}
                        radius={[6, 6, 0, 0]}
                        isAnimationActive={animationEnabled}
                        label={(labelProps) => (
                            <CustomBarLabel
                                {...labelProps}
                                dataLength={data.length}
                                yAxisTypes={yAxisTypes}
                                dataKey={key}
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
                    endIndex={isHighDensity ? 15 : undefined}
                />
            )}
        </ComposedChart>
    );
};