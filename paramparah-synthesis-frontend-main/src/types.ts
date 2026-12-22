// The preferences stored on the account (users.preferences), under the names the backend uses. Every key is
// optional: a missing one means "the default" (see store/preferencesStore.ts).
export interface UserPreferences {
    answer_view?: 'visual' | 'table' | null;
    theme?: 'light' | 'dark' | 'system' | null;
    number_format?: 'indian' | 'international' | null;
}

export interface User {
    id: string;
    oid?: string; // Azure AD Object ID
    email: string;
    name?: string;
    role: 'analyst' | 'manager' | 'executive' | 'admin' | 'finance' | 'operations' | 'superadmin';
    preferences?: UserPreferences | null;
    // Signs in with an email and password (so it has one to change); false for a Microsoft account.
    has_password?: boolean;
}

export interface ConversationInfo {
    id: string;
    title: string;
    created_at?: string;
    updated_at?: string;
    // When the user pinned it (null / missing = not pinned); pinned conversations are listed first.
    pinned_at?: string | null;
}

export interface WebContentItem {
    movie_name: string;
    collection_as_of_date: string;
    summary: string;
}

export interface WhyPlanStep {
    id: string;
    status: 'pending' | 'done' | 'failed' | 'no_data';
    rationale: string;
    question?: string;
    table_names?: string[];
    follow_up_question?: string[];
    follow_up_options?: string[];
}

export interface WhyFinding {
    id: string;
    status: 'done' | 'failed' | 'no_data';
    rationale: string;
    question?: string;
    insight?: string;
    sql?: string;
    rows?: any[];
    csv?: string;
    error?: string | null;
}

// --- Source type & document picker ---
export type SourceType = 'structured' | 'unstructured' | 'auto';
// 'both' only exists on rows written while the auto endpoint could answer from both
// sources at once (no longer produced); it stays in the type so those old rows still render.
export type ResponseSource = 'db' | 'doc' | 'both' | null;

// The answer shape the backend picked for a data question. The persisted
// `Message.response_format` is just this name (null = older message / non-data answer,
// treated as 'legacy'); the live SSE event carries an object around it.
export type ResponseFormat = 'answer' | 'ranking' | 'trend' | 'comparison' | 'breakdown' | 'listing' | 'legacy';

// Which tab the answer card opens on (`chart_data.default_view`).
export type ResponseView = 'chart' | 'table';

export interface DocumentInfo {
    document_id: string;
    filename: string;
    source_id: string;
    doc_type: string;
    page_count: number;
}

// --- Structured context (matches actual backend semantic-layer response) ---
export interface MatchedTerm {
    term: string;
    formula?: string;
    category?: string;
    synonyms?: string[];
    definition?: string;
}

export interface StructuredContextPayload {
    tables_count?: number;
    matched_terms: MatchedTerm[];
    business_rules: any[];
    // selected_tables/relationships/matched_examples/tribal_knowledge are present on
    // the backend payload but intentionally not surfaced in the sources UI (too
    // detailed/technical for the intended audience) — typed loosely, never rendered.
    selected_tables?: any[];
    relationships?: any[];
    matched_examples?: any[];
    tribal_knowledge?: any[];
    ontology_terms_count?: number;
}

// --- Unstructured context ---
export interface UnstructuredDocumentSummary {
    document_id: string;
    filename: string;
    summary: string;
    topics: string[];
    combined_score: number;
}

export interface UnstructuredChunk {
    citation_id: string; // e.g. "C1"
    filename: string;
    page: number;
    score: number;
    content: string;
}

export interface UnstructuredContextPayload {
    documents: UnstructuredDocumentSummary[];
    chunks: UnstructuredChunk[];
    retrieval_meta?: Record<string, any>;
}

// --- Persisted / streamed context envelope (SSE `context` event payload AND GET /messages `context` field).
// Note: `structured_context`/`unstructured_context` are direct sibling fields (one is
// always null), not a discriminated union under a `semantic_context` wrapper key.
export interface MessageContext {
    question?: string;
    source_used?: 'structured' | 'unstructured';
    workspace_id?: string;
    routing_reasoning?: string;
    routing_confidence?: number;
    structured_context: StructuredContextPayload | null;
    unstructured_context: UnstructuredContextPayload | null;
}

