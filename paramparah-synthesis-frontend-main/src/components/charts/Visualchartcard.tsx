import { useEffect, useCallback } from 'react';
import Chart from '../charts/Chart';
import FormatCard from '../chat/answerCard/FormatCard';
import { Loader2, AlertCircle } from 'lucide-react';
import { useVisualChartCache } from '../../store/Visualchartcache';
import { factsOf, resolveStoredAnswer, usesCard } from '../chat/answerCard/answerKind';
import type { FetchRowsParams } from './chart.types';
import type { PeriodEditRequest, PeriodEditResult } from '../../types/period';

interface VisualChartCardProps {

  chartId: string;
  onDeleteRequest?: () => void;
  chartTitle?: string;
  ischat?: boolean
  // Changes the period of the answer; without it the period is shown, not editable.
  onEditPeriod?: (request: PeriodEditRequest) => Promise<PeriodEditResult>;
}

const VisualChartCard = ({ chartId, chartTitle, onDeleteRequest, ischat = false, onEditPeriod }: VisualChartCardProps) => {
  const { cache, loading, errors, fetchChart } = useVisualChartCache();

  const cachedChart = cache[chartId];
  const isLoading = loading[chartId] ?? false;
  const error = errors[chartId];

  // ── Fetch on mount ───────────────────────────────────────────────────────
  useEffect(() => {
    fetchChart(chartId, { page: 1, limit: 50 }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartId]);

  // ── Page / search / sort / filter handler (passed down to Chart or the card → ChartTable) ──
  const handleFetchRows = useCallback(
    (_id: string, params: FetchRowsParams, append: boolean) => {
      fetchChart(chartId, params, append);
    },
    [chartId, fetchChart]
  );

  // ── Error state ──────────────────────────────────────────────────────────
  if (error && !cachedChart) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 p-6 bg-card border border-red-300 rounded-xl min-h-[180px]">
        <AlertCircle className="w-5 h-5 text-red-400" />
        <p className="text-xs text-red-500 text-center">{error}</p>
        <button
          type="button"
          onClick={() => void fetchChart(chartId, { page: 1, limit: 50 }, false)}
          className="cursor-pointer rounded-lg border border-default px-3 py-1.5 text-xs font-medium text-primary hover:bg-hover"
        >
          Try again
        </button>
      </div>
    );
  }

  // ── Loading state ────────────────────────────────────────────────────────
  // Nothing cached and no failure: the first request is on its way (or about to start, in the first render before the
  // effect above runs), so this is a loader, never an "empty" message.
  if (!cachedChart) {
    return (
      <div role="status" className="flex flex-col items-center justify-center gap-2 p-6 bg-card border border-default rounded-xl min-h-[180px]">
        <Loader2 className="w-5 h-5 animate-spin text-cogitx-purple" aria-hidden="true" />
        <p className="text-xs text-secondary">Loading chart…</p>
      </div>
    );
  }

  const { data: chartData } = cachedChart;

  // A visual pinned from a data answer is drawn the way it is in the chat: one card, a Visual | Table toggle (or just
  // the table, when the answer has no visual), and Remove. The backend builds the table and the facts fresh from the
  // stored query. An older pinned chart (no snapshot) is the generic chart below, as before.
  const answer = resolveStoredAnswer(chartData.chart_data);
  if (usesCard(answer)) {
    return (
      <div className="w-full">
        <FormatCard
          facts={factsOf(answer)}
          title={chartTitle ?? chartData.title}
          chartData={chartData.chart_data}
          messageId={chartId}
          isLoading={isLoading}
          onFetchRows={handleFetchRows}
          canAct={false}
          initialView="visual"
          onDeleteRequest={onDeleteRequest}
          onEditPeriod={onEditPeriod}
        />
      </div>
    );
  }

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="w-full">

      <Chart
        chartData={chartData.chart_data}
        chartType={chartData.chart_data.chart_type}
        chartTitle={chartTitle ?? chartData.title}
        shouldSaveChart={false}
        isLoading={isLoading}
        onFetchRows={handleFetchRows}
        isdeleteable={true}
        onDeleteRequest={onDeleteRequest}
        shouldSaveDashboard={false}
        isChat={ischat}
        forceLegacy={true}
      />
    </div>
  );
};

export default VisualChartCard;