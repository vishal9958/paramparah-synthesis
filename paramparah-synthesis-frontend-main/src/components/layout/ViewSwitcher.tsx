import { MessageSquare, AlertTriangle } from 'lucide-react'; // Assuming you use lucide-react or similar
import { useChatLogsStore } from '../../store/chatLogsStore';
import { useNavigate } from 'react-router-dom';

const ViewSwitcher = () => {

    const { activeLogsTab, setActiveLogsTab } = useChatLogsStore();
    const navigate = useNavigate();


    return (
        <div className="w-full px-4 py-1.5">
            {/* Tab Container */}
            <div className="flex w-full p-1 rounded-xl bg-input border border-default">

                {/* Tab 1: Chat History */}
                <button
                    onClick={() => {
                        setActiveLogsTab('chat');
                        navigate('/chat-logs');
                    }}
                    className={`
            flex items-center justify-center w-full py-1.5 text-sm font-semibold rounded-lg transition-all duration-200
            ${activeLogsTab === 'chat'
                            ? 'bg-card text-cogitx-purple shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                            : 'text-secondary hover:text-primary hover:bg-hover'
                        }
          `}
                >
                    <MessageSquare className="w-4 h-4 mr-2" />
                    Chat Logs
                </button>

                {/* Tab 2: Negative Feedback */}
                <button
                    onClick={() => {
                        setActiveLogsTab('feedback');
                        navigate('/chat-logs');
                    }}
                    className={`
            flex items-center justify-center w-full py-1.5 text-sm font-semibold rounded-lg transition-all duration-200
            ${activeLogsTab === 'feedback'
                            ? 'bg-card text-red-500 shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                            : 'text-secondary hover:text-primary hover:bg-hover'
                        }
          `}
                >
                    <AlertTriangle className="w-4 h-4 mr-2" />
                    Feedback
                </button>
            </div>


        </div>
    );
};

export default ViewSwitcher;