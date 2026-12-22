// src/charts/HeatMapChart.tsx

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as d3 from 'd3';
import {
    Palette, ZoomIn, ZoomOut, RotateCcw, Filter,
    Maximize2, Minimize2, Grid3X3
} from 'lucide-react';
import { autoFormatValue } from './chart.utils';

export interface HeatmapDataPoint {
    x: string | number;
    y: string | number;
    value: number;
}

interface HeatmapChartProps {
    data: HeatmapDataPoint[];
    title?: string;
    className?: string;
    isPreview?: boolean;
    embedded?: boolean;
}

type ColorScheme = 'purple' | 'blue' | 'emerald' | 'amber' | 'rose';

const COLOR_SCHEMES: Record<ColorScheme, { light: string; dark: string; name: string }> = {
    purple: { light: '#ECEDF3', dark: '#333347', name: 'Neutral' },
    blue: { light: '#EFF6FF', dark: '#0ea5e9', name: 'Ocean Blue' },
    emerald: { light: '#ECFDF5', dark: '#10B981', name: 'Forest Emerald' },
    amber: { light: '#FFFBEB', dark: '#F59E0B', name: 'Sunrise Amber' },
    rose: { light: '#FFF1F2', dark: '#F43F5E', name: 'Neon Rose' },
};

