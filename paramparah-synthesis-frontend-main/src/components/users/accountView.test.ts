import { describe, expect, it } from 'vitest';
import type { Account } from '../../types/userAccess';
import { addedLabel, credentialsMessage, displayName, emptyState, roleLabel, signInLabel } from './accountView';

const account = (over: Partial<Account> = {}): Account => ({
    id: 'a', email: 'a@example.com', name: null, role: 'user', sign_in: 'password', is_guest: true, is_active: true, is_self: false, created_at: null, ...over,
});

describe('the sign-in badge', () => {
    it('says Microsoft, Guest, or Password for an older password account with another role', () => {
        expect(signInLabel(account({ sign_in: 'microsoft', is_guest: false }))).toBe('Microsoft');
        expect(signInLabel(account())).toBe('Guest');
        expect(signInLabel(account({ role: 'superadmin', is_guest: false }))).toBe('Password');
    });
});

describe('names and roles', () => {
    it('leads with the name, falling back to the email when there is none or it is blank', () => {
        expect(displayName(account({ name: 'Asha Rao' }))).toBe('Asha Rao');
        expect(displayName(account({ name: '   ' }))).toBe('a@example.com');
        expect(displayName(account())).toBe('a@example.com');
    });

    it('capitalises the role', () => {
        expect(roleLabel('superadmin')).toBe('Superadmin');
        expect(roleLabel('')).toBe('');
    });
});

describe('the added date', () => {
    it('reads a zone-less server time as UTC and formats it as a date', () => {
        expect(addedLabel('2026-10-20T09:00:00')).toMatch(/20/);
        expect(addedLabel('2026-10-20T09:00:00')).toMatch(/2026/);
    });

    it('is empty when there is no date, or it cannot be read', () => {
        expect(addedLabel(null)).toBe('');
        expect(addedLabel('not a date')).toBe('');
    });
});

describe('the empty list', () => {
    it('says which search found nothing, and does not offer to add a guest for it', () => {
        const state = emptyState('all', '  zed ');
        expect(state.title).toBe('No users match "zed"');
        expect(state.offersAddGuest).toBe(false);
    });

    it('offers to add a guest when there are none, or no users at all', () => {
        expect(emptyState('password', '').title).toBe('No guests yet');
        expect(emptyState('password', '').offersAddGuest).toBe(true);
        expect(emptyState('all', '').offersAddGuest).toBe(true);
    });

    it('explains how Microsoft users appear, without offering to add one', () => {
        const state = emptyState('microsoft', '');
        expect(state.hint).toContain('first time they sign in');
        expect(state.offersAddGuest).toBe(false);
    });
});

describe('the message to share', () => {
    it('has where to sign in, the email and the password, one per line', () => {
        expect(credentialsMessage('g@client.com', 'Abc-123', 'https://app.example.com')).toBe(
            'Sign in at https://app.example.com/login\nEmail: g@client.com\nPassword: Abc-123',
        );
    });
});
