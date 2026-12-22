import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SignInCard from './SignInCard';

const noop = () => undefined;
const render = (props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(SignInCard, {
        error: null, onDismissError: noop, microsoftBusy: false, passwordBusy: false, onMicrosoft: noop, onPassword: noop, ...props,
    }));

describe('the sign-in card', () => {
    it('offers Microsoft first, then email and password', () => {
        const html = render();
        expect(html).toContain('Continue with Microsoft');
        expect(html.indexOf('Continue with Microsoft')).toBeLessThan(html.indexOf('Email address'));
        expect(html).toContain('type="email"');
        expect(html).toContain('type="password"');
        expect(html).toContain('autoComplete="current-password"');
        expect(html).toContain('autoComplete="email"');
        expect(html).toContain('>Sign in<');
    });

    it('says what this is, and draws the fields with an icon inside and rounded corners', () => {
        const html = render();
        expect(html).toContain('Sign in to your account');
        expect(html).toContain('Welcome back to Synthesis');
        // a mail and a lock inside the two fields, the show / hide button on the right of the password
        expect((html.match(/lucide-mail/g) ?? []).length).toBe(1);
        expect((html.match(/lucide-lock/g) ?? []).length).toBe(1);
        expect((html.match(/rounded-xl/g) ?? []).length).toBeGreaterThanOrEqual(4);
        // the form is the page, not a box on it
        expect(html).not.toContain('shadow-xl');
    });

    it('has no sign-up and no forgot-password: access is given by an administrator', () => {
        const html = render().toLowerCase();
        for (const text of ['forgot', 'sign up', 'signup', 'register', 'create an account', 'href="#"']) {
            expect(html).not.toContain(text);
        }
        // and no note about guests or about asking for access: the form says only what to do
        expect(html).not.toContain('guest?');
        expect(html).not.toContain('contact your administrator');
    });

    it('shows no alert until something failed, then the message, with a way to dismiss it', () => {
        expect(render()).not.toContain('role="alert"');
        const html = render({ error: 'Incorrect email or password.' });
        expect(html).toContain('role="alert"');
        expect(html).toContain('Incorrect email or password.');
        expect(html).toContain('aria-label="Dismiss"');
    });

    it('while Microsoft is working: says so, and locks the other way in', () => {
        const html = render({ microsoftBusy: true });
        expect(html).toContain('Waiting for Microsoft...');
        expect(html).not.toContain('Continue with Microsoft');
        expect((html.match(/disabled=""/g) ?? []).length).toBeGreaterThanOrEqual(4);   // the button, both fields, the submit
    });

    it('while the password is being checked: says so, and locks Microsoft', () => {
        const html = render({ passwordBusy: true });
        expect(html).toContain('Signing in...');
        expect(html).toContain('Continue with Microsoft');
        expect(html.slice(0, html.indexOf('Continue with Microsoft'))).toContain('disabled=""');
    });

    it('gives the password a show / hide button', () => {
        expect(render()).toContain('aria-label="Show password"');
    });
});
