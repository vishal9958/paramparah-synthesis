/* eslint-disable @typescript-eslint/no-unused-vars */
import React, { useState, memo, useRef, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ResponsiveContainer } from 'recharts';
import {
  Download, TrendingUp, Filter, Eye, EyeOff,
  BarChart3, Palette, Pin,
  Maximize2, Minimize2, Table as TableIcon,
  Target,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Sigma,
} from 'lucide-react';
import type { ChartProps } from './chart.types';
import { COLOR_PALETTES, getPalette, type PaletteKey } from './chart.theme';
import { autoFormatValue, normalizeChartData } from './chart.utils';
import { downloadBlob } from '../../utils/downloadBlob';
import MetricCard from './MetricCard';
import HeatmapChart from './HeatMapChart';
import ChartTable from './ChartTable';

// Renderers
import { renderBarChart } from './renderers/BarRenderer';
import { renderLineChart } from './renderers/LineRenderer';
import { renderAreaChart } from './renderers/AreaRenderer';
import { renderPieChart } from './renderers/PieRenderer';
import { renderScatterChart } from './renderers/ScatterRenderer';

import apiClient from '../../api/axios';
import DashSelectionModel from '../ui/DashSelectionModel';
import { ChatTochart } from './ChatToChart';

// ── Mobile Collapsible Section ───────────────────────────────────────────────
const MobileCollapsibleSection: React.FC<{
  title: string;
  isExpanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  defaultExpanded?: boolean;
  headerAction?: React.ReactNode;
}> = ({ title, isExpanded, onToggle, children, headerAction }) => {
  return (
    <div className="mb-3 font-sans">
      <div className="w-full px-3 py-3 bg-secondary flex items-center justify-between hover:bg-hover transition-colors">

        {/* LEFT: headerAction buttons (Short, Filter, Expand) */}
        <div
          className="flex items-center gap-2"
          onClick={(e) => e.stopPropagation()} // prevent toggle when clicking buttons
        >
          {headerAction && headerAction}
          {title && <span className="text-primary font-semibold text-sm">{title}</span>}
        </div>

        {/* RIGHT: chevron toggle */}
        <button
          onClick={onToggle}
          className="p-1 rounded hover:bg-hover transition-colors"
        >
          {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>

      </div>
      <div className={`transition-all duration-300 ease-in-out overflow-hidden ${isExpanded ? 'max-h-1250 opacity-100' : 'max-h-0 opacity-0'
        }`}>
        <div className="p-0 font-sans lg:p-4">{children}</div>
      </div>
    </div>
  );
};

// Chart type buttons (used in mobile controls)
const chartTypeButtons = [
  { type: 'area', label: 'Area', icon: '📊' },
  { type: 'line', label: 'Line', icon: '📈' },
  { type: 'bar', label: 'Bar', icon: '📊' },
  // { type: 'pie', label: 'Pie', icon: '🥧' },
];
interface ChartFullscreenProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}
// Custom Tooltip
const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-card border border-default p-3 rounded-lg shadow-lg max-w-xs">
        <p className="text-secondary text-sm mb-2 font-semibold border-b border-default pb-1">{label}</p>
        {payload.map((entry: any, index: number) => (
          <div key={index} className="my-2">
            <p className="text-xl font-semibold flex items-center justify-between gap-2" style={{ color: entry.color }}>
              <span>{entry.name}:</span>
              <span>{autoFormatValue(entry.value, entry.dataKey)}</span>
            </p>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

// iOS detection
const isIOS = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
};

const ChartFullscreen = ({ isOpen, onClose, title, children }: ChartFullscreenProps) => {
  useEffect(() => {
    if (isOpen) {
      // Save scroll position
      const scrollY = window.scrollY;

      // Lock body - same as data table
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
      document.body.style.height = '100%';
      document.body.style.overflow = 'hidden';

      // Add class to identify fullscreen open
      document.body.classList.add('chart-fullscreen-open');

      // Handle orientation change
      const handleOrientationChange = () => {
        // Force a re-render or adjust layout if needed
        window.dispatchEvent(new Event('resize'));
      };

      window.addEventListener('orientationchange', handleOrientationChange);
      window.addEventListener('resize', handleOrientationChange);

      return () => {
        // Restore body
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
        document.body.style.height = '';
        document.body.style.overflow = '';
        document.body.classList.remove('chart-fullscreen-open');

        // Remove event listeners
        window.removeEventListener('orientationchange', handleOrientationChange);
        window.removeEventListener('resize', handleOrientationChange);

        // Restore scroll position
        window.scrollTo(0, scrollY);
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 999999,
        backgroundColor: '#fff',
        display: 'flex',
        flexDirection: 'column',
        // Critical for iOS
        ...(isIOS() && {
          WebkitOverflowScrolling: 'touch',
          transform: 'translateZ(0)',
          WebkitTransform: 'translateZ(0)',
        })
      }}
    >
      {/* Fixed Header - matches your IosFullscreen style */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          backgroundColor: '#f3f4f6',
          padding: '12px 16px',
          borderBottom: '1px solid #e5e7eb',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          // Safe area handling for notches
          paddingTop: 'env(safe-area-inset-top)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <h3 style={{ fontSize: '16px', fontWeight: '600', margin: 0, color: '#111827' }}>
          {title}
        </h3>
        <button
          onClick={onClose}
          style={{
            padding: '8px 16px',
            backgroundColor: '#ef4444',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            fontSize: '14px',
            fontWeight: '500',
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          Close
        </button>
      </div>

      {/* Scrollable Content - exactly matching data table behavior */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          padding: '16px',
          backgroundColor: '#fff',
          // Ensure chart fills available space
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};
const Chart: React.FC<ChartProps> = ({
  chartData,
  chartType: initialChartType,
  message_id,
  chartTitle,
  isLoading = false,
  shouldSaveChart = true,
  isPreview = false,
  shouldSaveDashboard = true,
  onFetchRows,
  isChat = false,
  // webContent
}) => {
  // --- 1. DATA NORMALIZATION ---
  const normalizedData = useMemo(() =>
    normalizeChartData(chartData, initialChartType, chartTitle),
    [chartData, initialChartType, chartTitle]);

  const {
    data: processedData,
    tableData,
    xAxisKey,
    dataKeys,
    source,
    pagination,
    yAxisTypes
  } = normalizedData;
  const isV2 = source === 'v2';

  // --- 2. STATE ---
  const chartRef = useRef<HTMLDivElement>(null);
  // View State
  const [viewMode, setViewMode] = useState<'chart' | 'table'>(isV2 ? 'table' : 'chart');
  const [currentChartType, setCurrentChartType] = useState<string>(initialChartType);
  const [activePalette, setActivePalette] = useState<PaletteKey>('default');
  const [isFullScreen, setIsFullScreen] = useState(false);
  //const [isModalOpen, setIsModalOpen] = useState(false);
  //  const [showInsights, setShowInsights] = useState(true);
  // Chart display options (mobile uses these too via mobile controls)
  const [showLegend, setShowLegend] = useState(true);
  const [showBrush, setShowBrush] = useState(false);
  const [animationEnabled, setAnimationEnabled] = useState(true);
  const [showChartFullscreen, setShowChartFullscreen] = useState(false);
  // Data Interaction State
  // When a chart has multiple KPIs/series, only show the first one by default —
  // the rest stay toggleable via the series pills, not all plotted at once.
  const [hiddenDataKeys, setHiddenDataKeys] = useState<Set<string>>(
    () => new Set(dataKeys.length > 1 ? dataKeys.slice(1) : [])
  );
  const [quickFilter, setQuickFilter] = useState<string>('all');
  const [chartTypes, setChartTypes] = useState<string[]>([]);

  // Target / Benchmark State
  const [benchmarkValue, setBenchmarkValue] = useState<number | null>(null);
  const [showBenchmarkInput, setShowBenchmarkInput] = useState(false);

  // UI State
  const [isSaveDashboardModalOpen, setIsSaveDashboardModalOpen] = useState(false);
  const [showPaletteMenu, setShowPaletteMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [tableIsShortFormat, setTableIsShortFormat] = useState(true);
  const [tableShowFilters, setTableShowFilters] = useState(false);


  const [isMobile, setIsMobile] = useState(false);
  const [mobileExpandedSections, setMobileExpandedSections] = useState({
    overview: false,
    chart: false,
    table: true,
  });

  const [isTableFullScreen, setIsTableFullScreen] = useState(false);

  const exportRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const toggleMobileSection = (section: keyof typeof mobileExpandedSections) => {
    setMobileExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  // --- 3. DATA PROCESSING ---
  const finalChartData = useMemo(() => {
    let filtered = [...processedData];
    const primaryKey = dataKeys[0];
    if (quickFilter !== 'all' && primaryKey) {
      filtered.sort((a, b) => (Number(b[primaryKey]) || 0) - (Number(a[primaryKey]) || 0));
      if (quickFilter === 'top5') filtered = filtered.slice(0, 5);
      else if (quickFilter === 'top10') filtered = filtered.slice(0, 10);
      else if (quickFilter === 'bottom5') filtered = filtered.slice(-5).reverse();
      else if (quickFilter === 'bottom10') filtered = filtered.slice(-10).reverse();
    }
    return filtered;
  }, [processedData, quickFilter, dataKeys]);

  const visibleKeys = dataKeys.filter(k => !hiddenDataKeys.has(k));
  const currentPalette = getPalette(activePalette);

  const smartDisplaySettings = useMemo(() => {
    const dataPointCount = finalChartData.length;
    return {
      showEveryNthLabel: dataPointCount > 30 ? 5 : dataPointCount > 20 ? 3 : dataPointCount > 15 ? 2 : 0,
      autoEnableBrush: dataPointCount > 20,
      reducedDotSize: dataPointCount > 30,
      labelAngle: dataPointCount > 15 ? -45 : dataPointCount > 10 ? -30 : 0,
    };
  }, [finalChartData.length]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setIsFullScreen(false); setIsTableFullScreen(false); }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) setShowExportMenu(false);
      if (targetRef.current && !targetRef.current.contains(event.target as Node)) setShowBenchmarkInput(false);
    };
    if (showExportMenu || showBenchmarkInput) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showExportMenu, showBenchmarkInput]);

  useEffect(() => {
    if (initialChartType === 'pie') setChartTypes(['pie']);
    else setChartTypes(['line', 'bar', 'area']);
  }, [initialChartType]);

  // --- 4. HANDLERS ---
  const toggleFullScreen = () => setIsFullScreen(!isFullScreen);

  const toggleDataKey = (key: string) => {
    setHiddenDataKeys(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  // Shared by every export path below (client-side CSV/JSON, dedicated exportToCSV/
  // exportToJSON, and the chart-image export) instead of each reimplementing the
  // blob → object URL → anchor click → revoke dance independently.
  const exportToCSVClient = () => {
    const headers = [xAxisKey, ...visibleKeys].join(',');
    const rows = finalChartData.map(row =>
      [xAxisKey, ...visibleKeys].map(key => {
        const value = row[key];
        const s = String(value ?? '');
        return (s.includes(',') || s.includes('\n') || s.includes('"')) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(',')
    );
    downloadBlob([headers, ...rows].join('\n'), 'text/csv;charset=utf-8;', `${normalizedData.title || 'chart-export'}.csv`);
  };

  const exportToJSONClient = () => {
    downloadBlob(JSON.stringify(finalChartData, null, 2), 'application/json', `${normalizedData.title || 'chart-export'}.json`);
  };

  const handleStreamingExport = async () => {
    if (!message_id) { exportToCSVClient(); return; }
    try {
      setIsExporting(true);
      const endpoint = `/chat/${message_id}/export`;
      const response = await apiClient.get(endpoint, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${normalizedData.title || 'export'}.csv`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Export failed', error);
      exportToCSVClient();
    } finally {
      setIsExporting(false);
      setShowExportMenu(false);
    }
  };

  const handleExport = (type: string) => {
    if (isV2 && type === 'csv') { handleStreamingExport(); setShowExportMenu(false); }
    else {
      setShowExportMenu(false);
      if (type === 'csv') exportToCSVClient();
      else if (type === 'json') exportToJSONClient();
    }
  };
  const cleanedChartData = useMemo(() => {
    // Guard: ensure chartData is a valid array before mapping
    if (!Array.isArray(chartData)) return [];

    return chartData.map((item) => {
      const cleaned: any = { ...item };
      Object.keys(cleaned).forEach((key) => {
        if (cleaned[key] === null || cleaned[key] === undefined) {
          cleaned[key] = 0;
        } else if (typeof cleaned[key] === "string") {
          const trimmed = cleaned[key].trim();
          if (/^[+-]?[\d,]+(?:\.\d+)?\s*%$/.test(trimmed)) {
            const numValue = parseFloat(trimmed.replace(/[%\s,]/g, ''));
            cleaned[key] = isNaN(numValue) ? cleaned[key] : numValue;
          } else if (trimmed !== '' && !isNaN(Number(trimmed))) {
            cleaned[key] = Number(trimmed);
          }
        }
      });
      return cleaned;
    });
  }, [chartData]);

  // --- 5. RENDER HELPERS ---
  const renderChartContent = () => {
    if (currentChartType === 'heatmap') return <HeatmapChart title="" data={processedData as any} isPreview={isPreview} />;
    if (currentChartType === 'metric_card') return <MetricCard title="" metrics={processedData as any} />;
    const props = {
      data: finalChartData,
      xAxisKey,
      dataKeys: visibleKeys,
      palette: currentPalette.colors,
      showGrid: isPreview ? false : true,
      showLegend: isPreview ? false : showLegend,
      showBrush: isPreview ? false : showBrush,
      animationEnabled,
      benchmarkValue,
      yAxisTypes,
      chartRef,
      smartDisplaySettings,
      CustomTooltip,
    };
    return (
      <ResponsiveContainer width="100%" height="100%">
        {(() => {
          switch (currentChartType) {
            case 'bar': return renderBarChart(props);
            case 'line': return renderLineChart(props);
            case 'area': return renderAreaChart(props);
            case 'pie': return renderPieChart(props);
            case 'scatter': return renderScatterChart(props);
            default: return renderBarChart(props);
          }
        })() as React.ReactElement}
      </ResponsiveContainer>
    );
  };

  const showStandardControls = !['heatmap', 'metric_card'].includes(currentChartType as string);
  const exportToCSV = () => {
    const headers = [xAxisKey, ...dataKeys].join(",");
    const rows = cleanedChartData
      .map((item) => [xAxisKey, ...dataKeys].map((key) => item[key]).join(","))
      .join("\n");
    downloadBlob(`${headers}\n${rows}`, "text/csv", `${chartTitle || "chart"}-data.csv`);
  };

  const exportToJSON = () => {
    downloadBlob(JSON.stringify(cleanedChartData, null, 2), "application/json", `${chartTitle || "chart"}-data.json`);
  };

  const exportChartAsImage = async () => {
    if (!chartRef.current) return;

    try {
      const allSvgs = Array.from(
        chartRef.current.querySelectorAll("svg.recharts-surface"),
      ) as SVGSVGElement[];

      if (allSvgs.length === 0) return;

      const svgElement = allSvgs.reduce((largest, current) => {
        const currentWidth = parseInt(current.getAttribute("width") || "0");
        const currentHeight = parseInt(current.getAttribute("height") || "0");
        const largestWidth = parseInt(largest.getAttribute("width") || "0");
        const largestHeight = parseInt(largest.getAttribute("height") || "0");
        return currentWidth * currentHeight > largestWidth * largestHeight
          ? current
          : largest;
      });

      // Serialize SVG and export as image
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svgElement);
      const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
      downloadBlob(svgBlob, "image/svg+xml;charset=utf-8", "chart.svg");
    } catch (error) {
      console.error("Failed to export chart:", error);
    }
  };
  const renderControls = () => (
    <div className="flex flex-wrap gap-2">
      {currentChartType !== "pie" && (
        <div className="relative group/filter hidden md:block">
          <button className="px-3 py-1.5 bg-card border border-default text-secondary hover:text-primary rounded-md text-xs font-semibold transition-colors flex items-center gap-1">
            <Filter className="w-4 h-4" />
            {quickFilter === "all"
              ? "Filter"
              : quickFilter.replace(/(\d+)/, " $1").toUpperCase()}
          </button>
          <div className="absolute right-0 mt-1 w-36 bg-card border border-default rounded-md shadow-lg opacity-0 invisible group-hover/filter:opacity-100 group-hover/filter:visible transition-all z-20">
            {["all", "top5", "top10", "bottom5", "bottom10"].map((filter) => (
              <button
                key={filter}
                onClick={() => setQuickFilter(filter)}
                className={`w-full px-3 py-2 text-xs text-left cursor-pointer transition-colors ${quickFilter === filter
                  ? "bg-cogitx-purple text-white"
                  : "text-primary hover:bg-secondary"
                  }`}
              >
                {filter === "all"
                  ? "Show All"
                  : filter.replace(/(\d+)/, " $1").toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}

      {currentChartType !== "pie" && (
        <div className="relative hidden md:block">
          <button
            onClick={() => setShowBenchmarkInput(!showBenchmarkInput)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all shadow-sm border ${benchmarkValue !== null
              ? "bg-red-500 text-white border-red-500"
              : "bg-card border-default text-secondary hover:bg-hover"
              }`}
          >
            <Target className="w-4 h-4 inline mr-1" />
            Target
          </button>
          {showBenchmarkInput && (
            <div className="absolute right-0 mt-1 p-3 w-48 bg-card border border-default rounded-md shadow-lg z-20">
              <input
                type="number"
                placeholder="Target value"
                className="w-full px-2 py-1.5 text-xs border border-default rounded bg-secondary text-primary"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const val = parseFloat(
                      (e.target as HTMLInputElement).value,
                    );
                    if (!isNaN(val)) {
                      setBenchmarkValue(val);
                      setShowBenchmarkInput(false);
                    }
                  }
                }}
              />
              <div className="flex gap-2 mt-2">
                <button
                  onClick={() => {
                    setBenchmarkValue(null);
                    setShowBenchmarkInput(false);
                  }}
                  className="flex-1 px-2 py-1 text-xs bg-secondary hover:bg-hover text-primary rounded"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex bg-secondary rounded-md overflow-hidden border border-default">
        {chartTypeButtons.map(({ type, label, icon }) => (
          <button
            key={type}
            onClick={() => setCurrentChartType(type)}
            className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${currentChartType === type
              ? "bg-cogitx-purple text-white"
              : "text-secondary hover:bg-hover"
              }`}
            title={label}
          >
            {icon}
          </button>
        ))}
      </div>

      <div className="flex gap-1 bg-secondary rounded-md overflow-hidden border border-default">
        {/* {currentChartType !== "pie" && (
          <button
            onClick={() => setShowGrid(!showGrid)}
            className={`px-2 py-1.5 text-xs transition-colors cursor-pointer ${showGrid ? "text-cogitx-purple" : "text-secondary"}`}
            title="Toggle Grid"
          >
            <Filter className="w-4 h-4" />
          </button>
        )} */}
        {currentChartType !== "pie" && (
          <button
            onClick={() => setShowLegend(!showLegend)}
            className={`px-2 py-1.5 text-xs transition-colors cursor-pointer ${showLegend ? "text-cogitx-purple" : "text-secondary"}`}
            title="Toggle Legend"
          >
            {showLegend ? (
              <Eye className="w-4 h-4" />
            ) : (
              <EyeOff className="w-4 h-4" />
            )}
          </button>
        )}
        {currentChartType !== "pie" && (
          <button
            onClick={() => setShowBrush(!showBrush)}
            className={`px-2 py-1.5 text-xs transition-colors cursor-pointer ${showBrush ? "text-cogitx-purple" : "text-secondary"}`}
            title="Toggle Zoom Slider"
          >
            <TrendingUp className="w-4 h-4" />
          </button>
        )}
        {currentChartType === "pie" && (
          <button
            onClick={() => setAnimationEnabled(!animationEnabled)}
            className={`px-2 py-1.5 text-xs transition-colors cursor-pointer ${animationEnabled ? "text-cogitx-purple" : "text-secondary"}`}
            title="Toggle Animation"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="relative group/export hidden md:block">
        <button className="md:flex px-3 py-1.5 bg-secondary cursor-pointer text-secondary hover:text-primary rounded-md text-xs font-medium transition-colors border border-default flex items-center gap-1">
          <Download className="w-4 h-4" />
          Export
        </button>
        <div className="absolute right-0 mt-1 w-32 bg-card border border-default rounded-md shadow-lg opacity-0 invisible group-hover/export:opacity-100 group-hover/export:visible transition-all z-20">
          <button
            onClick={exportToCSV}
            className="w-full px-3 py-2 text-xs text-left cursor-pointer text-primary hover:bg-secondary transition-colors"
          >
            Export CSV
          </button>
          <button
            onClick={exportToJSON}
            className="w-full px-3 py-2 text-xs text-left cursor-pointer text-primary hover:bg-secondary transition-colors"
          >
            Export JSON
          </button>
          <button
            onClick={exportChartAsImage}
            className="w-full px-3 py-2 text-xs text-left cursor-pointer text-primary hover:bg-secondary transition-colors"
          >
            Export PNG
          </button>
        </div>
      </div>
    </div>
  );
  // Mobile series toggle pills — max 3 per row
  const renderMobileSeriesToggle = () => {
    if (dataKeys.length <= 1 || currentChartType === 'pie' || viewMode !== 'chart') return null;
    return (
      <div className="flex flex-wrap gap-2 mt-3">
        {dataKeys.map((key, index) => (
          <button
            key={key}
            onClick={() => toggleDataKey(key)}
            className={`w-[calc(33.33%-6px)] min-w-0 truncate px-2 py-1.5 rounded text-xs font-semibold text-center border transition-all ${hiddenDataKeys.has(key) ? 'bg-secondary text-secondary border-default opacity-50' : 'text-white border-transparent'
              }`}
            style={{ backgroundColor: hiddenDataKeys.has(key) ? undefined : currentPalette.colors[index % currentPalette.colors.length] }}
            title={key}
          >
            {key}
          </button>
        ))}
      </div>
    );
  };


  if (!processedData.length && !isV2) return <div className="p-10 text-center text-secondary">No data available.</div>;

  // Container classes — old file's bordered card style
  const containerClasses = isFullScreen
    ? 'fixed inset-0 z-[9999] bg-card w-screen h-screen p-6 flex flex-col overflow-auto animate-in fade-in zoom-in-95 duration-200'
    : isPreview
      ? 'w-full h-full p-0 m-0 border-none bg-transparent shadow-none'
      : 'w-full font-sans border bg-card border-default rounded-lg p-0 lg:p-4 shadow-sm transition-all duration-300 relative mt-4';


  // Mobile table fullscreen portal
  const mobileTableFullScreen = isTableFullScreen ? createPortal(
    <div className="fixed inset-0 z-9999 bg-card flex flex-col" style={{ margin: 0 }}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-default bg-card shrink-0">
        <h2 className="text-base font-bold text-primary">Data Table</h2>
        <button onClick={() => setIsTableFullScreen(false)} className="px-4 py-1.5 bg-red-500 text-white text-sm font-semibold rounded-md hover:bg-red-600 transition-colors">Close</button>
      </div>
      <div className="flex-1 overflow-auto p-4">
        <ChartTable data={{ ...normalizedData, data: tableData }} id={message_id ?? 'default'} isLoading={isLoading} onFetchRows={onFetchRows} />
      </div>
    </div>,
    document.body
  ) : null;

  // ── DESKTOP TOOLBAR — exactly as old file (two clean rows) ───────────────
  const desktopToolbar = (
    <div className="flex flex-col gap-2">
      {/* Row 1 — Pin, Chart/Table toggle, Export, Fullscreen */}
      <div className="flex items-center justify-end gap-1.5">
        {isChat && <ChatTochart />}
        {shouldSaveChart && (
          <button onClick={() => setIsSaveDashboardModalOpen(true)} title="Pin to a dashboard" aria-label="Pin to a dashboard" className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-edge-2 transition-colors text-fg-muted hover:text-fg-primary">
            <Pin className="w-3.5 h-3.5" />
          </button>
        )}
        {isV2 && (
          <div className="flex items-center gap-0.5 p-0.5 bg-edge-2 rounded-md">
            <button onClick={() => setViewMode('chart')} title="Chart view" className={`flex items-center justify-center w-7 h-7 rounded-[5px] transition-colors ${viewMode === 'chart' ? 'bg-card text-fg-primary shadow-sm' : 'text-fg-muted hover:text-fg-primary'}`}>
              <BarChart3 className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setViewMode('table')} title="Table view" className={`flex items-center justify-center w-7 h-7 rounded-[5px] transition-colors ${viewMode === 'table' ? 'bg-card text-fg-primary shadow-sm' : 'text-fg-muted hover:text-fg-primary'}`}>
              <TableIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {shouldSaveChart && <div className="relative" ref={exportRef}>
          <button onClick={() => setShowExportMenu(!showExportMenu)} className="flex items-center gap-1.5 px-3 h-8 bg-card border border-edge-3 text-fg-muted hover:text-fg-primary hover:bg-edge-1 rounded-md text-xs font-medium transition-colors">
            {isExporting ? <span className="w-3.5 h-3.5 border-2 border-fg-muted border-t-transparent rounded-full animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Export
          </button>
          {showExportMenu && (
            <div className="absolute top-full right-0 mt-1 w-40 bg-card border border-edge-3 rounded-md shadow-lg z-20">
              <button onClick={() => handleExport('csv')} className="w-full text-left px-3 py-2 text-xs hover:bg-edge-1 text-fg-primary"><span>Export CSV</span></button>
              {/* <button onClick={() => handleExport('json')} className="w-full text-left px-3 py-2 text-xs hover:bg-hover text-primary">Export JSON</button> */}
            </div>
          )}
        </div>}
        {!isPreview && (
          <button onClick={toggleFullScreen} title={isFullScreen ? 'Exit fullscreen' : 'Fullscreen'} className="flex items-center justify-center w-8 h-8 bg-card border border-edge-3 text-fg-muted hover:text-fg-primary hover:bg-edge-1 rounded-md transition-colors">
            {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Row 2 — Target, Top/Bottom, Chart types, Palette (chart mode only) */}
      {viewMode === 'chart' && showStandardControls && (
        <div className="flex items-center justify-end gap-2">
          {/* Target */}
          <div className="relative" ref={targetRef}>
            <button
              onClick={() => setShowBenchmarkInput(!showBenchmarkInput)}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors border ${benchmarkValue !== null
                ? 'bg-red-100 text-red-600 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'
                : 'bg-card border-default text-secondary hover:bg-hover'
                }`}
            >
              <Target className="w-3.5 h-3.5" /> {benchmarkValue !== null ? 'Target On' : 'Target'}
            </button>
            {showBenchmarkInput && (
              <div className="absolute top-full right-0 mt-2 p-3 w-48 bg-card border border-default rounded-lg shadow-xl z-50 animate-in fade-in slide-in-from-top-2">
                <label className="text-xs font-semibold text-secondary mb-1 block">Set Target Value</label>
                <input
                  type="number" placeholder="e.g. 1000"
                  className="w-full px-2 py-1.5 text-xs border border-default rounded bg-secondary text-primary focus:outline-none focus:border-cogitx-purple"
                  onKeyDown={(e) => { if (e.key === 'Enter') { const val = parseFloat((e.target as HTMLInputElement).value); if (!isNaN(val)) { setBenchmarkValue(val); setShowBenchmarkInput(false); } } }}
                  autoFocus
                />
                {benchmarkValue !== null && (
                  <button onClick={() => { setBenchmarkValue(null); setShowBenchmarkInput(false); }} className="mt-2 w-full text-xs text-red-500 hover:text-red-600 py-1">Clear Target</button>
                )}
              </div>
            )}
          </div>

          {/* Top/Bottom Filter */}
          <div className="relative group">
            <button className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-card border border-default rounded-md text-secondary hover:text-primary hover:bg-hover transition-colors">
              <Filter className="w-3.5 h-3.5" /> Top/Bottom
            </button>
            <div className="absolute top-full right-0 mt-1 w-32 bg-card border border-default rounded-md shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-20 overflow-hidden">
              {['all', 'top5', 'top10', 'bottom5'].map((f) => (
                <button key={f} onClick={() => setQuickFilter(f)} className={`w-full text-left px-3 py-2 text-xs hover:bg-hover ${quickFilter === f ? 'text-cogitx-purple font-semibold' : 'text-primary'}`}>
                  {f === 'all' ? 'Show All' : f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {/* Chart Type switcher + Palette */}
          <div className="flex bg-secondary p-1 rounded-md border border-default items-center">
            {chartTypes.map((type) => (
              <button key={type} onClick={() => setCurrentChartType(type)} className={`p-1.5 rounded-sm transition-all ${currentChartType === type ? 'bg-card text-cogitx-purple shadow-sm' : 'text-secondary hover:text-primary'}`}>
                {type === 'bar' && <BarChart3 className="w-3.5 h-3.5" />}
                {type === 'line' && <TrendingUp className="w-3.5 h-3.5" />}
                {type === 'area' && <TrendingUp className="w-3.5 h-3.5 fill-current opacity-50" />}
                {type === 'pie' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21.21 15.89A10 10 0 1 1 8 2.83" /><path d="M22 12A10 10 0 0 0 12 2v10z" />
                  </svg>
                )}
              </button>
            ))}
            <div className="w-px h-4 bg-gray-300 mx-1" />
            <div className="relative">
              <button onClick={() => setShowPaletteMenu(!showPaletteMenu)} className="p-1.5 text-secondary hover:text-primary rounded-sm">
                <Palette className="w-3.5 h-3.5" />
              </button>
              {showPaletteMenu && (
                <div className="absolute top-full right-0 mt-2 w-40 bg-card border border-default rounded-md shadow-xl z-50 p-1">
                  {Object.entries(COLOR_PALETTES).map(([key, pal]) => (
                    <button key={key} onClick={() => { setActivePalette(key as PaletteKey); setShowPaletteMenu(false); }} className="flex items-center gap-2 w-full px-2 py-1.5 text-xs hover:bg-hover rounded-sm">
                      <div className="flex gap-0.5">{pal.colors.slice(0, 3).map((c) => <div key={c} className="w-2 h-2 rounded-full" style={{ backgroundColor: c }} />)}</div>
                      <span className="text-primary">{pal.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const content = (
    <div ref={isFullScreen ? undefined : chartRef} className={containerClasses} style={isFullScreen ? { margin: 0 } : undefined}>

      {!isPreview && (
        <div className="hidden lg:flex flex-col lg:flex-row lg:items-center justify-between mb-4 gap-4">
          <div>
            <h2 className="text-md font-bold text-fg-primary tracking-tight">{normalizedData.title || 'Analysis'}</h2>
            {showStandardControls && (
              <p className="text-xs text-fg-muted mt-0.5">
                {pagination ? pagination.total_rows : processedData.length} Rows &middot; {visibleKeys.length} Metrics
              </p>
            )}
          </div>
          {/* Desktop toolbar only — hidden on mobile */}
          {!isMobile && desktopToolbar}
        </div>
      )}

      {/* ── MOBILE layout ─────────────────────────────────────────────── */}
      {isMobile && !isPreview ? (
        <div
          className="ios-safe-container"
          style={{
            position: 'relative', isolation: 'isolate', zIndex: 0, height: 'auto', minHeight: '100%',
            ...(isIOS() && { transform: 'translateZ(0)', WebkitTransform: 'translateZ(0)' })
          }}
        >
          {/* 1. Overview — always visible on mobile (not gated by Insights button) */}


          {/* 3. Data Table */}
          <MobileCollapsibleSection
            title=""
            isExpanded={mobileExpandedSections.table}
            onToggle={() => toggleMobileSection('table')}
            headerAction={
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setTableIsShortFormat(!tableIsShortFormat)}
                  className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md border transition-colors ${!tableIsShortFormat
                    ? 'bg-cogitx-purple text-white border-cogitx-purple'
                    : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                >
                  <Sigma className="w-3.5 h-3.5" />
                  <span>{tableIsShortFormat ? 'Short' : 'Full'}</span>
                </button>

                <button
                  onClick={() => setTableShowFilters(!tableShowFilters)}
                  className={`p-1 rounded border transition-colors ${tableShowFilters
                    ? 'bg-cogitx-purple text-white border-cogitx-purple'
                    : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={() => setIsTableFullScreen(true)}
                  className="p-1 rounded text-secondary hover:text-primary transition-colors"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            }
          >
            <div className="px-0 pt-0 pb-0">
              <div className="w-full overflow-x-auto">
                <ChartTable
                  data={{ ...normalizedData, data: tableData }}
                  id={message_id ?? 'default'}
                  isLoading={isLoading}
                  onFetchRows={onFetchRows}
                  isShortFormat={tableIsShortFormat}
                  showFilters={tableShowFilters}
                />
              </div>
            </div>
          </MobileCollapsibleSection>
          {/* 2. Chart Visualization */}
          <MobileCollapsibleSection
            title="Chart Visualization"
            isExpanded={mobileExpandedSections.chart}
            onToggle={() => toggleMobileSection("chart")}
          >
            <div className="ios-section-content">
              {/* Control buttons */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                {renderControls()}

                {/* Add fullscreen button in controls */}
                <button
                  onClick={() => setShowChartFullscreen(true)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    border: 'none',
                    cursor: 'pointer',
                    backgroundColor: '#B8941C',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    WebkitTapHighlightColor: 'transparent',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                  </svg>
                  Fullscreen
                </button>
              </div>

              {/* Series toggle */}
              {dataKeys.length > 1 &&
                currentChartType !== "pie" &&
                renderMobileSeriesToggle()}

              {/* Chart Visualization */}
              <div className="mt-4 border-t border-gray-200 dark:border-gray-700 pt-4">
                <div
                  ref={chartRef}
                  style={{
                    width: '100%',
                    height: currentChartType === "pie" ? "320px" : "280px",
                    position: 'relative',
                    ...(isIOS() && {
                      transform: 'translateZ(0)',
                      WebkitTransform: 'translateZ(0)',
                      zIndex: 1,
                    })
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    {renderChartContent()}
                  </ResponsiveContainer>
                </div>

                {currentChartType !== "pie" &&
                  (processedData?.length || 0) > 3 && (
                    <p className="text-center text-xs text-secondary mt-1 opacity-60">
                      {/* ← scroll to explore → */}
                    </p>
                  )}
              </div>
            </div>
          </MobileCollapsibleSection>
          {showChartFullscreen && createPortal(
            <ChartFullscreen
              isOpen={showChartFullscreen}
              onClose={() => setShowChartFullscreen(false)}
              title="Chart Visualization"
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                {/* Control buttons in fullscreen */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {renderControls()}
                </div>

                {/* Series toggle in fullscreen */}
                {dataKeys.length > 1 && currentChartType !== "pie" && (
                  <div style={{ marginBottom: '8px' }}>
                    {renderMobileSeriesToggle()}
                  </div>
                )}

                {/* Chart in fullscreen - takes remaining space */}
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    {renderChartContent()}
                  </ResponsiveContainer>
                </div>

              </div>
            </ChartFullscreen>,
            document.body
          )}


        </div>
      ) : (
        /* ── DESKTOP layout — exactly as old file ─────────────────── */
        !isPreview ? (
          <>
            {/* Series visibility pills */}
            {viewMode === 'chart' && dataKeys.length > 0 && showStandardControls && (
              <div className="flex flex-row flex-wrap gap-1.5 sm:gap-2 mb-3 sm:mb-4">
                {dataKeys.map((key, i) => {
                  const isHidden = hiddenDataKeys.has(key);
                  const color = currentPalette.colors[i % currentPalette.colors.length];
                  return (
                    <button
                      key={key}
                      onClick={() => toggleDataKey(key)}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold border transition-all ${isHidden ? 'bg-transparent text-secondary border-default opacity-50' : 'text-white border-transparent shadow-sm'}`}
                      style={{ backgroundColor: isHidden ? undefined : color }}
                    >
                      {isHidden ? <EyeOff className="w-3 h-3 shrink-0" /> : <Eye className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{key}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Chart or Table view */}
            {viewMode === 'chart' ? (
              <div className={isFullScreen ? `relative flex-1 w-full ${currentChartType === 'metric_card' ? '' : 'h-125'}` : `relative w-full ${currentChartType === 'metric_card' ? '' : 'h-100'}`}>
                {renderChartContent() as React.ReactElement}
              </div>
            ) : (
              <div className={isFullScreen ? 'flex-1 w-full overflow-hidden' : 'w-full overflow-hidden'}>
                <ChartTable data={{ ...normalizedData, data: tableData }} id={message_id ?? 'default'} isLoading={isLoading} onFetchRows={onFetchRows} bare />
              </div>
            )}
          </>
        ) : (
          <div className={`relative w-full ${currentChartType === 'metric_card' ? '' : 'h-100'}`}>
            {renderChartContent() as React.ReactElement}
          </div>
        )
      )}

      {/* Modals */}
      {shouldSaveDashboard && message_id && (
        <DashSelectionModel isOpen={isSaveDashboardModalOpen} onClose={() => setIsSaveDashboardModalOpen(false)} messageId={message_id} title={chartData?.title || chartTitle || normalizedData.title || 'Chart from analysis'} />
      )}
    </div>
  );

  if (isFullScreen) return createPortal(content, document.body);
  return (
    <>
      {content}
      {mobileTableFullScreen}
    </>
  );
};

export default memo(Chart);