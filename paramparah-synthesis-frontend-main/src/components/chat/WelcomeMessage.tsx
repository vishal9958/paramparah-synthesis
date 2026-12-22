import React from 'react';
import { useAuthStore } from '../../store/authStore';

function getGreeting(hour: number): string {
    if (hour < 5) return 'Working late';
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    if (hour < 21) return 'Good evening';
    return 'Working late';
}

// Centered greeting shown above the input on a fresh conversation — mirrors the
// "Hey there, {name}" pattern from Claude's own new-chat screen, but time-of-day
// aware instead of a fixed string.
const WelcomeMessage: React.FC = () => {
    const user = useAuthStore((s) => s.user);
    const firstName = user?.name?.split(' ')[0] || user?.email?.split('@')[0] || 'there';
    const greeting = getGreeting(new Date().getHours());

    return (
        <div className="text-center mb-6">
            <h1 className="text-3xl sm:text-4xl font-semibold text-primary mb-2">
                {greeting}, {firstName}
            </h1>
            <p className="text-secondary text-sm sm:text-base">How can I help you today?</p>
        </div>
    );
};

export default WelcomeMessage;
