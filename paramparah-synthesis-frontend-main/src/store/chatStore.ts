// src/store/chatStore.ts
import { create } from 'zustand';
import { devtools } from 'zustand/middleware'
import apiClient from '../api/axios';
import {
    sendMessageStream,
    streamChatEvents,
    fetchMessages as fetchMessagesRequest,
    fetchMessageContext as fetchMessageContextRequest,
    getMessageStatus,
    stopMessage,
    type PolledMessage,
} from '../services/chatService';
import { pollMessageUntilSettled, type PollOutcome } from '../services/messagePoller';
import { ANSWER_NOT_FOUND, ChatStreamHttpError, GENERIC_ERROR, NETWORK_ERROR, STOPPED_ERROR, isStoppedByUser, toMessageError } from '../utils/chatErrors';
import type { ConversationInfo, Message, MessageError, SharedConversation, WhyPlanStep, WhyFinding, ChartData, SourceType } from '../types.ts';
import type { ChatSSEEvent } from '../types/sse.ts';
import type { RedirectNavigate } from '../hooks/useNavigationWithRedirect.ts';
import { normalizeMessageContextPayload } from '../utils/messageContext.ts';
import { carryDefaultView, carryView, normalizeResponseFormat } from '../utils/responseFormat.ts';
import { mergeSnapshotPage } from '../utils/snapshot.ts';
import { periodKey, readPeriod } from '../utils/period';
import { editMessagePeriod as editMessagePeriodRequest } from '../services/periodService';
import type { PeriodEditRequest, PeriodEditResult } from '../types/period';
import type { FetchRowsParams } from '../components/charts/chart.types.ts';
import { sortConversations } from '../utils/groupConversations.ts';

// At most one recovery poll runs at a time (after a dropped stream, or for a `generating` row
// found on reload). Module-level rather than store state: it's a handle, not something the UI renders.
let activePollController: AbortController | null = null;

// Ids for messages created locally before the server has assigned one. client_id is the React
// key AND what in-place updates (the stream handlers, the recovery poll) match on, so two of them
// must never collide — a bare Date.now() can repeat within the same millisecond, hence the counter.
let localIdSeq = 0;
const nextLocalId = (prefix: string): string => `${prefix}-${Date.now()}-${++localIdSeq}`;

/**
 * A message with the answer a refresh or a period change just returned in place of its old one. Only the tab the answer
 * opens on is carried over: facts from before must not sit beside fresh rows.
 */
function withFreshChartData(message: Message, fresh: Record<string, unknown>): Message {
    return { ...message, chart_data: carryView(fresh, message.chart_data) as never };
}

// The one answer currently being generated that the user can stop: either a live stream
// (sendMessage) or a recovery poll (trackGeneratingMessage). Whoever owns it registers a `stop`
// that does that case's own cleanup; the Stop button just calls stopGeneration().
interface ActiveGeneration {
    stop: () => Promise<void>;
}
let activeGeneration: ActiveGeneration | null = null;

// Returns true if a poll was actually running, so callers know whether they also need to
// release the input that poll was holding disabled.
const cancelActivePoll = (): boolean => {
    if (!activePollController) return false;
    activePollController.abort();
    activePollController = null;
    // The poll's generation can no longer be stopped from the UI (it was cancelled, e.g. because the
    // user switched conversation) — don't leave a stale handle that could stop the wrong message.
    activeGeneration = null;
    return true;
};

// The user is leaving the conversation that is on screen (new chat / another conversation): let go of
// whatever generation is attached to it. A recovery poll is cancelled; a live stream keeps running in
// the background — the server finishes the answer regardless, and it is waiting in the conversation
// when they come back — but it can no longer be stopped from the UI, and it must not keep the new
// view's input locked. Returns true if there was anything to let go of.
const detachActiveGeneration = (): boolean => {
    const hadPoll = cancelActivePoll();
    const hadStream = activeGeneration !== null;
    activeGeneration = null;
    return hadPoll || hadStream;
};

// Server content for a data answer carries the literal ":::CHART_WIDGET:::" marker, while the
// client-tracked `hasChart`/`chartInsertedAtLength` offset (set if the chart streamed in earlier)
// would point into the old, shorter text. Dropping both sends TypeWriter down its marker-based
// path, which is also what a reload uses.
const USE_MARKER_LAYOUT = { hasChart: undefined, chartInsertedAtLength: undefined };

// Folds a finished server row into the AI message it belongs to, keeping client-only fields.
// The row has the same fields as a message in the conversation's message list, so the result
// renders exactly like the same answer after a reload.
const withCompletedRow = (m: Message, row: PolledMessage): Message => ({
    ...m,
    id: row.id,
    content: row.content,
    chart_data: row.chart_data ?? m.chart_data ?? null,
    response_source: row.response_source ?? m.response_source,
    response_format: row.response_format ?? m.response_format,
    sql_query: row.sql_query ?? m.sql_query,
    why_stage: row.why_stage ?? m.why_stage,
    why_plan: row.why_plan ?? m.why_plan,
    why_findings: row.why_findings ?? m.why_findings,
    why_synthesis: row.why_synthesis ?? m.why_synthesis,
    why_summary_chart: row.why_summary_chart ?? m.why_summary_chart,
    why_summary_sql: row.why_summary_sql ?? m.why_summary_sql,
    why_summary_rows: row.why_summary_rows ?? m.why_summary_rows,
    created_at: row.created_at ?? m.created_at,
    updated_at: row.updated_at,
    status: "complete",
    error: null,
    error_code: null,
    toStream: false,
    streamComplete: true,
    statusText: undefined,
    ...USE_MARKER_LAYOUT,
});

// What a message looks like the moment the user stops it. The text already on screen is kept as-is.
const STOPPED_PATCH: Partial<Message> = {
    status: "failed",
    error: STOPPED_ERROR,
    error_code: STOPPED_ERROR.code,
    toStream: false,
    streamComplete: true,
    statusText: undefined,
};

