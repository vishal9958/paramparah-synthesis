// src/charts/renderers/PieRenderer.tsx
import { useMemo } from 'react';
import {
    PieChart, Pie, Cell, Tooltip, Legend, Sector
} from 'recharts';
import { CustomTooltip } from './SharedComponents';
import { autoFormatValue } from '../chart.utils';
import type { DataType } from '../chart.types';

interface RendererProps {
    data: any[];
    xAxisKey: string;
    dataKeys: string[];
    palette: string[];
    showLegend: boolean;
    animationEnabled: boolean;
    yAxisTypes?: Record<string, DataType>;
}

// Active Shape for "Pop-out" effect
const renderActiveShape = (props: any) => {
    const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props;
    return (
        <g>
            <Sector
                cx={cx}
                cy={cy}
                innerRadius={innerRadius}
                outerRadius={outerRadius + 6} // Pop out by 6px
                startAngle={startAngle}
                endAngle={endAngle}
                fill={fill}
            />
            <Sector
                cx={cx}
                cy={cy}
                startAngle={startAngle}
                endAngle={endAngle}
                innerRadius={innerRadius - 2}
                outerRadius={outerRadius + 8}
                fill={fill}
                opacity={0.2} // Outer glow ring
            />
        </g>
    );
};

export const renderPieChart = (props: RendererProps) => {
    const {
        data, dataKeys, palette, showLegend, animationEnabled, yAxisTypes
    } = props;

    const primaryKey = dataKeys[0];

    // Filter out zero/negative values for Pie
    const validData = useMemo(() =>
        data.filter(d => Number(d[primaryKey]) > 0),
        [data, primaryKey]);

    // Calculate Total for Center Label
    const totalValue = useMemo(() =>
        validData.reduce((acc, cur) => acc + (Number(cur[primaryKey]) || 0), 0),
        [validData, primaryKey]);

    // Format Total
    const formattedTotal = autoFormatValue(totalValue, primaryKey, yAxisTypes?.[primaryKey] as any);

    return (
        <div className="relative w-full h-full flex items-center justify-center">
            {/* 1. CENTER LABEL (The "Donut Hole" Content) */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-0">
                <span className="text-xs text-secondary font-medium uppercase tracking-wider opacity-80">Total</span>
                <span className="text-xl md:text-2xl font-bold text-primary font-mono mt-0.5">
                    {formattedTotal}
                </span>
            </div>

            <PieChart margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                <Pie
                    data={validData}
                    dataKey={primaryKey}
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="60%"
                    outerRadius="80%"
                    paddingAngle={2}
                    cornerRadius={4}
                    isAnimationActive={animationEnabled}
                    activeShape={renderActiveShape}
                    stroke="var(--bg-card)"
                    strokeWidth={2}
                >
                    {validData.map((_entry, index) => (
                        <Cell
                            key={`cell-${index}`}
                            fill={palette[index % palette.length]}
                        />
                    ))}
                </Pie>

                {/* Pass "palette" to CustomTooltip so it knows which color to use.
                    For Pie, we cheat slightly: we map the "name" to the color index.
                */}
                <Tooltip
                    content={
                        <CustomTooltip
                            yAxisTypes={yAxisTypes}
                        // Pie charts don't map colors to keys, they map to rows.
                        // The CustomTooltip handles standard styling, but for Pie,
                        // Recharts passes the payload with specific colors automatically,
                        // so usually it Just Works™. If not, we can customize further.
                        />
                    }
                />

                {showLegend && (
                    <Legend
                        layout="vertical"
                        align="right"
                        verticalAlign="middle"
                        iconType="circle"
                        wrapperStyle={{
                            maxHeight: '300px',
                            overflowY: 'auto',
                            paddingLeft: '20px',
                            fontSize: '11px',
                            fontFamily: 'inherit'
                        }}
                    />
                )}
            </PieChart>
        </div>
    );
};