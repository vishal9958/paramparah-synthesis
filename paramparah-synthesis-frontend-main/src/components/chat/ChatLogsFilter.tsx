import React, { useEffect, useState } from 'react';
import Select, { type SingleValue, type StylesConfig } from 'react-select';
import DatePicker from 'react-datepicker';
import { format, subDays, parseISO, isValid } from 'date-fns';
import { Calendar as CalendarIcon, ChevronDown } from 'lucide-react';
import { useChatLogsStore } from '../../store/chatLogsStore';

// IMPORTANT: Import the default CSS
import "react-datepicker/dist/react-datepicker.css";

// -- Helper: Format Date --
const formatDateForApi = (date: Date) => format(date, 'yyyy-MM-dd');

// -- Skeleton Loader --
const FilterSkeleton = () => (
    <div className="flex flex-col gap-3 p-4 bg-secondary border-b border-default w-full animate-pulse">
        <div className="flex justify-between items-center mb-1">
            <div className="h-3 w-20 bg-gray-200 dark:bg-gray-700 rounded"></div>
            <div className="h-3 w-12 bg-gray-200 dark:bg-gray-700 rounded"></div>
        </div>
        <div className="h-[38px] w-full bg-gray-200 dark:bg-gray-700 rounded-lg"></div>
        <div className="h-[38px] w-full bg-gray-200 dark:bg-gray-700 rounded-lg"></div>
    </div>
);

// -- Custom Styles for React Select --
const customSelectStyles = (): StylesConfig<any, false> => ({
    control: (provided, state) => ({
        ...provided,
        backgroundColor: 'var(--bg-input)',
        borderColor: state.isFocused ? 'var(--color-cogitx-purple-500)' : 'var(--border-color)',
        color: 'var(--text-primary)',
        boxShadow: state.isFocused ? '0 0 0 1px var(--color-cogitx-purple-500)' : 'none',
        minHeight: '38px',
        borderRadius: '0.5rem',
        cursor: 'pointer',
        '&:hover': { borderColor: 'var(--color-cogitx-purple-400)' },
    }),
    menu: (provided) => ({
        ...provided,
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        zIndex: 9999,
    }),
    menuPortal: (base) => ({ ...base, zIndex: 9999 }),
    option: (provided, state) => ({
        ...provided,
        backgroundColor: state.isSelected
            ? 'var(--color-cogitx-purple-500)'
            : state.isFocused
                ? 'var(--bg-hover)'
                : 'transparent',
        color: state.isSelected ? '#000' : 'var(--text-primary)',
        cursor: 'pointer',
        ':active': { backgroundColor: 'var(--color-cogitx-purple-600)' },
    }),
    singleValue: (provided) => ({
        ...provided,
        color: 'var(--text-primary)',
        fontSize: '0.875rem',
        fontWeight: 500,
    }),
    input: (provided) => ({ ...provided, color: 'var(--text-primary)' }),
    dropdownIndicator: (provided) => ({
        ...provided,
        color: 'var(--text-secondary)',
        '&:hover': { color: 'var(--color-cogitx-purple-500)' },
    }),
    indicatorSeparator: () => ({ display: 'none' }),
    placeholder: (provided) => ({ ...provided, color: 'var(--text-secondary)' }),
});

// -- Custom Input Component for DatePicker --
// This mimics your existing button design but passes clicks to React Datepicker
const CustomDateInput = React.forwardRef(({ value, onClick }: any, ref: any) => (
    <button
        onClick={onClick}
        ref={ref}
        className="flex items-center justify-between w-full px-3 py-2 text-sm text-left bg-input border border-default rounded-lg transition-colors hover:border-cogitx-purple-400 focus:border-cogitx-purple ring-cogitx-purple"
    >
        <div className="flex items-center gap-2 text-primary truncate">
            <CalendarIcon size={16} className="text-cogitx-purple shrink-0" />
            <span className="truncate">{value || "Select Date Range"}</span>
        </div>
        <ChevronDown size={16} className="text-secondary" />
    </button>
));

