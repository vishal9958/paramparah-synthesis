// src/components/PreferencesSync.tsx
import { useEffect } from 'react';
import { useAuthStore } from '../store/authStore';
import { useDashboardStore } from '../store/dashboardStore';
import { usePeriodStore } from '../store/periodStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { useUserAccessStore } from '../store/userAccessStore';
import { useVisualChartCache } from '../store/Visualchartcache';
import { useTheme } from './ThemeProvider';

// Applies the signed-in user's preferences (stored on the account) to the app: the store takes them from /users/me,
// and the theme they chose goes to the ThemeProvider. Nothing of the previous user stays after logging out: not their
// preferences, not their dashboards, the charts cached for them, or (for a superadmin) the list of users.
export default function PreferencesSync() {
  const user = useAuthStore((state) => state.user);
  const authLoading = useAuthStore((state) => state.isLoading);
  const hydrate = usePreferencesStore((state) => state.hydrate);
  const reset = usePreferencesStore((state) => state.reset);
  const hydrated = usePreferencesStore((state) => state.hydrated);
  const theme = usePreferencesStore((state) => state.prefs.theme);
  const { theme: currentTheme, setTheme } = useTheme();

  useEffect(() => {
    if (user) hydrate(user.preferences);
    else if (!authLoading) {
      reset();
      useDashboardStore.getState().reset();
      useUserAccessStore.getState().reset();
      usePeriodStore.getState().reset();
      useVisualChartCache.getState().clearCache();
    }
  }, [user, authLoading, hydrate, reset]);

  useEffect(() => {
    if (hydrated && theme && theme !== currentTheme) setTheme(theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, theme]);

  return null;
}
