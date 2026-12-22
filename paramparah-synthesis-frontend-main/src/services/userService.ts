import apiClient from '../api/axios';
import type { User, UserPreferences } from '../types';

// PATCH /users/me/preferences: send only the keys to change; null clears a key (back to the default).
// Resolves with the user as the backend now holds it.
export async function updatePreferences(patch: Partial<Record<keyof UserPreferences, string | null>>): Promise<User> {
    const response = await apiClient.patch<User>('/users/me/preferences', patch);
    return response.data;
}
