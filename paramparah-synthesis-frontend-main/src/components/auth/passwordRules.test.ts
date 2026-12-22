import { describe, expect, it } from 'vitest';
import { newPasswordProblem } from './passwordRules';

describe('a new password', () => {
    it('is fine when it is long enough, different, and typed twice the same', () => {
        expect(newPasswordProblem('old-password', 'new-password-1', 'new-password-1')).toBeNull();
    });

    it('needs at least 8 characters', () => {
        expect(newPasswordProblem('old', 'short', 'short')).toBe('Use at least 8 characters for the new password.');
        expect(newPasswordProblem('old', '12345678', '12345678')).toBeNull();
    });

    it('cannot be more than 72 bytes, counting a two-byte letter as two', () => {
        const longer = 'é'.repeat(40);                       // 40 characters, 80 bytes
        expect(newPasswordProblem('old', longer, longer)).toContain('too long');
        const fits = 'é'.repeat(36);                         // 72 bytes
        expect(newPasswordProblem('old', fits, fits)).toBeNull();
    });

    it('has to differ from the current password', () => {
        expect(newPasswordProblem('same-password', 'same-password', 'same-password')).toContain('different');
    });

    it('has to match its confirmation', () => {
        expect(newPasswordProblem('old', 'new-password-1', 'new-password-2')).toContain('do not match');
    });

    it('reports the length problem before the mismatch', () => {
        expect(newPasswordProblem('old', 'abc', 'abd')).toContain('at least 8');
    });
});