// --- Citations (SSE `citations` event, end-of-stream, unstructured answers only) ---
export interface Citation {
    citation_id: string; // e.g. "C1"
    document_id: string;
    filename: string;
    page: number;
    score: number;
    doc_type: string;
}

// Lifecycle of an AI answer on the backend. A missing status means 'complete' —
// human messages, old messages, shared/feedback-tab messages and freshly streamed
// ones never carry it.
export type MessageStatus = 'generating' | 'complete' | 'failed';

// User-safe failure info. `message` is a fixed string from the backend (or from
// utils/chatErrors for client-side failures) and is shown as-is.
export interface MessageError {
    code: string;
    message: string;
    retryable: boolean;
    partial?: boolean;
}

export interface Message {
    id: string;
    client_id: string;
    role: 'human' | 'ai';
    content: string;
    chart_data?: ChartData | null;
    created_at?: string;
    updated_at?: string;
    status?: MessageStatus;
    error_code?: string | null;
    error?: MessageError | null;
    // Client-only: the raw `[[name|type]]`-tagged question that produced this answer.
    // The human bubble only keeps the tag-stripped text, so Retry resends this instead.
    retryQuestion?: string;
    citation_context?: string;
    toStream?: boolean;
    feedback_status?: 'like' | 'dislike' | null;
    isNewMessage?: boolean;
    streamComplete?: boolean;
    rating_message?: string;
    web_content?: WebContentItem[] | null;
    statusText?: string;
    why_stage?: 'complete' | 'reframe_pending' | null;
    why_plan?: WhyPlanStep[];
    why_findings?: WhyFinding[];
    why_synthesis?: string;
    why_summary_chart?: any;
    why_summary_sql?: string;
    why_summary_rows?: any[];
    response_source?: ResponseSource;
    response_format?: ResponseFormat | null;
    context?: MessageContext | null;
    sql_query?: string | null; // sibling of `context`, not nested inside it — present for structured answers
    citations?: Citation[] | null;
    hasChart?: boolean; // structured replacement for the legacy ":::CHART_WIDGET:::" content marker
    chartInsertedAtLength?: number; // client-tracked offset into `content` where the chart was streamed in, for mid-answer placement
}

export interface SharedConversation {
    id: string;
    title: string;
    messages: Message[];
    created_at: string;
}


export interface SharedMessage {
    id: string;
    role: 'human' | 'ai';
    content: string;
    chart_data?: any;
    response_format?: ResponseFormat | null;
}

export interface SharedConversationData {
    id: string;
    title: string;
    messages: SharedMessage[];
    created_at: string;
}

export interface ChartDataPoint {
    [key: string]: any;
}

export interface HeatmapDataPoint {
    x: string;
    y: string;
    value: number;
}


export interface ChartData {
    id: string;
    title: string;
    chart_data: {
        chart_type: string,
        chart_data: HeatmapDataPoint[] | ChartDataPoint[],
        x_axis_labels?: string[];
        y_axis_labels?: string[];
        web_content?: WebContentItem[] | null;
        aggregation_config?: Record<string, string[]> | null;
    },
    created_at: string
}

export interface ContextOption {
    id: string;
    name: string;
}

// A workspace-configured @mention entity type (e.g. Campaign, Product, Channel) —
// driven entirely by the semantic layer, not a hardcoded set.
export interface SearchableDimension {
    key: string;
    label: string;
}

export interface Metric {
    key: string;
    value: string | number;
    format: 'currency' | 'number' | 'percentage' | 'text';
    trend?: 'up' | 'down' | 'neutral';
    change?: string;
}

export interface FeedbackItem {
    feedback_id: string;
    user_email: string;
    user_name: string;
    submitted_at: string;
    conversation_id: string;
    conversation_title: string;
    conversation_created_at: string;
    user_question: string;
    rating_message?: string;
    ai_response: string;
    ai_sql_query?: string;
    ai_chart_data?: ChartData | null;
}