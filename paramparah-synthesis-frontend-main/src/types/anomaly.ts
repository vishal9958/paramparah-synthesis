export interface AnomalyInsight {
    id: string;
    metric_name: string;
    metric_label: string;
    metric_grain: string;
    segment_label: string;
    observed_value: number;
    expected_value: number;
    deviation_abs: number;
    deviation_pct: number;
    direction: string;
    severity: string;
    action: string;
    reason: string;
    llm_recommendation: string;
    detected_at: string;
    extra?: {
        property_name?: string;
        fin_year?: string;
        qtr?: string;
        deviation_lakhs?: number;
    };
}

export interface InsightsResponse {
    relevant: boolean;
    insight_summary: string;
    relevant_anomalies: AnomalyInsight[];
    total_in_session: number;
    after_filter: number;
}

export interface AnomalyData {
    run_id: string;
    total_anomalies: number;
    severity_counts?: { CRITICAL?: number };
    ai_summary: string;
}