interface ChatState {
    conversations: ConversationInfo[];
    sharedConversation: SharedConversation | null;
    activeConversationId: string | null;
    messages: Message[];
    isLoading: boolean;
    isInitialConversationFetched: boolean;
    disableInput: boolean;
    generatingChart: boolean;
    sharingConversation: boolean;
    fetchingConversations: boolean;
    fetchingMessages: boolean;
    sharingMessage: boolean;
    fetchingShareMessage: boolean;
    sendingFeedback: boolean;
    sharedMessage: Message | null;
    error: string | null;
    messageLoadingId: string | null;
    // The answer whose table and numbers are being re-run right now (see refreshMessage).
    refreshingId: string | null;
    navigate: RedirectNavigate | null;
    sourceType: SourceType;
    selectedDocumentName: string | null;
    setSourceType: (sourceType: SourceType) => void;
    setSelectedDocumentName: (documentName: string | null) => void;
    init: (navigate: RedirectNavigate) => void; // Add an init function
    // How many conversations the server has for the current search (all of them without one): the list below only
    // holds the pages loaded so far.
    conversationsTotal: number;
    // The title search applied to the list ('' = none). The backend wants at least two characters.
    conversationSearch: string;
    // `replace` swaps the list for the page fetched (a new search) instead of adding the page to it.
    fetchConversations: (skip?: number, limit?: number, replace?: boolean) => Promise<number>;
    searchConversations: (query: string) => Promise<void>;
    pinConversation: (id: string, pinned: boolean) => Promise<void>;
    fetchMessages: (conversationId: string) => Promise<void>;
    fetchingMessageContextIds: string[];
    fetchMessageContext: (messageId: string) => Promise<void>;
    sendMessage: (message: string) => Promise<void>;
    // Re-sends the question of a failed turn as a brand-new turn.
    retryMessage: (failedClientId: string) => Promise<void>;
    // Stops the answer currently being generated (live stream or recovery poll). No-op when idle.
    stopGeneration: () => Promise<void>;
    // Folds the server's reply to POST /stop back into the message (it may have finished first).
    reconcileStoppedMessage: (clientId: string, row: PolledMessage) => void;
    trackGeneratingMessage: (clientId: string, messageId: string) => Promise<PollOutcome['kind']>;
    setActiveConversationId: (id: string | null) => void;
    deleteConversation: (id: string) => Promise<void>;
    renameConversation: (id: string, newTitle: string) => Promise<void>;
    getChartDataByMessageId: (message_id: string) => ChartData | null;
    shareConversation: (conversationId: string) => Promise<string | null>;
    getSharedConversation: (savedConversationId: string, shareToken: string) => Promise<void>;
    shareMessage: (messageId: string) => Promise<string | null>;
    getSharedMessage: (messageId: string, shareToken: string) => Promise<void>;
    sendFeedback: (messageId: string, feedback: string, rating_message?: string) => Promise<string | null>;
    // The table's page, search, sort and column filters, asked of the backend for the whole result.
    paginateTable(messageId: string, params: FetchRowsParams, append?: boolean): Promise<void>;
    // Re-runs an answer's query and stores the fresh table and numbers on it (no LLM call). Resolves false on failure.
    refreshMessage: (messageId: string) => Promise<boolean>;
    // Changes the period an answer is for (no LLM call; the query runs first and nothing changes if it fails).
    editMessagePeriod: (messageId: string, request: PeriodEditRequest) => Promise<PeriodEditResult>;
    addMessage: (msg: Message) => void;
    clearChatStore: () => void;
}

