// src/store/chatStore.ts
import { create } from 'zustand';
import { devtools } from 'zustand/middleware'
import apiClient from '../api/axios';
import type { ConversationInfo, Message, User, FeedbackItem } from '../types.ts'; // Import FeedbackItem
import type { RedirectNavigate } from '../hooks/useNavigationWithRedirect.ts';

interface ChatLogsState {
    activeLogsTab: 'chat' | 'feedback';

    // Chat Mode Data
    logsConversations: ConversationInfo[];
    activeLogsConversationId: string | null;
    selectedUserId: string | null;

    // [NEW] Feedback Mode Data
    logsFeedbacks: FeedbackItem[];
    activeFeedbackId: string | null;

    // Shared Data (The UI reads from here)
    logsMessages: Message[];

    // Loading States
    isLoading: boolean;
    isInitialLogsConversationFetched: boolean;
    isInitialLogsFeedbackFetched: boolean;
    fetchingUsers: boolean;
    fetchingLogsConversations: boolean;
    fetchingLogsFeedbacks: boolean; // [NEW]
    fetchingLogsMessages: boolean;

    error: string | null;
    users: User[];
    startDate: string;
    endDate: string;

    // Actions
    setStartDate: (date: string) => void;
    setEndDate: (date: string) => void;
    setSelectedUserId: (id: string | null) => void;
    navigate: RedirectNavigate | null;
    init: (navigate: RedirectNavigate) => void;

    fetchUsers: (start_date: string, end_date: string) => Promise<void>;
    setActiveLogsTab: (tab: 'chat' | 'feedback') => void;

    // Chat Mode Actions
    fetchLogsConversations: (skip?: number, limit?: number) => Promise<number>;
    fetchLogsMessages: (conversationId: string) => Promise<void>;
    setActiveLogsConversationId: (id: string | null) => void;

    fetchLogsFeedbacks: () => Promise<number>;
}

