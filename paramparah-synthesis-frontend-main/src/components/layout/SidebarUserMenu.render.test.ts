import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SidebarUserMenu from './SidebarUserMenu';

const noop = () => undefined;
const render = (props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(SidebarUserMenu, {
        name: 'Asha Rao', email: 'asha.rao@example.com', canViewChatLogs: false, canManageUsers: false, compact: false, loggingOut: false,
        onOpenSettings: noop, onOpenChatLogs: noop, onOpenUsers: noop, onLogout: noop, ...props,
    }));

describe('the sidebar user menu', () => {
    it('shows only the user until it is opened', () => {
        const html = render();
        expect(html).toContain('Asha Rao');
        expect(html).toContain('asha.rao@example.com');
        expect(html).toContain('aria-expanded="false"');
        expect(html).not.toContain('Settings');
        expect(html).not.toContain('Log Out');
        expect(html).not.toContain('Chat Logs');
    });

    it('opens on Settings and Log Out for an ordinary user, with no Chat Logs', () => {
        const html = render({ initiallyOpen: true });
        expect(html).toContain('aria-expanded="true"');
        expect(html).toContain('role="menu"');
        expect(html).toContain('Settings');
        expect(html).toContain('Log Out');
        expect(html).not.toContain('Chat Logs');
        expect(html).not.toContain('>Users<');
        // Not the rows the footer used to carry.
        expect(html).not.toContain('Dark Mode');
        expect(html).not.toContain('>Account<');
    });

    it('lists Chat Logs for an admin, between Settings and Log Out', () => {
        const html = render({ initiallyOpen: true, canViewChatLogs: true });
        const at = (text: string) => html.indexOf(text);
        expect(at('Settings')).toBeGreaterThan(-1);
        expect(at('Chat Logs')).toBeGreaterThan(at('Settings'));
        expect(at('Log Out')).toBeGreaterThan(at('Chat Logs'));
    });

    it('lists Users for the superadmin, after Chat Logs and before Log Out, and not otherwise', () => {
        const html = render({ initiallyOpen: true, canViewChatLogs: true, canManageUsers: true });
        const at = (text: string) => html.indexOf(text);
        expect(at('>Users<')).toBeGreaterThan(at('Chat Logs'));
        expect(at('Log Out')).toBeGreaterThan(at('>Users<'));
        expect(render({ initiallyOpen: true, canViewChatLogs: true })).not.toContain('>Users<');
    });

    it('says when it is logging out', () => {
        const html = render({ initiallyOpen: true, loggingOut: true });
        expect(html).toContain('Logging out...');
        expect(html).not.toContain('Log Out');
    });

    it('is only the avatar on the collapsed rail, still named for a tooltip, and the menu opens beside it', () => {
        const rail = render({ compact: true });
        expect(rail).not.toContain('asha.rao@example.com');
        expect(rail).toContain('title="Asha Rao"');
        expect(rail).toContain('>A<');
        expect(render({ compact: true, initiallyOpen: true })).toContain('left-full');
        expect(render({ initiallyOpen: true })).toContain('bottom-full');
    });

    it('falls back to a neutral name and domain when the user has none', () => {
        const html = render({ name: undefined, email: undefined });
        expect(html).toContain('Analyst');
        expect(html).toContain('cogitx.com');
    });
});