export const useChatStore = create<ChatState>()(
    devtools(
        (set, get) => ({
            conversations: [],
            sharedConversation: null,
            activeConversationId: null,
            messages: [],
            isLoading: false,
            disableInput: false,
            generatingChart: false,
            sharingConversation: false,
            fetchingConversations: false,
            fetchingMessages: false,
            sharingMessage: false,
            fetchingShareMessage: false,
            sendingFeedback: false,
            sharedMessage: null,
            error: null,
            messageLoadingId: null,
            refreshingId: null,
            conversationsTotal: 0,
            conversationSearch: '',
            navigate: null,
            isInitialConversationFetched: false,
            sourceType: 'auto',
            selectedDocumentName: null,
            fetchingMessageContextIds: [],

            setSourceType: (sourceType) => {
                // document_name only applies to 'unstructured'/'auto' retrieval — clear it
                // when switching to 'structured' so a stale doc scope doesn't silently linger.
                set(
                    { sourceType, selectedDocumentName: sourceType === 'structured' ? null : get().selectedDocumentName },
                    false,
                    "setSourceType"
                );
            },

            setSelectedDocumentName: (documentName) => {
                set({ selectedDocumentName: documentName }, false, "setSelectedDocumentName");
            },

            init: (navigate) => {
                set({ navigate }, false, "init");
            },

            fetchConversations: async (skip = 0, limit = 100, replace = false) => {
                const search = get().conversationSearch;
                try {
                    set({ fetchingConversations: true }, false, "fetchConversations/start");
                    const response = await apiClient.get("/conversations", {
                        params: { skip, limit, ...(search ? { search } : {}) }
                    });
                    // The search changed while this page was in flight: it belongs to a list that is gone.
                    if (get().conversationSearch !== search) return get().conversationsTotal;
                    // De-dupe by id, with the server's copy winning over the local one: a
                    // refetch has to be able to refresh a title/updated_at (a new conversation
                    // is listed as "New Conversation" until the backend saves its real title).
                    const mergedById = new Map<string, ConversationInfo>();
                    if (!replace) get().conversations.forEach((c) => mergedById.set(c.id, c));
                    (response.data.conversations as ConversationInfo[]).forEach((c) => mergedById.set(c.id, c));
                    // Pinned first, then the most recently active (the order the backend lists them in).
                    const uniqueConversations = sortConversations(Array.from(mergedById.values()));
                    const total = response.data?.total_count ?? uniqueConversations.length;
                    set({ conversations: uniqueConversations, conversationsTotal: total }, false, "fetchConversations/success");

                    return total || uniqueConversations.length;

                } catch (error) {
                    console.error("Failed to fetch conversations:", error);
                } finally {
                    set({ fetchingConversations: false, isInitialConversationFetched: true }, false, "fetchConversations/stop");
                }
            },

            searchConversations: async (query: string) => {
                const trimmed = query.trim();
                // One character is not searched for (the backend needs two): the list stays whole.
                const search = trimmed.length >= 2 ? trimmed : '';
                if (get().conversationSearch === search) return;
                set({ conversationSearch: search }, false, "searchConversations");
                await get().fetchConversations(0, 20, true);
            },

            pinConversation: async (id: string, pinned: boolean) => {
                const before = get().conversations.find((c) => c.id === id);
                if (!before) return;
                const setPinned = (pinned_at: string | null) =>
                    set(
                        (state) => ({
                            conversations: sortConversations(state.conversations.map((c) => (c.id === id ? { ...c, pinned_at } : c))),
                        }),
                        false,
                        "pinConversation"
                    );
                setPinned(pinned ? new Date().toISOString() : null);
                try {
                    const response = await apiClient.put(`/conversations/${id}/pin`, { pinned });
                    setPinned(response.data?.pinned_at ?? null);
                } catch (error) {
                    console.error("Failed to pin conversation:", error);
                    setPinned(before.pinned_at ?? null);
                    throw error;
                }
            },

            fetchMessages: async (conversationId) => {
                set({ messages: [], fetchingMessages: true }, false, "fetchMessages/start");
                try {
                    const { messages: fetched } = await fetchMessagesRequest(conversationId);

                    // The user may have switched conversation while this was in flight. Drop the
                    // stale response — and clear the loading flag only if no other fetch now owns it.
                    if (get().activeConversationId !== conversationId) {
                        if (get().activeConversationId === null) {
                            set({ fetchingMessages: false }, false, "fetchMessages/stale");
                        }
                        return;
                    }

                    // Rows with status 'generating' (an answer still being written on the server, seen
                    // after a reload mid-answer) are rendered as in-progress and polled until they settle.
                    // client_id is the React key AND what in-place updates (the recovery poll) match on,
                    // so it must be unique per message. The backend doesn't send one, so fall back to the
                    // always-unique server id.
                    const seenClientIds = new Set<string>();
                    const messages: Message[] = fetched.map((raw, index) => {
                        let clientId = raw.client_id || raw.id;
                        if (!clientId || seenClientIds.has(clientId)) clientId = `${raw.id ?? 'message'}-${index}`;
                        seenClientIds.add(clientId);
                        const m = clientId === raw.client_id ? raw : { ...raw, client_id: clientId };
                        return m.role === 'ai' && m.status === 'generating'
                            ? { ...m, toStream: true, streamComplete: false, statusText: m.statusText ?? 'Generating your answer…' }
                            : m;
                    });
                    const generating = [...messages].reverse().find((m) => m.role === 'ai' && m.status === 'generating');

                    set(
                        { messages, isLoading: false, disableInput: !!generating, fetchingMessages: false },
                        false,
                        "fetchMessages/success"
                    );

                    if (generating) {
                        void get().trackGeneratingMessage(generating.client_id, generating.id);
                    }
                } catch (error) {
                    console.error("Failed to fetch messages:", error);
                    set({ fetchingMessages: false }, false, "fetchMessages/error");
                }
            },

            fetchMessageContext: async (messageId) => {
                if (get().fetchingMessageContextIds.includes(messageId)) return;
                const existing = get().messages.find((m) => m.id === messageId);
                if (existing?.context) return; // already fetched/cached

                set(
                    (state) => ({ fetchingMessageContextIds: [...state.fetchingMessageContextIds, messageId] }),
                    false,
                    "fetchMessageContext/start"
                );
                try {
                    const result = await fetchMessageContextRequest(messageId);
                    const normalized = result.context ? normalizeMessageContextPayload(result.context).context : null;
                    set(
                        (state) => ({
                            messages: state.messages.map((m) =>
                                m.id === messageId
                                    ? {
                                        ...m,
                                        context: normalized,
                                        sql_query: result.sql_query,
                                        response_source: result.response_source,
                                    }
                                    : m
                            ),
                        }),
                        false,
                        "fetchMessageContext/success"
                    );
                } catch (error) {
                    console.error("Failed to fetch message context:", error);
                } finally {
                    set(
                        (state) => ({ fetchingMessageContextIds: state.fetchingMessageContextIds.filter((id) => id !== messageId) }),
                        false,
                        "fetchMessageContext/finish"
                    );
                }
            },


            sendMessage: async (question: string) => {
                set({ isLoading: true, disableInput: true }, false, "sendMessage/start");
                // A new question supersedes any in-flight recovery poll.
                cancelActivePoll();

                const conversationId = get().activeConversationId;
                const { sourceType, selectedDocumentName } = get();
                const tempAiMessageId = nextLocalId('ai-streaming');

                const clean_question = question.replace(/\[\[(.*?)\|.*?\]\]/g, '$1');
                const userMessageId = nextLocalId('user');
                const userMessage: Message = {
                    id: userMessageId,
                    client_id: userMessageId,
                    role: "human",
                    content: clean_question,
                };

                set(
                    (state) => ({ messages: [...state.messages, userMessage] }),
                    false,
                    "sendMessage/addUserMessage"
                );

                // Delta tokens can arrive many-per-frame for long answers. Committing a full
                // `set()` (→ full re-render + full markdown re-parse) on every single token
                // was the main source of streaming lag. Instead, accumulate locally and flush
                // to the store at most once per animation frame. `accumulatedContent` is the
                // always-up-to-date source of truth — handlers that need the current content
                // length (e.g. chart_data's insertion offset) read from it directly, never
                // from store state, since a flush may not have committed yet.
                //
                // Everything the failure/recovery paths need is declared out here, above the
                // `try`, so `catch` can still see the partial text and the server ids.
                let accumulatedContent = "";
                let flushHandle: number | null = null;
                let serverMessageId: string | null = null;
                let serverConversationId: string | null = null;
                let hasPlaceholder = false;
                let sawEnd = false;
                let streamFailed = false;
                // True when a recovery poll was cancelled (user switched conversation) — in that
                // case we must not navigate them back to this conversation afterwards.
                let abandoned = false;
                // Stop button: `stopRequested` flips the UI to "stopped" at once; the actual abort +
                // POST /stop (`dispatchStop`) needs the message id, so it waits for the response
                // headers / `meta` if the user was quicker than they arrived.
                const streamController = new AbortController();
                let stopRequested = false;
                let stopDispatched = false;
                let responseReceived = false;
                // The user left this conversation while the answer was still streaming (opened a new
                // chat, or another conversation). `setActiveConversationId` wipes `messages`, so our own
                // question disappearing from the store is how we know. The server keeps generating
                // regardless, and the finished answer is waiting in the conversation — but from here on
                // this stream must be silent: no navigation (it used to drag the user back at the end,
                // onto a conversation whose messages were never loaded), no placeholder, and no writes
                // into whatever is on screen now. Sticky: coming back loads the server's copy instead.
                let detached = false;
                const checkDetached = (): boolean => {
                    if (!detached && !get().messages.some((m) => m.client_id === userMessageId)) detached = true;
                    return detached;
                };

                // Handlers match the AI message by client_id, never id: the real id arrives early
                // (response headers / `meta`) and replaces the temp one, but client_id — also the
                // React key — stays stable for the message's whole life.
                const updateAiMessage = (patch: Partial<Message>, actionName: string) =>
                    set(
                        (state) => ({
                            messages: state.messages.map((m) =>
                                m.client_id === tempAiMessageId ? { ...m, ...patch } : m
                            ),
                        }),
                        false,
                        actionName
                    );

                const cancelFlush = () => {
                    if (flushHandle != null) {
                        cancelAnimationFrame(flushHandle);
                        flushHandle = null;
                    }
                };

                const flushContent = () => {
                    flushHandle = null;
                    updateAiMessage({ content: accumulatedContent }, "sendMessage/updateAiMessage");
                };

                const scheduleFlush = () => {
                    if (flushHandle != null) return;
                    flushHandle = requestAnimationFrame(flushContent);
                };

                // The placeholder is created on the first event that isn't `meta` (and on demand
                // when a failure/recovery needs somewhere to render), so the "Sending…" loader
                // keeps showing until the backend actually reports progress.
                const ensurePlaceholder = () => {
                    if (hasPlaceholder || checkDetached()) return;
                    hasPlaceholder = true;
                    set({ isLoading: false }, false, "sendMessage/firstChunk");
                    const aiMessagePlaceholder: Message = {
                        id: serverMessageId ?? tempAiMessageId,
                        client_id: tempAiMessageId,
                        role: "ai",
                        content: "",
                        chart_data: null,
                        status: "generating",
                        isNewMessage: true,
                        toStream: true,
                        streamComplete: false,
                    };
                    set(
                        (state) => ({ messages: [...state.messages, aiMessagePlaceholder] }),
                        false,
                        "sendMessage/addAiPlaceholder"
                    );
                };

                // Turns the AI message into a failed one, keeping whatever text already streamed.
                // `retryQuestion` keeps the raw (still @mention-tagged) question for Retry, since
                // the human bubble only holds the tag-stripped text.
                const markFailed = (error: MessageError) => {
                    cancelFlush();
                    if (checkDetached()) return;
                    ensurePlaceholder();
                    updateAiMessage(
                        {
                            id: serverMessageId ?? tempAiMessageId,
                            content: accumulatedContent,
                            status: "failed",
                            error,
                            error_code: error.code,
                            retryQuestion: question,
                            toStream: false,
                            streamComplete: true,
                            statusText: undefined,
                        },
                        "sendMessage/markFailed"
                    );
                    set({ generatingChart: false }, false, "sendMessage/resetGeneratingChart");
                };

                // The backend keeps generating after the client disconnects, so a dropped
                // connection is recoverable as long as we know the message id: poll for it.
                // Returns false when there's nothing to poll for (the drop happened before any ids).
                const recoverDroppedAnswer = async (): Promise<boolean> => {
                    if (!serverMessageId) return false;
                    cancelFlush();
                    ensurePlaceholder();
                    updateAiMessage(
                        {
                            id: serverMessageId,
                            content: accumulatedContent,
                            retryQuestion: question,
                            statusText: "Connection lost, recovering your answer…",
                        },
                        "sendMessage/recovering"
                    );
                    const outcome = await get().trackGeneratingMessage(tempAiMessageId, serverMessageId);
                    if (outcome === "aborted") abandoned = true;
                    return true;
                };

                // Detaches this client from the stream and tells the server to stop for real: after a
                // disconnect the backend keeps generating on purpose (that's what lets a dropped
                // connection recover), so closing the fetch alone would not stop the work or the LLM
                // spend. The two calls are independent. Idempotent.
                const dispatchStop = () => {
                    if (stopDispatched) return;
                    stopDispatched = true;
                    streamController.abort();
                    const messageId = serverMessageId;
                    if (!messageId) return;
                    stopMessage(messageId)
                        .then((row) => get().reconcileStoppedMessage(tempAiMessageId, row))
                        .catch((err) => console.error("Failed to stop generation:", err));
                };

                // Moves the app onto the conversation this turn belongs to (a new conversation only
                // gets its id from the server) — called as soon as an id is known, and again at the end
                // as a safety net. Idempotent. Always set the id before navigating, so ChatPage's route
                // effect sees an already-active id and doesn't refetch and wipe the messages.
                const adoptConversation = () => {
                    if (checkDetached()) return;
                    if (serverConversationId && get().activeConversationId !== serverConversationId) {
                        set(
                            { activeConversationId: serverConversationId },
                            false,
                            "sendMessage/updateActiveConversationId"
                        );
                        get().navigate?.(`/chat/${serverConversationId}`);
                    }
                };

                // Used the moment an id first arrives (response headers / `meta`). For a brand-new
                // conversation it also refreshes the sidebar list right away: the backend creates the
                // conversation up front, so it can be listed (as "New Conversation") while the answer
                // is still generating instead of only appearing once the stream ends. The refetch in
                // `finally` then picks up the real title. Only the call that actually switches the
                // active conversation refreshes, so `meta` after the headers doesn't fetch twice.
                const adoptConversationEarly = () => {
                    const isNewConversation =
                        !conversationId && !!serverConversationId && get().activeConversationId !== serverConversationId;
                    adoptConversation();
                    if (isNewConversation) get().fetchConversations();
                };

                const generation: ActiveGeneration = {
                    stop: async () => {
                        if (stopRequested) return;
                        stopRequested = true;
                        cancelFlush();
                        ensurePlaceholder();
                        // Keep exactly the text the user already saw and mark the message stopped.
                        updateAiMessage(
                            {
                                id: serverMessageId ?? tempAiMessageId,
                                content: accumulatedContent,
                                retryQuestion: question,
                                ...STOPPED_PATCH,
                            },
                            "sendMessage/stopped"
                        );
                        // Hand the input back immediately; the stream closure's own cleanup is guarded
                        // below so it can't clobber a generation the user starts next.
                        if (activeGeneration === generation) activeGeneration = null;
                        set({ isLoading: false, disableInput: false, generatingChart: false }, false, "sendMessage/stopReleased");
                        if (responseReceived || serverMessageId) dispatchStop();
                    },
                };
                activeGeneration = generation;

                try {
                    const response = await sendMessageStream({
                        conversationId,
                        question,
                        sourceType,
                        documentName: selectedDocumentName,
                        signal: streamController.signal,
                    });
                    responseReceived = true;

                    // The ids are also in the response headers, which arrive before the first byte
                    // of the body — an earlier source than `meta` if the connection drops right after.
                    serverMessageId = response.headers.get("X-Message-ID");
                    serverConversationId = response.headers.get("X-Conversation-ID");
                    // Stop was pressed while the request was still in flight: now that the id is
                    // known the server can be told (and the stream detached).
                    if (stopRequested) dispatchStop();
                    // Move onto /chat/:id the moment the conversation id is known, so a page refresh
                    // while the answer is still generating lands on a URL that can recover it (a new
                    // conversation would otherwise stay on "/" until the stream ends).
                    adoptConversationEarly();

                    for await (const { event, data } of streamChatEvents(response)) {
                        const evt = { event, data } as ChatSSEEvent;

                        // Left the conversation: keep draining the stream (so the end-of-stream list refresh
                        // below sees the real title) but act on nothing.
                        if (checkDetached()) continue;

                        // After Stop the local state is final: ignore whatever is still in flight, except
                        // `meta`, which may carry the id that the server-side stop is waiting for.
                        if (stopRequested && evt.event !== 'meta') continue;

                        if (evt.event !== 'meta') ensurePlaceholder();

                        switch (evt.event) {
                            case 'meta': {
                                const meta = evt.data.v;
                                serverMessageId = meta.message_id;
                                serverConversationId = meta.conversation_id;
                                adoptConversationEarly();
                                if (stopRequested) {
                                    dispatchStop();
                                    break;
                                }
                                set(
                                    (state) => ({
                                        messages: state.messages.map((m) =>
                                            m.client_id === userMessageId && meta.human_message_id
                                                ? { ...m, id: meta.human_message_id }
                                                : m
                                        ),
                                    }),
                                    false,
                                    "sendMessage/meta"
                                );
                                if (hasPlaceholder) updateAiMessage({ id: meta.message_id }, "sendMessage/meta");
                                break;
                            }
                            case 'error': {
                                const { message_id, conversation_id, ...error } = evt.data.v;
                                serverMessageId = message_id ?? serverMessageId;
                                serverConversationId = conversation_id ?? serverConversationId;
                                streamFailed = true;
                                markFailed(error);
                                break;
                            }
                            case 'delta': {
                                if (evt.data.v) {
                                    accumulatedContent += evt.data.v;
                                    scheduleFlush();
                                }
                                break;
                            }
                            case 'generating_chart': {
                                set({ generatingChart: true }, false, "sendMessage/updateGeneratingChart");
                                break;
                            }
                            case 'generated_chart': {
                                set({ generatingChart: false }, false, "sendMessage/updateGeneratingChartFalse");
                                break;
                            }
                            case 'chart_data': {
                                const chartData = evt.data.v;
                                if (chartData && Object.keys(chartData).length > 0) {
                                    // Flush any buffered delta text immediately so the visible content
                                    // and the chart insertion offset land in the same render — otherwise
                                    // a still-pending rAF flush could reveal text past the chart a beat late.
                                    cancelFlush();
                                    const chartInsertedAtLength = accumulatedContent.length;
                                    set(
                                        (state) => ({
                                            generatingChart: false,
                                            messages: state.messages.map((m) =>
                                                m.client_id === tempAiMessageId
                                                    ? {
                                                        ...m,
                                                        content: accumulatedContent,
                                                        chart_data: chartData as any,
                                                        hasChart: true,
                                                        chartInsertedAtLength,
                                                    }
                                                    : m
                                            ),
                                        }),
                                        false,
                                        "sendMessage/updateChartData"
                                    );
                                }
                                break;
                            }
                            case 'chart_widget_marker': {
                                // Placement comes from chartInsertedAtLength; the marker only anchors the saved text.
                                break;
                            }
                            case 'response_source': {
                                updateAiMessage({ response_source: evt.data.v }, "sendMessage/updateResponseSource");
                                break;
                            }
                            case 'response_format': {
                                // Only the name is kept. The tab to open on comes from chart_data.default_view
                                // (persisted, so it also covers reload and shared views).
                                updateAiMessage(
                                    { response_format: normalizeResponseFormat(evt.data.v?.format) },
                                    "sendMessage/updateResponseFormat"
                                );
                                break;
                            }
                            case 'citations': {
                                updateAiMessage({ citations: evt.data.v }, "sendMessage/updateCitations");
                                break;
                            }
                            case 'conversation_id': {
                                serverConversationId = evt.data.v;
                                adoptConversation();
                                break;
                            }
                            case 'citation_context': {
                                updateAiMessage({ citation_context: evt.data.v }, "sendMessage/updateCitationContext");
                                break;
                            }
                            case 'web_content': {
                                if (Array.isArray(evt.data.v) && evt.data.v.length > 0) {
                                    const webContent = evt.data.v;
                                    set(
                                        (state) => ({
                                            messages: state.messages.map((m) =>
                                                m.client_id === tempAiMessageId
                                                    ? {
                                                        ...m,
                                                        chart_data: m.chart_data
                                                            ? { ...m.chart_data, web_content: webContent }
                                                            : ({ web_content: webContent } as any),
                                                    }
                                                    : m
                                            ),
                                        }),
                                        false,
                                        "sendMessage/webContent"
                                    );
                                }
                                break;
                            }
                            case 'status':
                            case 'why_status': {
                                if (evt.data.v) {
                                    updateAiMessage({ statusText: evt.data.v }, "sendMessage/updateStatusText");
                                }
                                break;
                            }
                            case 'why_plan_ready': {
                                const steps: WhyPlanStep[] = (evt.data.steps || []).map((s) => ({
                                    ...s,
                                    status: 'pending' as const,
                                }));
                                updateAiMessage({ why_plan: steps }, "sendMessage/whyPlanReady");
                                break;
                            }
                            case 'why_options': {
                                updateAiMessage(
                                    { why_plan: [evt.data], why_stage: 'reframe_pending' },
                                    "sendMessage/whyOptions"
                                );
                                break;
                            }
                            case 'why_step_done': {
                                const finding = evt.data;
                                set(
                                    (state) => ({
                                        messages: state.messages.map((m) => {
                                            if (m.client_id !== tempAiMessageId) return m;
                                            const updatedPlan = (m.why_plan || []).map((step) =>
                                                step.id === finding.id
                                                    ? { ...step, status: finding.status }
                                                    : step
                                            );
                                            const existingFindings = m.why_findings || [];
                                            const alreadyExists = existingFindings.some(f => f.id === finding.id);
                                            const updatedFindings: WhyFinding[] = alreadyExists
                                                ? existingFindings.map(f => f.id === finding.id ? finding : f)
                                                : [...existingFindings, finding];
                                            return { ...m, why_plan: updatedPlan, why_findings: updatedFindings };
                                        }),
                                    }),
                                    false,
                                    "sendMessage/whyStepDone"
                                );
                                break;
                            }
                            case 'why_chart': {
                                if (evt.data.chart_data) {
                                    updateAiMessage({ why_summary_chart: evt.data.chart_data }, "sendMessage/whyChart");
                                }
                                break;
                            }
                            case 'message_id': {
                                serverMessageId = evt.data.v;
                                break;
                            }
                            case 'end': {
                                // `end` is always the last event, exactly once, success or failure.
                                // Seeing it is what distinguishes "finished" from "connection dropped".
                                sawEnd = true;
                                break;
                            }
                            default: {
                                // Covers any future backend event not yet in ChatSSEEvent —
                                // visible in dev tools instead of silently dropped.
                                console.debug('Unhandled chat SSE event:', event, data);
                            }
                        }
                    }

                    cancelFlush();

                    if (checkDetached()) {
                        // The user left; nothing on screen belongs to this stream any more.
                    } else if (stopRequested) {
                        // The user stopped it: already rendered as stopped, nothing to finalize or recover.
                    } else if (streamFailed) {
                        // Already rendered as a failed message by the `error` case — don't
                        // overwrite it with a "complete" finalize.
                    } else if (sawEnd) {
                        // Include `content` explicitly (rather than relying on the last rAF flush
                        // having landed) so the final text is always exactly complete.
                        updateAiMessage(
                            {
                                content: accumulatedContent,
                                toStream: false,
                                id: serverMessageId ?? tempAiMessageId,
                                streamComplete: true,
                                status: "complete",
                            },
                            "sendMessage/finalizeStreaming"
                        );
                    } else if (!(await recoverDroppedAnswer())) {
                        // The stream closed without `end` or `error` — a truncated answer, not a
                        // finished one — and we have no id to poll for.
                        markFailed(NETWORK_ERROR);
                    }

                } catch (error) {
                    cancelFlush();

                    // After Stop the abort itself surfaces here as an AbortError — expected, and the
                    // message is already shown as stopped. Don't recover it or replace it with an error.
                    if (stopRequested || checkDetached()) {
                        // nothing to do
                    } else if (!streamFailed) {
                        console.error("Failed to send message:", error);
                        // An `error` event already rendered the failure; a throw after it (e.g. the
                        // socket dying before `end`) must not replace it with a generic one.
                        // HTTP errors are rejections from *before* the stream opened — nothing was
                        // accepted server-side, so there's nothing to recover.
                        const rejectedBeforeStream = error instanceof ChatStreamHttpError;
                        if (rejectedBeforeStream || !(await recoverDroppedAnswer())) {
                            markFailed(toMessageError(error));
                        }
                    }
                } finally {
                    if (activeGeneration === generation) activeGeneration = null;
                    // If another generation is active now (the user stopped this one and asked again), or
                    // the user has moved on to another view, the input/loading flags are no longer ours.
                    if (!checkDetached() && activeGeneration === null) {
                        set({ isLoading: false, disableInput: false, generatingChart: false }, false, "sendMessage/finished");
                    }
                    if (!abandoned) adoptConversation();
                    if (!conversationId) {
                        get().fetchConversations();
                    }
                }
            },

            // Polls the recovery endpoint for a message whose generation is still running (or
            // finished while the client was away) and folds the result back into the message list.
            // Used both after a dropped stream and when a reloaded conversation contains a
            // `generating` row. Input stays disabled for the duration.
            trackGeneratingMessage: async (clientId: string, messageId: string) => {
                cancelActivePoll();
                const controller = new AbortController();
                activePollController = controller;
                set({ disableInput: true }, false, "trackGeneratingMessage/start");

                let stopped = false;
                const generation: ActiveGeneration = {
                    stop: async () => {
                        if (stopped) return;
                        stopped = true;
                        controller.abort(); // stop polling; the poll resolves as "aborted" and does nothing more
                        if (activePollController === controller) activePollController = null;
                        if (activeGeneration === generation) activeGeneration = null;
                        // Keep the text shown right now and mark the message stopped.
                        set(
                            (state) => ({
                                messages: state.messages.map((m) =>
                                    m.role === 'ai' && m.client_id === clientId ? { ...m, ...STOPPED_PATCH } : m
                                ),
                                generatingChart: false,
                                isLoading: false,
                                disableInput: false,
                            }),
                            false,
                            "trackGeneratingMessage/stopped"
                        );
                        try {
                            const row = await stopMessage(messageId);
                            get().reconcileStoppedMessage(clientId, row);
                        } catch (err) {
                            console.error("Failed to stop generation:", err);
                        }
                    },
                };
                activeGeneration = generation;

                const updateMessage = (patch: Partial<Message>, actionName: string) =>
                    set(
                        (state) => ({
                            messages: state.messages.map((m) =>
                                m.role === 'ai' && m.client_id === clientId ? { ...m, ...patch } : m
                            ),
                        }),
                        false,
                        actionName
                    );

                const outcome = await pollMessageUntilSettled(messageId, {
                    fetchOnce: getMessageStatus,
                    signal: controller.signal,
                    onProgress: (row) =>
                        updateMessage(
                            { content: row.content, status: "generating", ...USE_MARKER_LAYOUT },
                            "trackGeneratingMessage/progress"
                        ),
                });

                // Whoever cancelled the poll (conversation switch, new question, Stop) owns disableInput.
                if (outcome.kind === "aborted") return outcome.kind;
                if (activePollController === controller) activePollController = null;
                if (activeGeneration === generation) activeGeneration = null;

                switch (outcome.kind) {
                    case "complete": {
                        const row = outcome.message;
                        set(
                            (state) => ({
                                messages: state.messages.map((m) =>
                                    m.role !== 'ai' || m.client_id !== clientId ? m : withCompletedRow(m, row)
                                ),
                            }),
                            false,
                            "trackGeneratingMessage/complete"
                        );
                        break;
                    }
                    case "failed": {
                        const row = outcome.message;
                        const error: MessageError = row.error ?? {
                            ...GENERIC_ERROR,
                            code: row.error_code ?? GENERIC_ERROR.code,
                        };
                        updateMessage(
                            {
                                id: row.id,
                                content: row.content,
                                status: "failed",
                                error,
                                error_code: row.error_code ?? error.code,
                                updated_at: row.updated_at,
                                toStream: false,
                                streamComplete: true,
                                statusText: undefined,
                                ...USE_MARKER_LAYOUT,
                            },
                            "trackGeneratingMessage/failed"
                        );
                        set({ generatingChart: false }, false, "trackGeneratingMessage/resetGeneratingChart");
                        break;
                    }
                    case "not_found": {
                        updateMessage(
                            {
                                status: "failed",
                                error: ANSWER_NOT_FOUND,
                                error_code: ANSWER_NOT_FOUND.code,
                                toStream: false,
                                streamComplete: true,
                                statusText: undefined,
                            },
                            "trackGeneratingMessage/notFound"
                        );
                        break;
                    }
                    case "timeout": {
                        // Still generating server-side as far as we know — stop polling (and free the
                        // input) but leave the row as-is; a reload picks the answer up from the server.
                        updateMessage(
                            {
                                status: "generating",
                                statusText: "This is taking longer than usual. Reload in a moment to see the answer.",
                            },
                            "trackGeneratingMessage/timeout"
                        );
                        break;
                    }
                }

                set({ disableInput: false }, false, "trackGeneratingMessage/finished");
                return outcome.kind;
            },

            // The Stop button. Whichever generation is active (a live stream, or a recovery poll after a
            // reload/drop) does its own cleanup; see ActiveGeneration. No-op when nothing is generating.
            stopGeneration: async () => {
                await activeGeneration?.stop();
            },

            // The server's answer to POST /stop. It is normally just the stopped message (we already show
            // the text the user saw — the server only has what it had flushed, up to ~1s behind), but
            // the stop can lose the race:
            //  - the answer had already finished  -> show the complete answer instead of "stopped";
            //  - the answer had already failed    -> show its real error, not "stopped".
            reconcileStoppedMessage: (clientId: string, row: PolledMessage) => {
                const update = (fn: (m: Message) => Message, actionName: string) =>
                    set(
                        (state) => ({
                            messages: state.messages.map((m) =>
                                m.role === 'ai' && m.client_id === clientId ? fn(m) : m
                            ),
                        }),
                        false,
                        actionName
                    );

                if (row.status === 'complete') {
                    update((m) => withCompletedRow(m, row), "reconcileStoppedMessage/complete");
                } else if (row.status === 'failed' && row.error && !isStoppedByUser(row.error)) {
                    update(
                        (m) => ({
                            ...m,
                            id: row.id,
                            status: "failed",
                            error: row.error,
                            error_code: row.error_code ?? row.error?.code,
                            updated_at: row.updated_at,
                        }),
                        "reconcileStoppedMessage/failed"
                    );
                } else {
                    update((m) => ({ ...m, id: row.id, updated_at: row.updated_at }), "reconcileStoppedMessage/stopped");
                }
            },

            // Re-sends the question of a failed turn as a brand-new turn. The failed turn
            // itself disappears via getVisibleMessages once the new question is appended.
            retryMessage: async (failedClientId: string) => {
                if (get().disableInput) return;
                const { messages } = get();
                const index = messages.findIndex((m) => m.client_id === failedClientId);
                if (index === -1) return;

                const failed = messages[index];
                const precedingHuman = index > 0 && messages[index - 1].role === "human" ? messages[index - 1] : null;
                const question = failed.retryQuestion ?? precedingHuman?.content;
                if (!question) return;

                await get().sendMessage(question);
            },

            paginateTable: async (messageId: string, params: FetchRowsParams, append: boolean = false) => {
                // Loading state only for the "replace" case (paging, search, sort, filter): appending
                // rows must not blank the table behind an overlay.
                if (!append) set({ messageLoadingId: messageId, error: null });
                // The dates this page was asked for; if the answer moved to other dates meanwhile (a period change, a
                // refresh), the page belongs to the old ones and must not land beside the new numbers.
                const periodAsked = periodKey(readPeriod(get().messages.find((m) => m.id === messageId)?.chart_data));

                try {
                    const { page = 1, limit = 50, search, sortBy, sortDir, columnFilters } = params;
                    const queryParams: Record<string, string | number> = { page, limit };
                    if (search) queryParams.search = search;
                    if (sortBy) queryParams.sort_by = sortBy;
                    if (sortDir) queryParams.sort_dir = sortDir;
                    if (columnFilters && Object.keys(columnFilters).length > 0) {
                        queryParams.column_filters = JSON.stringify(columnFilters);
                    }

                    const response = await apiClient.get(`/chat/paginate/${messageId}`, {
                        params: queryParams
                    });

                    const chartData = response.data;
                    if (!chartData) {
                        set({
                            messageLoadingId: null,
                        });
                        return;
                    }

                    if (periodKey(readPeriod(get().messages.find((m) => m.id === messageId)?.chart_data)) !== periodAsked) {
                        set({ messageLoadingId: null });
                        return;
                    }

                    // loop through all messages and update the chart data for messageId
                    const updatedMessages = get().messages.map((message) => {
                        if (message.id !== messageId) return message;
                        // A version 2 answer: the page goes into its snapshot, the facts stay.
                        const snapshot = mergeSnapshotPage(message.chart_data, chartData, append);
                        if (snapshot !== undefined) return { ...message, chart_data: snapshot as never };
                        // The response replaces chart_data wholesale, so carry over what the backend attached to
                        // the original (the tab to open on, a refresh stamp) if the page does not repeat it.
                        const next = carryDefaultView(chartData, message.chart_data);
                        if (!append) return { ...message, chart_data: next };
                        const existing = message.chart_data as { table_data?: unknown[] } | null | undefined;
                        return {
                            ...message,
                            chart_data: { ...next, table_data: [...(existing?.table_data ?? []), ...(chartData?.table_data ?? [])] },
                        };
                    });

                    set({
                        messages: updatedMessages,
                        messageLoadingId: null
                    })


                } catch (err: any) {
                    console.error("Fetch chart details error:", err);
                    set({
                        messageLoadingId: null,
                        error: err.response?.data?.message || "Failed to load chart details."
                    });
                }
            },
            refreshMessage: async (messageId: string) => {
                if (get().refreshingId) return false;
                set({ refreshingId: messageId, error: null }, false, "refreshMessage/start");
                try {
                    const response = await apiClient.post(`/chat/${messageId}/refresh`);
                    const fresh = response.data?.chart_data;
                    if (!fresh || typeof fresh !== 'object') {
                        set({ refreshingId: null }, false, "refreshMessage/empty");
                        return false;
                    }
                    set({
                        messages: get().messages.map((message) => (message.id === messageId ? withFreshChartData(message, fresh) : message)),
                        refreshingId: null,
                    }, false, "refreshMessage/success");
                    return true;
                } catch (err) {
                    console.error("Refresh answer error:", err);
                    set({ refreshingId: null }, false, "refreshMessage/error");
                    return false;
                }
            },
            editMessagePeriod: async (messageId: string, request: PeriodEditRequest) => {
                // Refreshing and changing the period both replace the same answer: one at a time.
                if (get().refreshingId) return { ok: false, error: 'Another answer is being updated. Try again in a moment.' };
                set({ refreshingId: messageId, error: null }, false, "editMessagePeriod/start");
                try {
                    const result = await editMessagePeriodRequest(messageId, request);
                    const fresh = result.chart_data;
                    if (!fresh || typeof fresh !== 'object') {
                        set({ refreshingId: null }, false, "editMessagePeriod/empty");
                        return { ok: false, error: "The server sent no answer for that period. Please try again." };
                    }
                    set({
                        messages: get().messages.map((message) => (message.id === messageId ? withFreshChartData(message, fresh) : message)),
                        refreshingId: null,
                    }, false, "editMessagePeriod/success");
                    return { ok: true };
                } catch (err) {
                    set({ refreshingId: null }, false, "editMessagePeriod/error");
                    return { ok: false, error: err instanceof Error && err.message ? err.message : "Couldn't change the period. Please try again." };
                }
            },
                addMessage: (msg: Message) => {
                set(
                    (state) => ({ messages: [...state.messages, msg] }),
                    false,
                    "addMessage/websocket"
                );
            },

            setActiveConversationId: (id: string | null) => {
                // Only detach when the conversation genuinely changes: ChatPage's route effect
                // re-calls this with the already-active id (e.g. right after a new conversation is
                // adopted), and that must not kill a poll that belongs to the conversation on screen.
                if (!id) {
                    if (detachActiveGeneration()) set({ isLoading: false, disableInput: false, generatingChart: false }, false, "setActiveConversationId/detach");
                    set(
                        { activeConversationId: null, messages: [] },
                        false,
                        "setActiveConversationId/reset"
                    );
                    return;
                }

                if (get().activeConversationId !== id) {
                    if (detachActiveGeneration()) set({ isLoading: false, disableInput: false, generatingChart: false }, false, "setActiveConversationId/detach");
                    set(
                        { activeConversationId: id, messages: [], isLoading: true },
                        false,
                        "setActiveConversationId/set"
                    );
                    get().fetchMessages(id);
                }
            },

            deleteConversation: async (id: string) => {
                try {
                    await apiClient.delete(`/conversations/${id}`);
                    set(
                        (state) => ({
                            conversations: state.conversations.filter((c) => c.id !== id),
                            conversationsTotal: Math.max(0, state.conversationsTotal - 1),
                            messages:
                                state.activeConversationId === id ? [] : state.messages,
                        }),
                        false,
                        "deleteConversation/success"
                    );
                } catch (error) {
                    console.error("Failed to delete conversation:", error);
                    throw error;
                }
            },

            renameConversation: async (id: string, newTitle: string) => {
                try {
                    await apiClient.patch(`/conversations/${id}`, { title: newTitle });
                    set(
                        (state) => ({
                            conversations: state.conversations.map((c) =>
                                c.id === id ? { ...c, title: newTitle } : c
                            ),
                        }),
                        false,
                        "renameConversation/success"
                    );
                } catch (error) {
                    console.error("Failed to rename conversation:", error);
                    throw error;
                }
            },

            getChartDataByMessageId: (message_id: string) => {
                const chart = get().messages.find((c) => c.id === message_id);
                return chart?.chart_data ?? null;
            },

            shareConversation: async (conversationId: string) => {
                try {
                    set({ sharingConversation: true });
                    const response = await apiClient.post(`/conversations/${conversationId}/share`);

                    return response.data.share_token
                } catch (error) {
                    console.error("Error sharing conversation:", error);
                    return null;
                } finally {
                    set({ sharingConversation: false });

                }
            },

            getSharedConversation: async (savedConversationId: string, shareToken: string) => {
                try {
                    set({ fetchingConversations: true });
                    const response = await apiClient.get(`/shared-conversation/${savedConversationId}?share_token=${shareToken}`);
                    set({ sharedConversation: response.data });
                } catch (error) {
                    console.error("Error fetching shared conversation:", error);
                    set({ error: "Failed to fetch shared conversation." });
                } finally {
                    set({ fetchingConversations: false });
                }
            },

            shareMessage: async (messageId: string) => {
                try {
                    set({ sharingMessage: true });
                    const response = await apiClient.post(`/conversations/message/${messageId}/share`);

                    return response.data.share_token
                } catch (error) {
                    console.error("Error sharing message:", error);
                    return null;
                } finally {
                    set({ sharingMessage: false });

                }
            },

            getSharedMessage: async (messageId: string, shareToken: string) => {
                try {
                    set({ fetchingMessages: true });
                    const response = await apiClient.get(`/shared-message/${messageId}?share_token=${shareToken}`);
                    set({ sharedMessage: response.data.message });
                } catch (error) {
                    console.error("Error fetching shared message:", error);
                    set({ error: "Failed to fetch shared message." });
                } finally {
                    set({ fetchingMessages: false });
                }
            },

            sendFeedback: async (messageId: string, feedback: string, rating_message: string = "") => {
                try {
                    set({ sendingFeedback: true });
                    await apiClient.post(`/feedback`, { "message_id": messageId, "rating": feedback, "rating_message": rating_message });
                    return "Feedback submitted successfully";
                } catch (error) {
                    console.error("Error sending feedback:", error);
                    return null;
                } finally {
                    set({ sendingFeedback: false });
                }
            },
            clearChatStore: () => {
                cancelActivePoll();
                set({
                    conversations: [],
                    sharedConversation: null,
                    sharedMessage: null,
                    activeConversationId: null,
                    messages: [],
                    isLoading: false,
                    isInitialConversationFetched: false,
                    disableInput: false,
                    generatingChart: false,
                    sharingConversation: false,
                    fetchingConversations: false,
                    fetchingMessages: false,
                    sharingMessage: false,
                    fetchingShareMessage: false,
                    sendingFeedback: false,
                    error: null,
                    sourceType: 'auto',
                    selectedDocumentName: null,
                    fetchingMessageContextIds: [],
                    conversationsTotal: 0,
                    conversationSearch: '',
                }, false, "clearChatStore");
            }
        }),
        {
            name: "ChatStore",
            // The old blocklist entry ('ChatStore/updateDisplayContent') never matched
            // anything — that action never passed a name to set() and is gone now anyway.
            // The actual per-token hot path is the delta handler below; keep DevTools
            // from serializing the whole state tree on every streamed token.
            actionsBlocklist: ['sendMessage/updateAiMessage'],
        }
    )
);