export const useChatLogsStore = create<ChatLogsState>()(
    devtools(
        (set, get) => ({
            activeLogsTab: 'chat',

            // Initial Data
            logsConversations: [],
            logsFeedbacks: [], // [NEW]
            logsMessages: [],

            activeLogsConversationId: null,
            activeFeedbackId: null, // [NEW]
            selectedUserId: null,

            isLoading: false,
            disableInput: false,
            navigate: null,
            isInitialLogsConversationFetched: false,
            isInitialLogsFeedbackFetched: false,

            fetchingUsers: false,
            fetchingLogsConversations: false,
            fetchingLogsFeedbacks: false,
            fetchingLogsMessages: false,
            error: null,
            users: [],
            startDate: '',
            endDate: '',

            init: (navigate) => {
                set({ navigate }, false, "init");
            },

            // ... fetchUsers (Keep existing) ...
            fetchUsers: async (start_date: string, end_date: string) => {
                try {
                    set({ fetchingUsers: true }, false, "fetchUsers/start");
                    const response = await apiClient.get('/admin/users', {
                        params: { start_date, end_date },
                    });
                    set({ users: response.data.users }, false, "fetchUsers/success");
                } catch (error) {
                    console.error("Failed to fetch users:", error);
                } finally {
                    set({ fetchingUsers: false }, false, "fetchUsers/stop");
                }
            },

            // ... fetchLogsConversations (Keep existing) ...
            fetchLogsConversations: async (skip = 0, limit = 20) => {
                try {
                    if (!get().selectedUserId) return;

                    set({ fetchingLogsConversations: true }, false, "fetchLogsConversations/start");

                    const response = await apiClient.get(`/admin/users/${get().selectedUserId}/conversations`, {
                        params: { skip, limit, start_date: get().startDate, end_date: get().endDate },
                    });

                    // 1. Get Clean Arrays
                    const newConversations: ConversationInfo[] = response.data.conversations || [];
                    const currentConversations = skip === 0 ? [] : get().logsConversations;

                    // 2. MERGE: Explicitly spread both arrays to prevent nesting
                    const combinedConversations = [...currentConversations, ...newConversations];

                    // 3. DEDUPLICATE & SORT
                    const uniqueConversations = combinedConversations.reduce((acc, curr) => {
                        // Ensure we don't add duplicates
                        if (!acc.some((item) => item.id === curr.id)) {
                            acc.push(curr);
                        }
                        return acc;
                    }, [] as ConversationInfo[]).sort((a, b) => {
                        // Sort by Date Descending
                        return (b.created_at || "").localeCompare(a.created_at || "");
                    });

                    set({ logsConversations: uniqueConversations }, false, "fetchConversations/success");

                    return response.data?.total_count || uniqueConversations.length;

                } catch (error) {
                    console.error("Failed to fetch conversations:", error);
                } finally {
                    set({ fetchingLogsConversations: false, isInitialLogsConversationFetched: true }, false, "fetchLogsConversations/stop");
                }
            },

            // [CORRECTED] Fetch Negative Feedback List with Pagination
            fetchLogsFeedbacks: async (skip = 0, limit = 20) => {
                // 1. Set loading state
                set({ fetchingLogsFeedbacks: true }, false, "fetchLogsFeedbacks/start");

                try {
                    const response = await apiClient.get(`/admin/feedback/negative`, {
                        params: { start_date: get().startDate, end_date: get().endDate, skip, limit },
                    });

                    // Ensure newFeedbacks is always an array
                    const newFeedbacks: FeedbackItem[] = response.data.items || response.data || [];

                    // 2. MERGE LOGIC (The Fix)
                    // Explicitly spread existing items and new items to avoid nesting [obj, obj, [Array(20)]]
                    const currentFeedbacks = skip === 0 ? [] : get().logsFeedbacks;
                    const combinedFeedbacks = [...currentFeedbacks, ...newFeedbacks];

                    // 3. DEDUPLICATE & SORT
                    const uniqueFeedbacks = combinedFeedbacks.reduce((acc, curr) => {
                        // Dedup based on feedback_id
                        if (!acc.some((item) => item.feedback_id === curr.feedback_id)) {
                            acc.push(curr);
                        }
                        return acc;
                    }, [] as FeedbackItem[]).sort((a, b) => {
                        // Sort by submitted_at desc
                        return (b.submitted_at || "").localeCompare(a.submitted_at || "");
                    });

                    // 4. TRANSFORM FOR SIDEBAR
                    const sidebarItems: ConversationInfo[] = uniqueFeedbacks.map(item => ({
                        id: item.feedback_id,
                        title: `${item.user_name} | ${item.conversation_title}`,
                        created_at: item.submitted_at,
                    }));

                    // 5. UPDATE STATE
                    set({
                        logsFeedbacks: uniqueFeedbacks,
                        logsConversations: sidebarItems,
                        fetchingLogsFeedbacks: false
                    }, false, "fetchLogsFeedbacks/success");

                    return response.data?.total_count || uniqueFeedbacks.length;

                } catch (error) {
                    console.error("Failed to fetch feedback:", error);
                    set({ fetchingLogsFeedbacks: false }, false, "fetchLogsFeedbacks/error");
                } finally {
                    set({ isInitialLogsFeedbackFetched: true }, false, "fetchLogsFeedbacks/stop");
                }
            },

            // ... fetchLogsMessages (Keep existing for Chat Mode) ...
            fetchLogsMessages: async (conversationId) => {
                set({ logsMessages: [], fetchingLogsMessages: true }, false, "fetchLogsMessages/start");
                try {
                    const response = await apiClient.get(
                        `/admin/conversations/${conversationId}/messages`
                    );
                    set(
                        {
                            logsMessages: response.data.messages,
                            isLoading: false,
                            fetchingLogsMessages: false
                        },
                        false,
                        "fetchMessages/success"
                    );
                } catch (error) {
                    console.error("Failed to fetch messages:", error);
                    set({ fetchingLogsMessages: false }, false, "fetchMessages/error");
                }
            },

            // ... setActiveLogsConversationId (Keep existing) ...
            setActiveLogsConversationId: (id: string | null) => {
                const state = get();

                // RESET LOGIC
                if (!id) {
                    set({
                        activeLogsConversationId: null,
                        activeFeedbackId: null,
                        logsMessages: []
                    }, false, "reset");
                    return;
                }

                // CASE A: FEEDBACK TAB (Local Data)
                if (state.activeLogsTab === 'feedback') {
                    const item = state.logsFeedbacks.find(f => f.feedback_id === id);

                    if (item) {
                        // Create Synthetic Messages for the Chat UI
                        const userMsg: Message = {
                            id: `msg-${id}-user`,
                            client_id: `client-${id}-user`,
                            role: 'human',
                            content: item.user_question,
                            created_at: item.submitted_at
                        };

                        const aiMsg: Message = {
                            id: `msg-${id}-ai`,
                            client_id: `client-${id}-ai`,
                            role: 'ai',
                            content: item.ai_response,
                            created_at: item.submitted_at,
                            rating_message: item.rating_message,
                            chart_data: item.ai_chart_data,

                            // sql_debug: item.ai_sql_query // Store SQL here
                        };

                        set({
                            activeLogsConversationId: id, // Keeps selected state in UI
                            activeFeedbackId: id,
                            logsMessages: [userMsg, aiMsg],
                            isLoading: false,

                        }, false, "setActiveFeedback/local");
                    }
                    return;
                }

                // CASE B: CHAT LOGS TAB (API Call)
                // Only fetch if ID changed
                if (state.activeLogsConversationId !== id) {
                    set({ activeLogsConversationId: id, logsMessages: [], isLoading: true }, false, "setActiveChat/start");
                    get().fetchLogsMessages(id);
                }
            },

            setStartDate: (date: string) => {
                set({ startDate: date }, false, "setStartDate");
            },

            setEndDate: (date: string) => {
                set({ endDate: date }, false, "setEndDate");
                if (get().activeLogsTab === 'feedback') {
                    get().fetchLogsFeedbacks();
                }
                else get().fetchLogsConversations();
            },

            setSelectedUserId: (id: string | null) => {
                set({
                    selectedUserId: id,
                    logsConversations: [],
                    isInitialLogsConversationFetched: false,
                    logsMessages: [],
                    activeLogsConversationId: null
                }, false, "setSelectedUserId");
            },

            // [UPDATED] Tab Switcher Logic
            setActiveLogsTab: (tab: 'chat' | 'feedback') => {
                set({
                    activeLogsTab: tab,
                    logsConversations: [], // Clear sidebar list immediately
                    logsFeedbacks: [],
                    logsMessages: [],      // Clear chat area
                    activeLogsConversationId: null,
                    selectedUserId: null,
                    isInitialLogsConversationFetched: false,
                    isInitialLogsFeedbackFetched: false
                }, false, "switchTab");
            },

        }),
        { name: "ChatLogsStore" }
    )
);