import { describe, expect, it } from 'vitest';

// Guards the boundary of this folder, so it can be copied into another application:
//  - the visuals may import only react, recharts, lucide-react and each other; the single exception is
//    formatAdapter.ts (the formatting port), which is where the host application is reached;
//  - no business-specific vocabulary in the sources, except theme.ts (the colour port) and formatAdapter.ts.
// See README.md.
const sources = import.meta.glob('./*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const isCore = (path: string) => !/\.test\.tsx?$/.test(path) && !path.endsWith('/fixtures.ts');
const core = Object.entries(sources).filter(([path]) => isCore(path)).map(([path, text]) => ({ name: path.replace('./', ''), text }));

const specifiersOf = (text: string): string[] =>
    [...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);

describe('the facts visuals are self-contained', () => {
    it('sees the whole folder', () => {
        const names = core.map((f) => f.name);
        for (const expected of ['facts.ts', 'FormatVisual.tsx', 'theme.ts', 'formatAdapter.ts', 'genericFormat.ts']) expect(names).toContain(expected);
        expect(core.length).toBeGreaterThanOrEqual(15);
    });

    it('imports only react, recharts, lucide-react and its own files; only formatAdapter.ts reaches the host', () => {
        const offenders: string[] = [];
        for (const { name, text } of core) {
            for (const spec of specifiersOf(text)) {
                const ok = spec === 'react' || spec === 'recharts' || spec === 'lucide-react' || spec.startsWith('./');
                if (!ok && name !== 'formatAdapter.ts') offenders.push(`${name} imports '${spec}'`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('the formatting adapter is the only file that reaches outside the folder', () => {
        const outside = core.filter(({ text }) => specifiersOf(text).some((s) => s.startsWith('../'))).map((f) => f.name);
        expect(outside).toEqual(['formatAdapter.ts']);
    });

    it('has no business-specific vocabulary outside the two port files', () => {
        const vocabulary = /cinema|\bpvr|inox|₹|\bgboc\b|ebitda|ticket|admission|admits|\bcrore\b|\blakh\b/i;
        const offenders = core
            .filter(({ name }) => name !== 'theme.ts' && name !== 'formatAdapter.ts')
            .filter(({ text }) => vocabulary.test(text))
            .map((f) => f.name);
        expect(offenders).toEqual([]);
    });

    it('keeps every brand colour class in theme.ts', () => {
        const offenders = core.filter(({ name, text }) => name !== 'theme.ts' && /pvr-|#D4AF37/i.test(text)).map((f) => f.name);
        expect(offenders).toEqual([]);
    });
});
