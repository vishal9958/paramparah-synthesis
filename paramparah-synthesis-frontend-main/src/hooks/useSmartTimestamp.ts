import { useEffect, useState } from "react";

export const useSmartTimestamp = (dateString?: string) => {
    const [timeDisplay, setTimeDisplay] = useState<string>('');

    useEffect(() => {
        if (!dateString) return;

        const updateTime = () => {
            // Ensure UTC parsing by appending Z if missing (assuming DB saves in UTC)
            const safeDateString = dateString.endsWith('Z') ? dateString : `${dateString}Z`;
            const date = new Date(safeDateString);
            const now = new Date();

            if (isNaN(date.getTime())) return;

            const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

            // Logic for formatting
            if (diffInSeconds < 60) {
                setTimeDisplay('Just now');
            } else if (diffInSeconds < 3600) {
                const mins = Math.floor(diffInSeconds / 60);
                setTimeDisplay(`${mins}m ago`);
            } else if (diffInSeconds < 86400 && date.getDate() === now.getDate()) {
                // Same day: "Today, 3:00 PM"
                setTimeDisplay(`Today, ${new Intl.DateTimeFormat('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                    timeZone: 'Asia/Kolkata' // or undefined for local
                }).format(date)}`);
            } else {
                // Older: "11 Dec, 3:00 PM"
                setTimeDisplay(new Intl.DateTimeFormat('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                    timeZone: 'Asia/Kolkata'
                }).format(date));
            }
        };

        updateTime();

        // Update every minute to keep "Xm ago" fresh
        const intervalId = setInterval(updateTime, 60000);
        return () => clearInterval(intervalId);
    }, [dateString]);

    return timeDisplay;
};