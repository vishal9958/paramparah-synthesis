import { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Download, Maximize2, Minimize2, Palette, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

// Type definitions
interface HeatmapDataPoint {
    x: string | number;
    y: string | number;
    value?: number; // Made optional as source data might have different key
    [key: string]: any; // Allow dynamic keys like "Total Admits"
}

interface HeatmapChartProps {
    data: HeatmapDataPoint[];
    title?: string;
    width?: number;
    height?: number;
    className?: string;
    valueKey?: string; // NEW: Prop to specify the data key (e.g., "Total Admits")
}

type ColorScheme = 'gold' | 'blue' | 'green' | 'red' | 'orange';

const autoFormatValue = (value: number): string => {
    if (value === undefined || isNaN(value)) return '0';
    if (value >= 10000000) return `${(value / 10000000).toFixed(2)} Cr`;
    if (value >= 100000) return `${(value / 100000).toFixed(2)} L`;
    if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
    return `${value?.toLocaleString('en-IN')}`;
};

const HeatmapChart = ({
    data,
    title,
    width = 600,
    height = 400,
    className = "",
    valueKey = "value" // Default to "value", but can be overridden
}: HeatmapChartProps) => {
    const svgRef = useRef<SVGSVGElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [colorScheme, setColorScheme] = useState<ColorScheme>('gold');
    const [showValues, setShowValues] = useState(true);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [zoomLevel, setZoomLevel] = useState(1);

    // Color schemes
    const colorSchemes: Record<ColorScheme, { light: string; dark: string; name: string }> = {
        gold: { light: '#FEF3C7', dark: '#D97706', name: 'Gold' },
        blue: { light: '#EFF6FF', dark: '#2563EB', name: 'Blue' },
        green: { light: '#F0FDF4', dark: '#16A34A', name: 'Green' },
        red: { light: '#FEF2F2', dark: '#DC2626', name: 'Red' },
        orange: { light: '#FFF7ED', dark: '#EA580C', name: 'Orange' },
    };

    // Helper to get value regardless of key
    const getValue = (d: HeatmapDataPoint) => {
        const val = d[valueKey] !== undefined ? d[valueKey] : d.value;
        return Number(val) || 0;
    };

    // Export functions
    const exportToCSV = () => {
        const headers = `X,Y,${valueKey}`;
        const rows = data.map(d => `${d.x},${d.y},${getValue(d)}`).join('\n');
        const csv = `${headers}\n${rows}`;

        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${title || 'heatmap'}-data.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const exportToJSON = () => {
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${title || 'heatmap'}-data.json`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const exportAsSVG = () => {
        if (!svgRef.current) return;
        const serializer = new XMLSerializer();
        const svgString = serializer.serializeToString(svgRef.current);
        const blob = new Blob([svgString], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${title || 'heatmap'}.svg`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const handleZoomIn = () => setZoomLevel(prev => Math.min(prev + 0.2, 3));
    const handleZoomOut = () => setZoomLevel(prev => Math.max(prev - 0.2, 0.5));
    const handleResetZoom = () => setZoomLevel(1);

    useEffect(() => {
        if (!data || data.length === 0 || !svgRef.current) return;

        // Clear previous chart
        d3.select(svgRef.current).selectAll("*").remove();

        // --- FIX STARTS HERE ---

        // 1. Auto-detect the value key (e.g., "Total Admits", "Revenue", etc.)
        // We look for a key in the first data point that is not 'x' or 'y'
        const firstItem = data[0];
        const detectedKey = Object.keys(firstItem).find(
            key => key !== 'x' && key !== 'y' && typeof firstItem[key as keyof typeof firstItem] === 'number'
        ) || 'value';

        // 2. Create a clean dataset using the detected key
        const processedData = data.map(d => ({
            x: d.x,
            y: d.y,
            // Access the value dynamically using the detected key
            normalizedValue: Number(d[detectedKey as keyof typeof d]) || 0,
            originalKey: detectedKey // Store the key name for tooltips if needed
        }));

        // --- FIX ENDS HERE (Rest of logic uses processedData) ---

        // Extract unique x and y values
        const xValues = [...new Set(processedData.map(d => String(d.x)))];
        const yValues = [...new Set(processedData.map(d => String(d.y)))];

        // Get min and max values for color scale
        const values = processedData.map(d => d.normalizedValue);
        const minValue = Math.min(...values);
        const maxValue = Math.max(...values);

        // Set margins
        const margin = { top: 50, right: 80, bottom: 100, left: 100 };
        const chartWidth = width - margin.left - margin.right;
        const chartHeight = height - margin.top - margin.bottom;

        // Create SVG
        const svg = d3.select(svgRef.current)
            .attr("width", width)
            .attr("height", height);

        const mainGroup = svg.append("g")
            .attr("transform", `translate(${margin.left},${margin.top})`);

        // Apply zoom
        const g = mainGroup.append("g")
            .attr("transform", `scale(${zoomLevel})`);

        // Create scales
        const xScale = d3.scaleBand()
            .domain(xValues)
            .range([0, chartWidth])
            .padding(0.05);

        const yScale = d3.scaleBand()
            .domain(yValues)
            .range([0, chartHeight])
            .padding(0.05);

        // Color scale
        const scheme = colorSchemes[colorScheme];
        const colorScale = d3.scaleSequential()
            .interpolator(d3.interpolateRgb(scheme.light, scheme.dark))
            .domain([minValue, maxValue]);

        // Create heatmap rectangles
        g.selectAll(".heatmap-cell")
            .data(processedData)
            .enter()
            .append("rect")
            .attr("class", "heatmap-cell")
            .attr("x", d => xScale(String(d.x)) || 0)
            .attr("y", d => yScale(String(d.y)) || 0)
            .attr("width", xScale.bandwidth())
            .attr("height", yScale.bandwidth())
            .attr("fill", d => colorScale(d.normalizedValue))
            .attr("stroke", "#ffffff")
            .attr("stroke-width", 1)
            .attr("rx", 2)
            .style("cursor", "pointer")
            .style("transition", "all 0.2s ease")
            .on("mouseover", function (event: MouseEvent, d: any) {
                d3.select(this)
                    .attr("stroke-width", 3)
                    .attr("stroke", "#06B6D4")
                    .style("filter", "brightness(1.1)");

                d3.selectAll(".heatmap-tooltip").remove();

                const tooltip = d3.select("body").append("div")
                    .attr("class", "heatmap-tooltip")
                    .style("position", "absolute")
                    .style("padding", "12px 16px")
                    .style("background", "rgba(17, 24, 39, 0.95)")
                    .style("color", "white")
                    .style("border-radius", "8px")
                    .style("font-size", "13px")
                    .style("font-family", "system-ui, -apple-system, sans-serif")
                    .style("pointer-events", "none")
                    .style("z-index", "1000")
                    .style("box-shadow", "0 10px 25px rgba(0, 0, 0, 0.3)")
                    .style("border", "1px solid rgba(255, 255, 255, 0.1)")
                    .html(`
                        <div style="margin-bottom: 4px; font-weight: 600; color: #06B6D4;">${d.x} × ${d.y}</div>
                        <div style="font-size: 16px; font-weight: 700;">${autoFormatValue(d.normalizedValue)}</div>
                    `);

                const tooltipNode = tooltip.node() as HTMLElement;
                const rect = tooltipNode.getBoundingClientRect();

                tooltip
                    .style("left", `${Math.min(event.pageX + 15, window.innerWidth - rect.width - 15)}px`)
                    .style("top", `${Math.max(event.pageY - rect.height - 15, 15)}px`);
            })
            .on("mouseout", function () {
                d3.select(this)
                    .attr("stroke-width", 1)
                    .attr("stroke", "#ffffff")
                    .style("filter", "none");

                d3.selectAll(".heatmap-tooltip").remove();
            });

        // Add text labels on cells (Updated to use normalizedValue)
        if (showValues && xValues.length <= 15 && yValues.length <= 15) {
            g.selectAll(".cell-text")
                .data(processedData)
                .enter()
                .append("text")
                .attr("class", "cell-text")
                .attr("x", d => (xScale(String(d.x)) || 0) + xScale.bandwidth() / 2)
                .attr("y", d => (yScale(String(d.y)) || 0) + yScale.bandwidth() / 2)
                .attr("text-anchor", "middle")
                .attr("dominant-baseline", "middle")
                .attr("fill", d => {
                    const normalized = (d.normalizedValue - minValue) / (maxValue - minValue);
                    return normalized > 0.6 ? "#F9FAFB" : "#111827";
                })
                .attr("font-size", `${Math.min(xScale.bandwidth(), yScale.bandwidth()) / 4}px`)
                .attr("font-family", "system-ui, -apple-system, sans-serif")
                .attr("font-weight", "600")
                .style("pointer-events", "none")
                .text(d => {
                    // Use helper function or compact format for cells
                    if (d.normalizedValue >= 10000000) return `${(d.normalizedValue / 10000000).toFixed(1)}Cr`;
                    if (d.normalizedValue >= 100000) return `${(d.normalizedValue / 100000).toFixed(1)}L`;
                    if (d.normalizedValue >= 1000) return `${(d.normalizedValue / 1000).toFixed(0)}K`;
                    return d.normalizedValue?.toLocaleString();
                });
        }

        // Add X axis
        const xAxis = mainGroup.append("g")
            .attr("transform", `translate(0,${chartHeight})`)
            .call(d3.axisBottom(xScale));

        xAxis.selectAll("text")
            .style("text-anchor", "end")
            .style("fill", "currentColor")
            .style("font-family", "system-ui, -apple-system, sans-serif")
            .style("font-size", "11px")
            .attr("dx", "-.8em")
            .attr("dy", ".15em")
            .attr("transform", "rotate(-45)");

        xAxis.selectAll("line, path").style("stroke", "currentColor").style("opacity", 0.3);

        // Add Y axis
        const yAxis = mainGroup.append("g").call(d3.axisLeft(yScale));

        yAxis.selectAll("text")
            .style("fill", "currentColor")
            .style("font-family", "system-ui, -apple-system, sans-serif")
            .style("font-size", "11px");

        yAxis.selectAll("line, path").style("stroke", "currentColor").style("opacity", 0.3);


        // Legend
        const legendHeight = Math.min(200, chartHeight);
        const legendWidth = 20;
        const legend = svg.append("g")
            .attr("transform", `translate(${width - margin.right + 15}, ${margin.top + (chartHeight - legendHeight) / 2})`);

        const legendScale = d3.scaleLinear()
            .domain([maxValue, minValue])
            .range([0, legendHeight]);

        const legendAxis = d3.axisRight(legendScale)
            .ticks(5)
            .tickFormat(d => {
                const val = Number(d);
                if (val >= 10000000) return `${(val / 10000000).toFixed(1)}Cr`;
                if (val >= 100000) return `${(val / 100000).toFixed(1)}L`;
                if (val >= 1000) return `${(val / 1000).toFixed(0)}K`;
                return d3.format(".0f")(val);
            });

        // Legend Gradient
        const defs = svg.append("defs");
        const gradientId = `legend-gradient-${Math.random().toString(36).substr(2, 9)}`;
        const gradient = defs.append("linearGradient")
            .attr("id", gradientId)
            .attr("gradientUnits", "userSpaceOnUse")
            .attr("x1", 0).attr("y1", 0)
            .attr("x2", 0).attr("y2", legendHeight);

        gradient.append("stop").attr("offset", "0%").attr("stop-color", scheme.dark);
        gradient.append("stop").attr("offset", "100%").attr("stop-color", scheme.light);

        legend.append("rect")
            .attr("width", legendWidth)
            .attr("height", legendHeight)
            .attr("rx", 3)
            .style("fill", `url(#${gradientId})`);

        const legendAxisGroup = legend.append("g")
            .attr("transform", `translate(${legendWidth}, 0)`)
            .call(legendAxis);

        legendAxisGroup.selectAll("text")
            .style("fill", "currentColor")
            .style("font-family", "system-ui, -apple-system, sans-serif")
            .style("font-size", "11px");

        legendAxisGroup.selectAll("line, path").style("stroke", "currentColor").style("opacity", 0.3);

        legend.append("text")
            .attr("transform", `translate(${legendWidth + 40}, ${legendHeight / 2}) rotate(90)`)
            .attr("text-anchor", "middle")
            .style("font-size", "12px")
            .style("font-family", "system-ui, -apple-system, sans-serif")
            .style("fill", "currentColor")
            .style("font-weight", "500")
            .text("Value");

    }, [data, title, width, height, colorScheme, showValues, zoomLevel]);

    return (
        <div className={`relative ${isFullscreen ? 'fixed inset-0 z-50 bg-white p-6' : ''} ${className}`} ref={containerRef}>
            {/* Controls */}
            <div className="flex items-center justify-between mb-4 gap-4">
                <div className="flex-1">
                    <div className="text-xs text-gray-500">
                        {data.length} cells • {[...new Set(data.map(d => d.x))].length} × {[...new Set(data.map(d => d.y))].length} matrix
                    </div>
                </div>

                <div className="flex flex-wrap gap-2">
                    {/* Color Scheme Selector */}
                    <div className="relative group">
                        <button className="px-3 py-1.5 bg-gray-100 text-gray-700 hover:text-black rounded-md text-xs font-medium transition-colors border border-gray-200 flex items-center gap-1">
                            <Palette className="w-4 h-4" />
                            {colorSchemes[colorScheme].name}
                        </button>
                        <div className="absolute right-0 mt-1 w-28 bg-white border border-gray-200 rounded-md shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-20">
                            {(Object.keys(colorSchemes) as ColorScheme[]).map(scheme => (
                                <button
                                    key={scheme}
                                    onClick={() => setColorScheme(scheme)}
                                    className={`w-full px-3 py-2 text-xs text-left transition-colors ${colorScheme === scheme ? 'bg-gray-100 text-orange-600 font-semibold' : 'text-gray-700 hover:bg-gray-50'
                                        }`}
                                >
                                    {colorSchemes[scheme].name}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Zoom Controls */}
                    <div className="flex bg-gray-100 rounded-md overflow-hidden border border-gray-200">
                        <button
                            onClick={handleZoomOut}
                            disabled={zoomLevel <= 0.5}
                            className="px-2 py-1.5 text-xs transition-colors hover:bg-gray-200 disabled:opacity-50 text-gray-700"
                            title="Zoom Out"
                        >
                            <ZoomOut className="w-4 h-4" />
                        </button>
                        <button
                            onClick={handleResetZoom}
                            className="px-2 py-1.5 text-xs transition-colors hover:bg-gray-200 border-x border-gray-200 text-gray-700"
                            title="Reset Zoom"
                        >
                            <RotateCcw className="w-4 h-4" />
                        </button>
                        <button
                            onClick={handleZoomIn}
                            disabled={zoomLevel >= 3}
                            className="px-2 py-1.5 text-xs transition-colors hover:bg-gray-200 disabled:opacity-50 text-gray-700"
                            title="Zoom In"
                        >
                            <ZoomIn className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Toggle Values */}
                    <button
                        onClick={() => setShowValues(!showValues)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors border border-gray-200 ${showValues ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                            }`}
                    >
                        Values
                    </button>

                    {/* Export Menu */}
                    <div className="relative group">
                        <button className="px-3 py-1.5 bg-gray-100 text-gray-700 hover:text-black rounded-md text-xs font-medium transition-colors border border-gray-200 flex items-center gap-1">
                            <Download className="w-4 h-4" />
                            Export
                        </button>
                        <div className="absolute right-0 mt-1 w-32 bg-white border border-gray-200 rounded-md shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-20">
                            <button onClick={exportToCSV} className="w-full px-3 py-2 text-xs text-left text-gray-700 hover:bg-gray-50 transition-colors">
                                Export CSV
                            </button>
                            <button onClick={exportToJSON} className="w-full px-3 py-2 text-xs text-left text-gray-700 hover:bg-gray-50 transition-colors">
                                Export JSON
                            </button>
                            <button onClick={exportAsSVG} className="w-full px-3 py-2 text-xs text-left text-gray-700 hover:bg-gray-50 transition-colors">
                                Export SVG
                            </button>
                        </div>
                    </div>

                    {/* Fullscreen Toggle */}
                    <button
                        onClick={() => setIsFullscreen(!isFullscreen)}
                        className="px-3 py-1.5 bg-gray-100 text-gray-700 hover:text-black rounded-md transition-colors border border-gray-200"
                        title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    >
                        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    </button>
                </div>
            </div>

            {/* Chart */}
            <div className={`heatmap-container ${isFullscreen ? 'h-[calc(100vh-150px)]' : ''}`}>
                <svg ref={svgRef} className="w-full h-full text-gray-900"></svg>
            </div>
        </div>
    );
};

export default HeatmapChart;