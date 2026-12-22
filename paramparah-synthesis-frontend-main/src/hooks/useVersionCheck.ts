import { useEffect, useState, useCallback } from 'react';

const APP_VERSION = "1.8.0";

export function useVersionCheck() {
    const [status, setStatus] = useState<{
        hasUpdate: boolean;
        latestVersion: string | null;
    }>({
        hasUpdate: false,
        latestVersion: null
    });

    const checkForUpdate = useCallback(async () => {
        try {
            // Add timestamp to bypass browser cache
            const response = await fetch(`/meta.json?t=${Date.now()}`, {
                cache: 'no-cache'
            });
            const data = await response.json();
            const serverVersion = data.version;

            // Check if user has already dismissed this specific version in this session
            const dismissedVersion = sessionStorage.getItem('dismissed-version');

            if (serverVersion !== APP_VERSION && serverVersion !== dismissedVersion) {
                setStatus({ hasUpdate: true, latestVersion: serverVersion });
            } else {
                setStatus({ hasUpdate: false, latestVersion: serverVersion });
            }
        } catch (err) {
            console.error('Version check failed:', err);
        }
    }, []);

    useEffect(() => {
        checkForUpdate(); // Initial check

        // Check when user returns to tab
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') checkForUpdate();
        };

        // Check every 2 minutes
        const interval = setInterval(checkForUpdate, 120000);

        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibility);
            clearInterval(interval);
        };
    }, [checkForUpdate]);

    const dismissUpdate = () => {
        if (status.latestVersion) {
            sessionStorage.setItem('dismissed-version', status.latestVersion);
            setStatus(prev => ({ ...prev, hasUpdate: false }));
        }
    };

    return { ...status, dismissUpdate };
}