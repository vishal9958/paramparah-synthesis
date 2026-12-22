import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Account } from '../../types/userAccess';
import AccountsList from './AccountsList';
import CredentialsPanel from './CredentialsPanel';

const noop = () => undefined;
const account = (id: string, over: Partial<Account> = {}): Account => ({
    id, email: `${id}@example.com`, name: null, role: 'user', sign_in: 'password', is_guest: true, is_active: true, is_self: false,
    created_at: '2026-10-20T09:00:00', ...over,
});

const list = (accounts: Account[], props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(AccountsList, {
        accounts, busyIds: {}, filter: 'all', search: '', onBlock: noop, onUnblock: noop, onNewPassword: noop, onAddGuest: noop, ...props,
    }));

describe('the accounts list', () => {
    const rows = [
        account('me', { name: 'Root Admin', role: 'superadmin', sign_in: 'microsoft', is_guest: false, is_self: true }),
        account('ms', { name: 'Asha Rao', sign_in: 'microsoft', is_guest: false }),
        account('guest', { email: 'guest@client.com' }),
        account('gone', { email: 'gone@client.com', is_active: false }),
        account('legacy', { role: 'admin', is_guest: false }),
    ];
    const html = list(rows);
    // The markup of one row: from its name to the next row's.
    const rowOf = (needle: string) => {
        const start = html.indexOf(needle);
        const end = html.indexOf('<li', start);
        return html.slice(html.lastIndexOf('<li', start), end === -1 ? undefined : end);
    };

    it('labels how each one signs in, and the role of those who are not guests', () => {
        expect(rowOf('Asha Rao')).toContain('>Microsoft<');
        expect(rowOf('Asha Rao')).toContain('>User<');
        expect(rowOf('guest@client.com')).toContain('>Guest<');
        expect(rowOf('guest@client.com')).not.toContain('>User<');
        expect(rowOf('legacy@example.com')).toContain('>Password<');
        expect(rowOf('legacy@example.com')).toContain('>Admin<');
    });

    it('leads with the name and shows the email under it only when there is a name', () => {
        expect(rowOf('Asha Rao')).toContain('ms@example.com');
        // No name, so the email is the heading and is not repeated under it (the other mention is the button's label).
        expect(rowOf('guest@client.com').match(/>guest@client\.com</g)).toHaveLength(1);
    });

    it('marks your own row "You" and gives it no actions', () => {
        const mine = rowOf('Root Admin');
        expect(mine).toContain('>You<');
        expect(mine).not.toContain('Block');
        expect(mine).not.toContain('New password');
    });

    it('lets a Microsoft user be blocked but not given a password', () => {
        const row = rowOf('Asha Rao');
        expect(row).toContain('aria-label="Block Asha Rao"');
        expect(row).not.toContain('New password');
    });

    it('lets a guest be given a new password or blocked', () => {
        const row = rowOf('guest@client.com');
        expect(row).toContain('New password');
        expect(row).toContain('aria-label="Block guest@client.com"');
    });

    it('shows a blocked user as Blocked, with Unblock instead of Block', () => {
        const row = rowOf('gone@client.com');
        expect(row).toContain('>Blocked<');
        expect(row).toContain('aria-label="Unblock gone@client.com"');
        expect(row).not.toContain('aria-label="Block');
    });

    it('does not offer a new password for an older password account that is not a guest', () => {
        expect(rowOf('legacy@example.com')).not.toContain('New password');
    });

    it('disables the buttons of a row whose action is in flight', () => {
        const busy = list([account('guest', { email: 'guest@client.com' })], { busyIds: { guest: true } });
        expect((busy.match(/disabled=""/g) ?? []).length).toBe(2);
    });

    it('never prints a password', () => {
        expect(html.toLowerCase()).not.toContain('hash');
    });
});

describe('the empty list', () => {
    it('offers to add a guest when there are none', () => {
        const html = list([], { filter: 'password' });
        expect(html).toContain('No guests yet');
        expect(html).toContain('Add guest');
    });

    it('says what a search found, without an add button', () => {
        const html = list([], { search: 'zed' });
        expect(html).toContain('No users match &quot;zed&quot;');
        expect(html).not.toContain('Add guest');
    });
});

describe('the credentials to share', () => {
    const html = renderToStaticMarkup(createElement(CredentialsPanel, { email: 'g@client.com', password: 'Abcd-2345-xyz', origin: 'https://app.example.com' }));

    it('shows the email and the password, each with its own copy button', () => {
        expect(html).toContain('g@client.com');
        expect(html).toContain('Abcd-2345-xyz');
        expect(html).toContain('aria-label="Copy email"');
        expect(html).toContain('aria-label="Copy password"');
    });

    it('says the password is shown only once, and offers one message with everything in it', () => {
        expect(html).toContain('shown only once');
        expect(html).toContain('aria-label="Copy all as a message"');
    });

    it('says a reset worked and the old password stopped', () => {
        const reset = renderToStaticMarkup(createElement(CredentialsPanel, { email: 'g@client.com', password: 'x', origin: 'https://a.b', reset: true }));
        expect(reset).toContain('old one has stopped');
        expect(html).not.toContain('old one has stopped');
    });
});
