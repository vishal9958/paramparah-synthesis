// src/charts/renderers/ScatterRenderer.tsx
import {
    ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ZAxis
} from 'recharts';
import { CustomTooltip, commonAxisProps } from './SharedComponents';
import { autoFormatValue } from '../chart.utils';
import type { DataType } from '../chart.types';

interface RendererProps {
    data: any[];
    xAxisKey: string;
    dataKeys: string[];
    palette: string[];
    showGrid: boolean;
    showLegend: boolean;
    yAxisTypes?: Record<string, DataType>;
}

export const renderScatterChart = (props: RendererProps) => {
    const { data, xAxisKey, dataKeys, palette, showGrid, showLegend, yAxisTypes } = props;
    const yKey = dataKeys[0];
    const zKey = dataKeys[1]; // Bubble size

    // Color: Use the first color of palette for all points (or map if you have categories)
    const scatterColor = palette[0];

    return (
        <ScatterChart margin={{ top: 20, right: 20, bottom: 0, left: 0 }}>
            {showGrid && (
                <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-color)"
                    vertical={false}
                    strokeOpacity={0.5}
                />
            )}

            <XAxis
                type="category" // or "number" depending on your data, category usually safer for names
                dataKey={xAxisKey}
                name={xAxisKey}
                {...commonAxisProps}
                tickFormatter={(val) => autoFormatValue(val, xAxisKey)}
            />
            <YAxis
                type="number"
                dataKey={yKey}
                name={yKey}
                {...commonAxisProps}
                tickFormatter={(val) => autoFormatValue(val, yKey)}
            />
            {zKey && <ZAxis type="number" dataKey={zKey} range={[50, 500]} name={zKey} />}

            <Tooltip
                content={
                    <CustomTooltip
                        yAxisTypes={yAxisTypes}
                        palette={palette}
                        dataKeys={dataKeys}
                    />
                }
                cursor={{ strokeDasharray: '3 3', stroke: 'var(--text-secondary)' }}
            />

            {showLegend && <Legend wrapperStyle={{ paddingTop: '10px' }} />}

            <Scatter
                name={yKey}
                data={data}
                fill={scatterColor}
            >
            </Scatter>
        </ScatterChart>
    );
};