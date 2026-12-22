import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnomalyData, AnomalyInsight, InsightsResponse } from '../types/anomaly';
import {
    SEMANTIC_LAYER_ANOMALY_WS_URL,
    SEMANTIC_LAYER_BASE_URL,
    WORKSPACE_ID,
} from '../config/api';

export type WsStatus = 'connecting' | 'connected' | 'disconnected';

// Owns the anomaly-detection WebSocket connection (bell notification) and the
// per-message anomaly-insights REST lookup — both unrelated to the core chat/SQL
// feature, extracted out of ChatPage.tsx so the page component only orchestrates chat.
export function useAnomalyWebSocket() {
    const wsRef = useRef<WebSocket | null>(null);
    const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');
    const [unreadCount, setUnreadCount] = useState(0);
    const [anomalyModalData, setAnomalyModalData] = useState<AnomalyData | null>(null);
    const [isAnomalyModalOpen, setIsAnomalyModalOpen] = useState(false);

    const [insightsMap, setInsightsMap] = useState<Map<number, InsightsResponse>>(new Map());
    const [insightsData, setInsightsData] = useState<InsightsResponse | null>(null);
    const [isInsightsModalOpen, setIsInsightsModalOpen] = useState(false);
    const [insightsLoading, setInsightsLoading] = useState(false);
    const [insightsError, setInsightsError] = useState<string | null>(null);
    const [selectedInsight, setSelectedInsight] = useState<AnomalyInsight | null>(null);

    const connectWebSocket = () => {
        if (!SEMANTIC_LAYER_ANOMALY_WS_URL) {
            setWsStatus('disconnected');
            return;
        }
        if (wsRef.current?.readyState === WebSocket.OPEN) return;
        setWsStatus('connecting');
        const ws = new WebSocket(SEMANTIC_LAYER_ANOMALY_WS_URL);
        wsRef.current = ws;

        ws.onopen = () => setWsStatus('connected');

        ws.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type === 'connected') setWsStatus('connected');
                if (data.type === 'pipeline_complete' && data.ai_summary) {
                    setAnomalyModalData({
                        run_id: data.run_id,
                        total_anomalies: data.total_anomalies,
                        severity_counts: data.severity_counts,
                        ai_summary: data.ai_summary,
                    });
                    setUnreadCount((prev) => prev + 1);
                }
            } catch (_) { }
        };

        ws.onclose = () => {
            setWsStatus('disconnected');
            reconnectTimerRef.current = setTimeout(connectWebSocket, 5000);
        };

        ws.onerror = () => ws.close();
    };

    useEffect(() => {
        connectWebSocket();
        return () => {
            if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
            wsRef.current?.close();
        };
    }, []);

    const handleBellClick = useCallback(() => {
        if (!anomalyModalData) return;
        setIsAnomalyModalOpen(true);
        setUnreadCount(0);
    }, [anomalyModalData]);

    const handleCloseAnomalyModal = useCallback(() => setIsAnomalyModalOpen(false), []);

    const fetchInsights = useCallback(async (question: string, messageIndex: number) => {
        setInsightsLoading(true);
        setInsightsError(null);

        try {
            if (!WORKSPACE_ID) {
                throw new Error('VITE_WORKSPACE_ID is not configured.');
            }
            const response = await fetch(
                `${SEMANTIC_LAYER_BASE_URL}/api/workspaces/${WORKSPACE_ID}/anomaly/insights`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ question, limit: 10 }),
                }
            );
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data: InsightsResponse = await response.json();

            if (data.relevant && data.after_filter > 0 && data.relevant_anomalies?.length > 0) {
                setInsightsMap((prev) => {
                    const newMap = new Map(prev);
                    newMap.set(messageIndex, data);
                    return newMap;
                });
            }
        } catch (err: any) {
            console.error('Insights fetch failed:', err);
        } finally {
            setInsightsLoading(false);
        }
    }, []);

    const openInsightsModal = useCallback((messageIndex: number) => {
        const data = insightsMap.get(messageIndex);
        if (data) {
            setInsightsData(data);
            setIsInsightsModalOpen(true);
        }
    }, [insightsMap]);

    const handleCloseInsightsModal = useCallback(() => {
        setIsInsightsModalOpen(false);
        setSelectedInsight(null);
    }, []);

    return {
        wsStatus,
        unreadCount,
        anomalyModalData,
        isAnomalyModalOpen,
        handleBellClick,
        handleCloseAnomalyModal,
        insightsMap,
        insightsData,
        isInsightsModalOpen,
        insightsLoading,
        insightsError,
        selectedInsight,
        setSelectedInsight,
        fetchInsights,
        openInsightsModal,
        handleCloseInsightsModal,
    };
}