const HeatmapChart: React.FC<HeatmapChartProps> = ({
    data,
    title,
    className = "",
    isPreview = false,
    embedded = true
}) => {
    // --- STATE & REFS ---
    const containerRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);

    const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
    const [colorScheme, setColorScheme] = useState<ColorScheme>('purple');
    const [showValues, setShowValues] = useState(true);
    const [isFullScreen, setIsFullScreen] = useState(false);
    const [zoomLevel, setZoomLevel] = useState(1);
    const [showPaletteMenu, setShowPaletteMenu] = useState(false);

    // --- RESIZE OBSERVER ---
    useEffect(() => {
        if (!containerRef.current) return;
        const updateDimensions = () => {
            if (containerRef.current) {
                const { width, height } = containerRef.current.getBoundingClientRect();
                setDimensions({ width, height });
            }
        };
        updateDimensions();
        const observer = new ResizeObserver(updateDimensions);
        observer.observe(containerRef.current);
        return () => observer.disconnect();
    }, [isFullScreen]);

    useEffect(() => {
        const handleEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsFullScreen(false); };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, []);

    // --- D3 RENDERING LOGIC ---
    useEffect(() => {
        if (!data || data.length === 0 || !svgRef.current || dimensions.width === 0) return;

        // 1. Calculate Dynamic Dimensions
        const xValues = Array.from(new Set(data.map(d => String(d.x))));
        const yValues = Array.from(new Set(data.map(d => String(d.y))));

        // Define Minimum cell sizes for readability
        const MIN_CELL_WIDTH = 50;
        const MIN_CELL_HEIGHT = 35;

        const margin = { top: 50, right: 60, bottom: 100, left: 120 };

        // If data > available space, expand SVG to allow scrolling
        const requiredHeight = (yValues.length * MIN_CELL_HEIGHT) + margin.top + margin.bottom;
        const requiredWidth = (xValues.length * MIN_CELL_WIDTH) + margin.left + margin.right;

        const svgHeight = Math.max(dimensions.height, requiredHeight);
        const svgWidth = Math.max(dimensions.width, requiredWidth);

        const chartWidth = svgWidth - margin.left - margin.right;
        const chartHeight = svgHeight - margin.top - margin.bottom;

        // Clear previous
        d3.select(svgRef.current).selectAll("*").remove();

        const values = data.map(d => d.value);
        const minValue = Math.min(...values);
        const maxValue = Math.max(...values);

        const svg = d3.select(svgRef.current)
            .attr("width", svgWidth)
            .attr("height", svgHeight)
            .style("font-family", "inherit");

        const mainGroup = svg.append("g")
            .attr("transform", `translate(${margin.left},${margin.top})`);

        // Zoom Group
        const zoomGroup = mainGroup.append("g")
            .attr("transform", `scale(${zoomLevel})`)
            .style("transition", "transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1)");

        // Scales
        const xScale = d3.scaleBand().domain(xValues).range([0, chartWidth]).padding(0.05);
        const yScale = d3.scaleBand().domain(yValues).range([0, chartHeight]).padding(0.05);

        const scheme = COLOR_SCHEMES[colorScheme];
        const colorScale = d3.scaleSequential()
            .interpolator(d3.interpolateRgb(scheme.light, scheme.dark))
            .domain([minValue, maxValue]);

        // --- Highlight Layer ---
        const highlightLayer = zoomGroup.append("g").attr("class", "highlight-layer");
        const drawHighlight = (x: string, y: string) => {
            highlightLayer.selectAll("*").remove();
            highlightLayer.append("rect")
                .attr("x", 0).attr("y", yScale(y) || 0)
                .attr("width", chartWidth).attr("height", yScale.bandwidth())
                .attr("fill", "var(--bg-hover)").attr("rx", 4).style("opacity", 0.5);
            highlightLayer.append("rect")
                .attr("x", xScale(x) || 0).attr("y", 0)
                .attr("width", xScale.bandwidth()).attr("height", chartHeight)
                .attr("fill", "var(--bg-hover)").attr("rx", 4).style("opacity", 0.5);
        };
        const clearHighlight = () => highlightLayer.selectAll("*").remove();

        // --- Label Truncator ---
        const truncateLabel = (str: string, maxLength: number = 20) => {
            // If number is long, format it
            if (!isNaN(Number(str)) && str.length > 8) {
                return autoFormatValue(Number(str), 'label');
            }
            if (str.length > maxLength) return str.substring(0, maxLength) + '...';
            return str;
        };

        // --- Cells ---
        const cells = zoomGroup.selectAll(".heatmap-cell")
            .data(data)
            .enter().append("rect")
            .attr("class", "heatmap-cell")
            .attr("x", d => xScale(String(d.x)) || 0)
            .attr("y", d => yScale(String(d.y)) || 0)
            .attr("width", xScale.bandwidth())
            .attr("height", yScale.bandwidth())
            .attr("fill", d => colorScale(d.value))
            .attr("rx", 4).attr("ry", 4)
            .style("cursor", "pointer");

        // --- Events ---
        cells.on("mouseover", function (event, d) {
            const xStr = String(d.x);
            const yStr = String(d.y);

            d3.select(this)
                .style("filter", "brightness(0.9) contrast(1.2)")
                .attr("stroke", "var(--color-cogitx-purple-500)")
                .attr("stroke-width", 2);

            drawHighlight(xStr, yStr);

            // Tooltip
            const tooltipId = "d3-heatmap-tooltip";
            d3.select(`#${tooltipId}`).remove();
            const tooltip = d3.select("body").append("div")
                .attr("id", tooltipId)
                .attr("class", "fixed pointer-events-none z-[9999] bg-card border border-default p-4 rounded-lg shadow-lg min-w-[180px]")
                .html(`
                    <div class="text-xs font-bold text-secondary mb-2 uppercase tracking-wider border-b border-default/50 pb-2 flex flex-col gap-1">
                        <span>${truncateLabel(xStr, 30)}</span>
                        <span class="text-[10px] opacity-60">vs</span>
                        <span>${truncateLabel(yStr, 30)}</span>
                    </div>
                    <div class="flex items-center justify-between gap-4">
                        <span class="text-xs font-medium text-secondary">Value:</span>
                        <span class="text-base font-bold text-primary font-mono">${autoFormatValue(d.value, 'value')}</span>
                    </div>
                `);

            const tooltipNode = tooltip.node() as HTMLElement;
            if (tooltipNode) {
                const rect = tooltipNode.getBoundingClientRect();
                // Smart positioning
                tooltip.style("left", `${Math.min(event.pageX + 15, window.innerWidth - rect.width - 20)}px`)
                    .style("top", `${Math.min(event.pageY - 15, window.innerHeight - rect.height - 20)}px`);
            }
        })
            .on("mouseout", function () {
                d3.select(this).style("filter", "none").attr("stroke", "none");
                clearHighlight();
                d3.select("#d3-heatmap-tooltip").remove();
            });

        // --- Values Text ---
        if (showValues) {
            const minDim = Math.min(xScale.bandwidth(), yScale.bandwidth());
            if (minDim > 25) {
                zoomGroup.selectAll(".cell-text")
                    .data(data)
                    .enter().append("text")
                    .attr("x", d => (xScale(String(d.x)) || 0) + xScale.bandwidth() / 2)
                    .attr("y", d => (yScale(String(d.y)) || 0) + yScale.bandwidth() / 2)
                    .attr("text-anchor", "middle")
                    .attr("dominant-baseline", "middle")
                    .style("fill", d => ((d.value - minValue) / (maxValue - minValue) > 0.5 ? "white" : "var(--text-primary)"))
                    .style("font-size", `${Math.min(11, minDim / 2.5)}px`)
                    .style("font-weight", "600")
                    .style("pointer-events", "none")
                    .text(d => {
                        const v = d.value;
                        return autoFormatValue(v, 'value', 'number', minDim < 50);
                    });
            }
        }

        // --- Axes ---
        const xAxis = mainGroup.append("g")
            .attr("transform", `translate(0,${chartHeight})`)
            .call(d3.axisBottom(xScale).tickSize(0).tickPadding(10));

        xAxis.select(".domain").remove();
        xAxis.selectAll("text")
            .style("text-anchor", "end")
            .attr("transform", "rotate(-30)")
            .style("fill", "var(--text-secondary)")
            .style("font-size", "11px")
            .text(function () {
                // @ts-ignore
                return truncateLabel(d3.select(this).text());
            });

        const yAxis = mainGroup.append("g")
            .call(d3.axisLeft(yScale).tickSize(0).tickPadding(10));

        yAxis.select(".domain").remove();
        yAxis.selectAll("text")
            .style("fill", "var(--text-secondary)")
            .style("font-size", "11px")
            .text(function () {
                // @ts-ignore
                return truncateLabel(d3.select(this).text());
            });

    }, [data, dimensions, colorScheme, showValues, zoomLevel]);

    // --- ZOOM HANDLERS ---
    const handleZoomIn = () => setZoomLevel(p => Math.min(p + 0.2, 3));
    const handleZoomOut = () => setZoomLevel(p => Math.max(p - 0.2, 0.5));
    const handleReset = () => setZoomLevel(1);

    // --- RENDER HELPERS ---
    const wrapperClasses = isFullScreen
        ? "fixed inset-0 z-[9999] bg-card w-screen h-screen p-6 flex flex-col"
        : embedded
            ? `w-full h-full flex flex-col ${className}`
            : `w-full font-sans border bg-card border-default rounded-lg p-4 shadow-sm relative mt-4 ${className}`;

    const chartContainerClass = isFullScreen
        ? "flex-1 w-full min-h-0 overflow-auto bg-card/30 rounded-xl border border-default/30 scrollbar-cogitx"
        : embedded
            ? "flex-1 w-full min-h-0 overflow-auto scrollbar-cogitx"
            : "h-[500px] w-full overflow-auto bg-card/30 rounded-xl border border-default/30 scrollbar-cogitx";

    const content = (
        <div ref={isFullScreen ? undefined : containerRef} className={wrapperClasses}>

            {/* HEADER & CONTROLS */}
            {!isPreview && (
                <div className={`flex flex-col lg:flex-row gap-4 shrink-0 mb-4 ${embedded ? 'justify-end' : 'justify-between'}`}>

                    {!embedded && (
                        <div>
                            <h2 className="text-lg font-bold text-primary tracking-tight">{title || 'Heatmap Analysis'}</h2>
                            <div className="text-xs text-secondary mt-1 flex items-center gap-2">
                                <Grid3X3 className="w-3 h-3" />
                                <span>{data.length} data points</span>
                            </div>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Zoom Controls */}
                        <div className="flex bg-secondary p-1 rounded-md border border-default items-center">
                            <button onClick={handleZoomOut} disabled={zoomLevel <= 0.5} className="p-1.5 rounded-sm text-secondary hover:text-primary disabled:opacity-30 transition-colors"><ZoomOut className="w-3.5 h-3.5" /></button>
                            <div className="w-px h-3 bg-default mx-0.5"></div>
                            <button onClick={handleReset} className="p-1.5 rounded-sm text-secondary hover:text-primary transition-colors" title="Reset Zoom"><RotateCcw className="w-3.5 h-3.5" /></button>
                            <div className="w-px h-3 bg-default mx-0.5"></div>
                            <button onClick={handleZoomIn} disabled={zoomLevel >= 3} className="p-1.5 rounded-sm text-secondary hover:text-primary disabled:opacity-30 transition-colors"><ZoomIn className="w-3.5 h-3.5" /></button>
                        </div>

                        {/* Value Toggle */}
                        <button
                            onClick={() => setShowValues(!showValues)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all border ${showValues
                                ? 'bg-primary text-white border-primary shadow-sm'
                                : 'bg-card border-default text-secondary hover:bg-hover'
                                }`}
                        >
                            <Filter className="w-3.5 h-3.5" />
                            <span>Values</span>
                        </button>

                        {/* Palette Picker */}
                        <div className="relative">
                            <button onClick={() => setShowPaletteMenu(!showPaletteMenu)} className="flex items-center gap-1.5 px-3 py-1.5 bg-card text-secondary hover:text-primary rounded-md text-xs font-medium border border-default transition-colors">
                                <Palette className="w-3.5 h-3.5" />
                                <span>{COLOR_SCHEMES[colorScheme].name}</span>
                            </button>
                            {showPaletteMenu && (
                                <div className="absolute right-0 mt-2 w-40 bg-card border border-default rounded-lg shadow-xl z-20 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                                    {(Object.keys(COLOR_SCHEMES) as ColorScheme[]).map(s => (
                                        <button
                                            key={s}
                                            onClick={() => { setColorScheme(s); setShowPaletteMenu(false); }}
                                            className={`w-full px-3 py-2 text-xs text-left hover:bg-hover flex items-center gap-2 ${colorScheme === s ? 'bg-secondary/50 text-primary font-semibold' : 'text-secondary'}`}
                                        >
                                            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLOR_SCHEMES[s].dark }}></div>
                                            {COLOR_SCHEMES[s].name}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Fullscreen (hide if embedded) */}
                        {!embedded && (
                            <button
                                onClick={() => setIsFullScreen(!isFullScreen)}
                                className="p-1.5 ml-1 text-secondary hover:text-primary hover:bg-hover rounded-md transition-colors"
                            >
                                {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* SCROLLABLE CHART CONTAINER */}
            <div ref={scrollContainerRef} className={chartContainerClass}>
                <svg ref={svgRef} className="block touch-pan-x touch-pan-y"></svg>
                {dimensions.width === 0 && <div className="p-4 text-xs text-secondary">Initializing...</div>}
            </div>

        </div>
    );

    if (isFullScreen) return createPortal(content, document.body);
    return content;
};

export default HeatmapChart;