const ChatLogsFilter: React.FC = () => {
    const {
        users,
        fetchUsers,
        selectedUserId,
        setSelectedUserId,
        startDate,
        endDate,
        setStartDate,
        setEndDate,
        fetchingUsers
    } = useChatLogsStore();

    const { activeLogsTab } = useChatLogsStore();
    // Local state for date picker (react-datepicker uses [Date, Date] or null)
    const [dateRange, setDateRange] = useState<[Date | null, Date | null]>([null, null]);
    const [start, end] = dateRange;

    // -- 1. Initialize --
    useEffect(() => {
        const today = new Date();
        const yesterday = subDays(today, 1);

        // Sync local state with store or defaults
        let sDate = startDate ? parseISO(startDate) : yesterday;
        let eDate = endDate ? parseISO(endDate) : today;

        // Validate dates
        if (!isValid(sDate)) sDate = yesterday;
        if (!isValid(eDate)) eDate = today;

        setDateRange([sDate, eDate]);

        // Fetch initial data if store is empty
        if (!startDate || !endDate) {
            const sStr = formatDateForApi(sDate);
            const eStr = formatDateForApi(eDate);
            setStartDate(sStr);
            setEndDate(eStr);
            fetchUsers(sStr, eStr);
        } else {
            fetchUsers(startDate, endDate);
        }
    }, []);

    // -- 2. Auto-select first user --
    useEffect(() => {
        if (users && users.length > 0 && !selectedUserId) {
            setSelectedUserId(users[0].id);
        }
    }, [users, selectedUserId]);


    // -- Handlers --
    const handleUserChange = (newValue: SingleValue<{ value: string; label: string }>) => {
        if (newValue) setSelectedUserId(newValue.value);
    };

    const handleDateChange = (update: [Date | null, Date | null]) => {
        setDateRange(update);
        const [newStart, newEnd] = update;

        // Only update store and fetch API when BOTH start and end dates are present
        if (newStart && newEnd) {
            const startStr = formatDateForApi(newStart);
            const endStr = formatDateForApi(newEnd);

            setStartDate(startStr);
            setEndDate(endStr);

            // 1. Refresh Users List for the new range
            fetchUsers(startStr, endStr);
        }
    };

    const safeUsers = Array.isArray(users) ? users : [];
    const userOptions = safeUsers.map((u) => ({
        value: u.id,
        label: u.name ? `${u.name} (${u.email})` : u.email,
    }));
    const selectedOption = userOptions.find(opt => opt.value === selectedUserId) || null;

    if (fetchingUsers && safeUsers.length === 0) return <FilterSkeleton />;

    return (
        <div className="flex flex-col gap-3 py-1.5 px-2.5 bg-secondary border-b border-default w-full z-10 relative">
            <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-secondary uppercase tracking-wider">Filter Logs</h3>
                {fetchingUsers && <span className="text-xs text-cogitx-purple animate-pulse">Syncing...</span>}
            </div>

            <div className="w-full">
                <DatePicker
                    selectsRange={true}
                    startDate={start || undefined}
                    endDate={end || undefined}
                    onChange={handleDateChange}
                    maxDate={new Date()}
                    dateFormat="MMM dd, yyyy"
                    customInput={<CustomDateInput />}
                    shouldCloseOnSelect={false} // Keep open to select end date
                    monthsShown={1}
                    popperPlacement="bottom-start"
                    wrapperClassName="w-full"
                />
            </div>

            {activeLogsTab === 'chat' && <div className="w-full">
                <Select
                    options={userOptions}
                    value={selectedOption}
                    onChange={handleUserChange}
                    isLoading={fetchingUsers}
                    placeholder="Select User..."
                    styles={customSelectStyles()}
                    menuPortalTarget={document.body}
                    menuPosition="fixed"
                    components={{ IndicatorSeparator: () => null, DropdownIndicator: () => <ChevronDown size={16} className="mr-2 text-secondary" /> }}
                />
            </div>}

        </div>
    );
};

export default ChatLogsFilter;